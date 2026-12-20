#!/usr/bin/env python3
"""Stage A Correction Verification Script."""
from __future__ import annotations

import argparse
import asyncio
import copy
import json
import os
import sys
import uuid
from pathlib import Path

# Ensure project root is in sys.path
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import nats
from transport.canonical_json import compute_payload_hash
from transport.nats_client import DEFAULT_NATS_URL, DEFAULT_SUBJECT
from transport.state_store import TransportStateStore
from transport.validation import validate_incident_event
from scripts.laptop1_incident_publisher import load_dataset, construct_event, select_incidents, run_publisher


from nats.js.api import DeliverPolicy


async def verify_subscriber(state_db_path: Path, expected_hash: str) -> tuple[str, str, str, str, str, int, int]:
    """Independent diagnostic subscriber verification."""
    store = TransportStateStore(str(state_db_path))
    rec = store.get_published_record("postgres-db_84")
    assert rec is not None, "State DB does not contain record for postgres-db_84"
    expected_event_id = rec["event_id"]
    expected_corr_id = rec["correlation_id"]

    nc = await nats.connect(DEFAULT_NATS_URL)
    js = nc.jetstream()

    durable_name = f"stage_a_verify_{uuid.uuid4().hex[:8]}"
    sub = await js.subscribe(DEFAULT_SUBJECT, stream="AUTOSRE", durable=durable_name, deliver_policy=DeliverPolicy.LAST)
    try:
        msg = await sub.next_msg(timeout=5.0)
        data = json.loads(msg.data.decode("utf-8"))
        await msg.ack()

        payload = data.get("payload", {})
        canonical_keys = set(payload.keys())
        expected_keys = {
            "system_context",
            "incident_event",
            "infrastructure_topology",
            "service_health_status",
            "telemetry_evidence",
            "injected_chaos_context",
        }
        assert canonical_keys == expected_keys, f"Canonical keys mismatch: {canonical_keys} != {expected_keys}"

        inc_id = payload.get("incident_event", {}).get("incident_id")
        assert inc_id == "postgres-db_84", f"Incident ID mismatch: {inc_id} != postgres-db_84"

        recomputed_hash = compute_payload_hash(payload)
        assert recomputed_hash == expected_hash, f"Hash mismatch: {recomputed_hash} != {expected_hash}"

        received_corr_id = data.get("correlation_id")
        assert received_corr_id == expected_corr_id, f"Corr ID mismatch: {received_corr_id} != {expected_corr_id}"

        received_event_id = data.get("event_id")
        assert received_event_id == expected_event_id, f"Event ID mismatch: {received_event_id} != {expected_event_id}"

        msg_meta = msg.metadata
        return "PASS", recomputed_hash, received_event_id, received_corr_id, msg_meta.stream, msg_meta.sequence.stream, len(msg.data)
    except Exception as exc:
        print(f"[verifier] Subscriber verification failed: {exc}")
        return "FAIL", "", "", "", "", 0, 0
    finally:
        await sub.unsubscribe()
        await nc.close()


def main():
    print("=== STAGE A CORRECTION VERIFIER ===")

    # 1. Load dataset & verify data structure
    dataset_path = PROJECT_ROOT / "laptop1" / "frontend_data" / "unified_master_dataset.json"
    dataset = load_dataset(dataset_path)
    selected = select_incidents(dataset, "postgres-db_84", False)
    raw_incident = selected[0]

    # Immutability check
    original_copy = copy.deepcopy(raw_incident)
    laptop1_dir = dataset_path.parent.parent

    event, inc_id, payload_hash = construct_event(raw_incident, dataset, laptop1_dir)

    payload_keys = set(event["payload"].keys())
    print(f"Top-level payload keys: {sorted(list(payload_keys))}")
    assert payload_keys == {
        "system_context",
        "incident_event",
        "infrastructure_topology",
        "service_health_status",
        "telemetry_evidence",
        "injected_chaos_context",
    }
    assert event["payload"]["incident_event"]["incident_id"] == "postgres-db_84"
    assert raw_incident == original_copy, "Dataset mutated during event construction!"
    print("Immutability test: PASS")

    # 2. Reset temporary state DB
    verify_db = PROJECT_ROOT / "runtime" / "stage_a_verify.db"
    if verify_db.exists():
        try:
            os.remove(verify_db)
        except Exception:
            pass

    # 3. Publish once using temp state DB
    args = argparse.Namespace(
        dataset=str(dataset_path),
        incident_id="postgres-db_84",
        all_new=False,
        state_db=str(verify_db),
        dry_run=False,
        nats_url=DEFAULT_NATS_URL,
        subject=DEFAULT_SUBJECT,
    )
    exit_code = asyncio.run(run_publisher(args))
    assert exit_code == 0, "Publish failed!"

    # 4. Verify subscriber
    sub_res, recomputed_hash, rec_evt_id, rec_corr_id, rec_stream, rec_seq, rec_bytes = asyncio.run(
        verify_subscriber(verify_db, payload_hash)
    )
    print(f"SUBSCRIBER_RECEIVE_VERIFIED: {sub_res}")
    print(f"Received event_id: {rec_evt_id}")
    print(f"Received correlation_id: {rec_corr_id}")
    print(f"Recomputed SHA-256: {recomputed_hash}")
    print(f"Stream: {rec_stream}, Seq: {rec_seq}, Size: {rec_bytes} bytes")

    # 5. Restart dedup test
    print("Testing restart deduplication...")
    exit_code_dedup = asyncio.run(run_publisher(args))
    assert exit_code_dedup == 0, "Deduplication publish attempt failed!"

    print("=== VERIFICATION COMPLETE ===")


if __name__ == "__main__":
    main()
