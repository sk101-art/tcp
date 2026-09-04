"""Laptop1 Result Consumer for consuming Laptop2 phase34 completion result events."""
from __future__ import annotations

import asyncio
import json
import logging
from pathlib import Path
from typing import Any

import nats
from nats.js.api import DeliverPolicy

from transport.nats_client import (
    DEFAULT_NATS_URL,
    DEFAULT_RESULT_CONSUMER_NAME,
    DEFAULT_STREAM,
    DEFAULT_SUBJECT,
)
from transport.result_store import ResultStore, ResultStoreOutcome
from transport.result_validation import validate_phase34_result_schema, validate_traceability
from transport.state_store import TransportStateStore

logger = logging.getLogger(__name__)


class Phase34ResultConsumer:
    def __init__(
        self,
        nats_url: str = DEFAULT_NATS_URL,
        stream_name: str = DEFAULT_STREAM,
        subject: str = DEFAULT_SUBJECT,
        consumer_name: str = DEFAULT_RESULT_CONSUMER_NAME,
        publisher_store: TransportStateStore | None = None,
        result_store: ResultStore | None = None,
    ) -> None:
        self.nats_url = nats_url
        self.stream_name = stream_name
        self.subject = subject
        self.consumer_name = consumer_name
        self.publisher_store = publisher_store or TransportStateStore()
        self.result_store = result_store or ResultStore()

    async def process_message(self, msg: Any) -> tuple[str, dict[str, Any] | None]:
        """Process a single incoming NATS message through strict validation and persistence pipeline.

        Returns tuple of (status_code, parsed_event_or_None).
        """
        # 1. Parse JSON
        try:
            raw_text = msg.data.decode("utf-8")
            event = json.loads(raw_text)
        except Exception as exc:
            logger.error(f"[consumer] JSON parse failure: {exc}")
            if hasattr(msg, "term"):
                await msg.term()
            return "PARSE_ERROR", None

        # 2. Traceability validation (parent_event_id, correlation_id, incident_id, input_payload_sha256)
        trace_errors = validate_traceability(event, self.publisher_store)
        if trace_errors:
            logger.error(f"[consumer] Traceability validation failed: {trace_errors}")
            if hasattr(msg, "term"):
                await msg.term()
            return "REJECT_TRACEABILITY", event

        # 3. Schema validation
        schema_errors = validate_phase34_result_schema(event)
        if schema_errors:
            logger.error(f"[consumer] Schema validation failed: {schema_errors}")
            if hasattr(msg, "term"):
                await msg.term()
            return "REJECT_SCHEMA", event
        # 4. Durable persistence in result SQLite DB
        try:
            outcome = self.result_store.persist_result(event)
        except Exception as exc:
            logger.error(f"[consumer] Transactional persistence error: {exc}")
            # Do NOT ACK on persistence error; message remains un-acked for redelivery
            return "PERSISTENCE_ERROR", event

        # 5. ACK JetStream message ONLY AFTER successful durable persistence
        await msg.ack()
        logger.info(f"[consumer] Result processed successfully. event_id={event['event_id']} outcome={outcome.value}")

        return outcome.value, event

    async def run_once(self, timeout_seconds: float = 10.0) -> tuple[str, dict[str, Any] | None]:
        """Connect to JetStream, pull one message, process it, and return result."""
        nc = await nats.connect(self.nats_url)
        js = nc.jetstream()

        sub = await js.subscribe(
            self.subject,
            stream=self.stream_name,
            durable=self.consumer_name,
            deliver_policy=DeliverPolicy.ALL,
            manual_ack=True,
        )

        try:
            msg = await sub.next_msg(timeout=timeout_seconds)
            status, event = await self.process_message(msg)
            return status, event
        except asyncio.TimeoutError:
            logger.warning(f"[consumer] Timeout after {timeout_seconds}s waiting for message on {self.subject}")
            return "TIMEOUT", None
        finally:
            await sub.unsubscribe()
            await nc.close()
