"""Shared Event Publisher Wrapper for Auto-SRE Transport."""
from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path
from typing import Any

from shared.event_envelope import EventEnvelope
from shared.telemetry import TelemetryLogger, sanitize_value
from transport.nats_client import DEFAULT_NATS_URL, NatsTransportClient


class EventPublisher:
    """Centralized NATS JetStream publisher wrapper with retry, sanitization, and audit mirroring."""

    def __init__(
        self,
        nats_url: str = DEFAULT_NATS_URL,
        audit_file: Path | str = "runtime/laptop1_audit.jsonl",
        max_retries: int = 3,
        retry_delay_sec: float = 1.0,
    ):
        self.nats_url = nats_url
        self.audit_file = Path(audit_file)
        self.audit_file.parent.mkdir(parents=True, exist_ok=True)
        self.max_retries = max_retries
        self.retry_delay_sec = retry_delay_sec
        self.client: NatsTransportClient | None = None
        self.logger = TelemetryLogger()

    async def connect(self) -> None:
        if not self.client:
            self.client = NatsTransportClient(nats_url=self.nats_url)
            await self.client.connect()

    async def close(self) -> None:
        if self.client:
            await self.client.close()
            self.client = None

    async def publish(self, subject: str, envelope: EventEnvelope | dict[str, Any]) -> Any:
        """Publish an EventEnvelope to NATS JetStream on the specified subject."""
        if isinstance(envelope, EventEnvelope):
            event_dict = envelope.to_dict()
            canonical_bytes = envelope.to_canonical_json()
            event_id = envelope.event_id
        else:
            event_dict = sanitize_value(envelope)
            canonical_bytes = json.dumps(event_dict, sort_keys=True).encode("utf-8")
            event_id = event_dict.get("event_id", "evt_unknown")

        # Mirror to local audit log
        self._write_audit_log(subject, event_dict)

        # Connect if not connected
        if not self.client:
            await self.connect()

        last_exc: Exception | None = None
        for attempt in range(1, self.max_retries + 1):
            try:
                ack = await self.client.publish_event(event_id, canonical_bytes, subject=subject)
                self.logger.log(
                    "INFO",
                    f"Published to subject '{subject}' on stream '{ack.stream}' seq {ack.seq}",
                    correlation_id=event_dict.get("correlation_id"),
                    incident_id=event_dict.get("incident_id"),
                    phase=event_dict.get("phase"),
                    component=event_dict.get("component"),
                )
                return ack
            except Exception as exc:
                last_exc = exc
                self.logger.log(
                    "WARN",
                    f"Publish attempt {attempt}/{self.max_retries} failed for subject '{subject}': {exc}",
                    correlation_id=event_dict.get("correlation_id"),
                    incident_id=event_dict.get("incident_id"),
                )
                if attempt < self.max_retries:
                    await asyncio.sleep(self.retry_delay_sec * attempt)

        raise RuntimeError(f"Failed to publish to subject '{subject}' after {self.max_retries} attempts: {last_exc}")

    def _write_audit_log(self, subject: str, event_dict: dict[str, Any]) -> None:
        entry = {
            "subject": subject,
            "event": event_dict,
        }
        try:
            with open(self.audit_file, "a", encoding="utf-8") as f:
                f.write(json.dumps(entry) + "\n")
        except Exception as exc:
            print(f"[event_publisher] Warning: failed writing audit log: {exc}", file=sys.stderr)
