#!/usr/bin/env python3
"""CLI tool for Laptop1 Phase34 Result Consumer."""
from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

# Ensure project root is in sys.path
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from transport.nats_client import (
    DEFAULT_NATS_URL,
    DEFAULT_RESULT_CONSUMER_NAME,
    DEFAULT_STREAM,
    DEFAULT_SUBJECT,
)
from transport.result_consumer import Phase34ResultConsumer
from transport.result_store import ResultStore
from transport.state_store import TransportStateStore


def main() -> None:
    parser = argparse.ArgumentParser(description="Laptop1 Phase34 Result Consumer")
    parser.add_argument("--nats-url", default=DEFAULT_NATS_URL, help="NATS server URL")
    parser.add_argument("--stream", default=DEFAULT_STREAM, help="JetStream stream name")
    parser.add_argument("--subject", default=DEFAULT_SUBJECT, help="NATS subject to subscribe to")
    parser.add_argument("--consumer-name", default=DEFAULT_RESULT_CONSUMER_NAME, help="Durable consumer name")
    parser.add_argument(
        "--publisher-state-db",
        default=str(PROJECT_ROOT / "runtime" / "laptop1_transport.db"),
        help="Path to publisher state SQLite DB",
    )
    parser.add_argument(
        "--result-db",
        default=str(PROJECT_ROOT / "runtime" / "laptop1_results.db"),
        help="Path to results SQLite DB",
    )
    parser.add_argument("--once", action="store_true", help="Process one message and exit")
    parser.add_argument("--timeout-seconds", type=float, default=10.0, help="Timeout in seconds for --once")

    args = parser.parse_args()

    publisher_store = TransportStateStore(args.publisher_state_db)
    result_store = ResultStore(args.result_db)

    consumer = Phase34ResultConsumer(
        nats_url=args.nats_url,
        stream_name=args.stream,
        subject=args.subject,
        consumer_name=args.consumer_name,
        publisher_store=publisher_store,
        result_store=result_store,
    )

    if args.once:
        status, event = asyncio.run(consumer.run_once(timeout_seconds=args.timeout_seconds))
        print(f"[laptop1-consumer] Result: status={status}")
        if event:
            print(f"[laptop1-consumer] event_id={event.get('event_id')}")
            print(f"[laptop1-consumer] parent_event_id={event.get('parent_event_id')}")
            print(f"[laptop1-consumer] correlation_id={event.get('correlation_id')}")
            print(f"[laptop1-consumer] incident_id={event.get('incident_id')}")
        if status not in ("STORED", "EXACT_DUPLICATE", "SEMANTIC_DUPLICATE"):
            sys.exit(1)
    else:
        print("[laptop1-consumer] Running continuous consumer... (press Ctrl+C to stop)")
        # Continuous loop if needed
        async def run_loop():
            nc = await nats.connect(args.nats_url)
            js = nc.jetstream()
            sub = await js.subscribe(
                args.subject,
                stream=args.stream,
                durable=args.consumer_name,
                manual_ack=True,
            )
            try:
                while True:
                    try:
                        msg = await sub.next_msg(timeout=5.0)
                        await consumer.process_message(msg)
                    except asyncio.TimeoutError:
                        await asyncio.sleep(0.1)
            finally:
                await sub.unsubscribe()
                await nc.close()

        try:
            asyncio.run(run_loop())
        except KeyboardInterrupt:
            print("\n[laptop1-consumer] Stopped by user.")


if __name__ == "__main__":
    main()
