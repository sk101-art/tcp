"""NATS JetStream client for publishing outbound transport events."""
from __future__ import annotations

import os
import asyncio
from typing import Any

import nats
from nats.js.errors import NotFoundError
from nats.js.api import PubAck


DEFAULT_NATS_URL = os.environ.get("AUTOSRE_NATS_URL", "nats://127.0.0.1:4222")
DEFAULT_SUBJECT = "autosre.incident.ready.v1"
DEFAULT_STREAM = "AUTOSRE"
DEFAULT_PHASE34_COMPLETED_SUBJECT = "autosre.phase34.completed.v1"
DEFAULT_RESULT_CONSUMER_NAME = "laptop1-phase34-result-consumer-v1"
STREAM_NAME = "AUTOSRE"
STREAM_SUBJECT = "autosre.>"


class NatsPublishError(RuntimeError):
    """Raised when NATS connection or JetStream publish fails."""
    pass


class NatsTransportClient:
    def __init__(self, nats_url: str | None = None, subject: str | None = None) -> None:
        self.nats_url = nats_url or os.environ.get("AUTOSRE_NATS_URL", DEFAULT_NATS_URL)
        self.subject = subject or os.environ.get("AUTOSRE_INCIDENT_SUBJECT", DEFAULT_SUBJECT)
        self.nc: Any = None
        self.js: Any = None

    async def connect(self, timeout: float = 5.0) -> None:
        """Connect to NATS and initialize JetStream context with stream auto-creation."""
        if "PYTEST_CURRENT_TEST" in os.environ and os.environ.get("ALLOW_PHYSICAL_NATS_IN_TESTS") != "1":
            if "127.0.0.1" not in self.nats_url and "localhost" not in self.nats_url and "fake" not in self.nats_url:
                raise NatsPublishError(
                    f"Unit test attempted to connect to physical production NATS URL ({self.nats_url}). "
                    "Tests must use mocked NATS or an isolated test URL."
                )

        try:
            self.nc = await nats.connect(
                servers=[self.nats_url],
                connect_timeout=timeout,
                max_reconnect_attempts=3,
            )
            self.js = self.nc.jetstream()
            
            # Ensure JetStream stream 'AUTOSRE' exists covering 'autosre.>'
            try:
                await self.js.stream_info(STREAM_NAME)
            except NotFoundError:
                await self.js.add_stream(name=STREAM_NAME, subjects=[STREAM_SUBJECT])
        except Exception as exc:
            if self.nc and not self.nc.is_closed:
                await self.nc.close()
            raise NatsPublishError(f"Failed to connect to NATS at '{self.nats_url}': {exc}") from exc

    async def publish_event(
        self,
        event_id: str,
        payload_bytes: bytes,
        publish_timeout: float = 5.0,
        subject: str | None = None,
    ) -> PubAck:
        """Publish canonical event bytes to NATS JetStream.
        
        Includes Nats-Msg-Id header for broker-side deduplication.
        Requires JetStream PubAck acknowledgement.
        """
        if not self.js:
            raise NatsPublishError("NATS JetStream client is not connected")
        
        target_subject = subject or self.subject
        headers = {"Nats-Msg-Id": event_id}
        try:
            ack: PubAck = await self.js.publish(
                target_subject,
                payload_bytes,
                headers=headers,
                timeout=publish_timeout,
            )
            return ack
        except Exception as exc:
            raise NatsPublishError(f"NATS JetStream publish failed for event_id '{event_id}': {exc}") from exc

    async def close(self) -> None:
        """Gracefully drain and close NATS connection."""
        if self.nc:
            try:
                if self.nc.is_connected:
                    await self.nc.drain()
                await self.nc.close()
            except Exception:
                pass
            finally:
                self.nc = None
                self.js = None
