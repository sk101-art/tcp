#!/usr/bin/env python3
"""Laptop1 Outbound Transport Publisher CLI.

Reads Laptop1's unified_master_dataset.json and publishes outbound transport events
(autosre.incident.ready.v1) to NATS JetStream.

Usage:
  python scripts/laptop1_incident_publisher.py --dataset laptop1/frontend_data/unified_master_dataset.json --incident-id postgres-db_84
  python scripts/laptop1_incident_publisher.py --dataset laptop1/frontend_data/unified_master_dataset.json --all-new
  python scripts/laptop1_incident_publisher.py --dataset laptop1/frontend_data/unified_master_dataset.json --incident-id postgres-db_84 --dry-run
"""
from __future__ import annotations

import argparse
import asyncio
import copy
import json
import subprocess
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Ensure project root is in sys.path
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from transport.canonical_json import canonicalize_json, compute_payload_hash
from transport.nats_client import DEFAULT_NATS_URL, DEFAULT_SUBJECT, NatsTransportClient
from transport.state_store import TransportStateStore
from transport.validation import CANONICAL_BLOCKS, validate_incident_event


def get_git_sha(repo_dir: Path) -> str | None:
    """Retrieve current HEAD git commit SHA if available."""
    try:
        res = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=str(repo_dir),
            capture_output=True,
            text=True,
            check=False,
        )
        if res.returncode == 0:
            return res.stdout.strip()
    except Exception:
        pass
    return None


def load_dataset(dataset_path: Path) -> dict[str, Any]:
    if not dataset_path.is_file():
        raise FileNotFoundError(f"Dataset file not found: {dataset_path}")
    with open(dataset_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict) or "incidents" not in data:
        raise ValueError(f"{dataset_path} does not contain a top-level 'incidents' array")
    return data


def select_incidents(dataset: dict[str, Any], incident_id: str | None, all_new: bool) -> list[dict[str, Any]]:
    incidents = dataset.get("incidents", [])
    if not incidents:
        raise ValueError("Dataset 'incidents' array is empty")

    if incident_id:
        target = next(
            (i for i in incidents if i.get("incident_event", {}).get("incident_id") == incident_id),
            None,
        )
        if target is None:
            raise ValueError(f"Incident ID '{incident_id}' not present in dataset")
        return [copy.deepcopy(target)]
    elif all_new:
        return [copy.deepcopy(i) for i in incidents]
    else:
        raise ValueError("Must specify either --incident-id ID or --all-new")


def construct_event(
    entry: dict[str, Any],
    dataset_meta: dict[str, Any],
    laptop1_dir: Path,
) -> tuple[dict[str, Any], str, str]:
    """Construct one transport event from an incident entry.

    Returns (event_dict, incident_id, payload_hash).
    """
    missing_blocks = [b for b in CANONICAL_BLOCKS if not entry.get(b)]
    if missing_blocks:
        raise ValueError(f"Incident missing required canonical blocks: {missing_blocks}")

    incident_event = entry.get("incident_event", {})
    incident_id = incident_event.get("incident_id")
    if not incident_id or not isinstance(incident_id, str):
        raise ValueError("Incident missing required 'incident_event.incident_id'")

    # Construct payload with ONLY the six canonical blocks
    payload = {b: entry[b] for b in CANONICAL_BLOCKS}
    payload_hash = compute_payload_hash(payload)

    event_id = f"evt_{uuid.uuid4().hex}"
    correlation_id = f"corr_{uuid.uuid4().hex}"
    sent_at = datetime.now(timezone.utc).isoformat()

    git_sha = get_git_sha(laptop1_dir)
    dataset_version = dataset_meta.get("version") or dataset_meta.get("dataset_version") or None
    generated_at = dataset_meta.get("generated_at") or None

    event = {
        "schema_version": "1.0",
        "event_type": "autosre.incident.ready",
        "event_id": event_id,
        "correlation_id": correlation_id,
        "incident_id": incident_id,
        "source": {
            "engine": "laptop1",
            "dataset_version": dataset_version,
            "git_sha": git_sha,
            "generated_at": generated_at,
        },
        "transport": {
            "sent_at": sent_at,
            "payload_sha256": payload_hash,
        },
        "payload": payload,
    }

    errors = validate_incident_event(event)
    if errors:
        raise ValueError(f"Validation failed for incident '{incident_id}': {errors}")

    return event, incident_id, payload_hash


async def run_publisher(args: argparse.Namespace) -> int:
    dataset_path = Path(args.dataset).resolve()
    dataset = load_dataset(dataset_path)

    laptop1_dir = dataset_path.parent.parent if dataset_path.parent.name == "frontend_data" else dataset_path.parent

    selected_entries = select_incidents(dataset, args.incident_id, args.all_new)
    state_store = TransportStateStore(args.state_db)

    nats_client: NatsTransportClient | None = None
    if not args.dry_run:
        nats_client = NatsTransportClient(nats_url=args.nats_url, subject=args.subject)
        await nats_client.connect()

    published_count = 0
    skipped_count = 0

    try:
        for entry in selected_entries:
            try:
                event, inc_id, payload_hash = construct_event(entry, dataset, laptop1_dir)
            except ValueError as exc:
                print(f"[publisher] ERROR constructing event: {exc}")
                if len(selected_entries) == 1:
                    return 1
                continue

            if not state_store.should_publish(inc_id, payload_hash):
                print(f"[publisher] SKIPPED_UNCHANGED incidentId={inc_id} hash={payload_hash[:12]}")
                skipped_count += 1
                continue

            if args.dry_run:
                print(
                    f"[publisher] DRY_RUN VALIDATED incidentId={inc_id} "
                    f"eventId={event['event_id']} corrId={event['correlation_id']} "
                    f"hash={payload_hash[:12]}"
                )
                published_count += 1
                continue

            # Live publish mode
            payload_bytes = canonicalize_json(event)
            ack = await nats_client.publish_event(event["event_id"], payload_bytes)

            # Persist state ONLY AFTER JetStream PubAck succeeds
            state_store.record_published(
                incident_id=inc_id,
                payload_hash=payload_hash,
                event_id=event["event_id"],
                correlation_id=event["correlation_id"],
                published_at=event["transport"]["sent_at"],
                status="PUBLISHED",
            )

            print(
                f"[publisher] PUBLISHED incidentId={inc_id} eventId={event['event_id']} "
                f"corrId={event['correlation_id']} stream={ack.stream} seq={ack.seq} "
                f"bytes={len(payload_bytes)}"
            )
            published_count += 1

    finally:
        if nats_client:
            await nats_client.close()

    print(f"[publisher] Summary: {published_count} published/validated, {skipped_count} skipped")
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--dataset",
        type=str,
        default="laptop1/frontend_data/unified_master_dataset.json",
        help="Path to Laptop1 unified_master_dataset.json",
    )
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--incident-id", type=str, help="Specific incident_id to publish")
    group.add_argument("--all-new", action="store_true", help="Publish all new or modified incidents")
    parser.add_argument("--state-db", type=str, default="runtime/laptop1_transport.db", help="Path to SQLite state DB")
    parser.add_argument("--dry-run", action="store_true", help="Validate without publishing to NATS or updating state DB")
    parser.add_argument("--nats-url", type=str, default=DEFAULT_NATS_URL, help="NATS server URL")
    parser.add_argument("--subject", type=str, default=DEFAULT_SUBJECT, help="NATS subject")

    args = parser.parse_args()
    exit_code = asyncio.run(run_publisher(args))
    sys.exit(exit_code)


if __name__ == "__main__":
    main()
