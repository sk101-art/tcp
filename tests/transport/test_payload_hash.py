"""Unit tests for Canonical JSON hashing."""
from __future__ import annotations

import copy
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))

from transport.canonical_json import canonicalize_json, compute_payload_hash


def test_hash_deterministic_across_dict_key_order() -> None:
    dict1 = {
        "b": 2,
        "a": 1,
        "nested": {"z": 10, "y": 20},
    }
    dict2 = {
        "a": 1,
        "nested": {"y": 20, "z": 10},
        "b": 2,
    }
    bytes1 = canonicalize_json(dict1)
    bytes2 = canonicalize_json(dict2)
    assert bytes1 == bytes2
    assert compute_payload_hash(dict1) == compute_payload_hash(dict2)


def test_utf8_content_deterministic() -> None:
    data = {"message": "Incident in postgres-db 🔥 故障"}
    hash1 = compute_payload_hash(data)
    hash2 = compute_payload_hash(data)
    assert hash1 == hash2
    assert len(hash1) == 64


def test_changing_payload_changes_hash() -> None:
    payload1 = {"service_health_status": {"score": 0.5}}
    payload2 = {"service_health_status": {"score": 0.6}}
    assert compute_payload_hash(payload1) != compute_payload_hash(payload2)


def test_changing_event_metadata_does_not_change_payload_hash() -> None:
    payload = {
        "system_context": {},
        "incident_event": {"incident_id": "test_1"},
        "infrastructure_topology": {},
        "service_health_status": {},
        "telemetry_evidence": {},
        "injected_chaos_context": {},
    }
    hash_before = compute_payload_hash(payload)

    # Event metadata changes (e.g. event_id, sent_at)
    event1 = {"event_id": "evt_1", "sent_at": "2026-09-04T06:00:00Z", "payload": payload}
    event2 = {"event_id": "evt_2", "sent_at": "2026-09-04T06:05:00Z", "payload": payload}

    assert compute_payload_hash(event1["payload"]) == hash_before
    assert compute_payload_hash(event2["payload"]) == hash_before
