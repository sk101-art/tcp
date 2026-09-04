"""Unit tests for Incident Transport Contract (autosre.incident.ready.v1)."""
from __future__ import annotations

import copy
import sys
import uuid
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))

from transport.canonical_json import compute_payload_hash
from transport.validation import validate_incident_event


def make_valid_payload() -> dict[str, Any]:
    return {
        "system_context": {"cluster": "prod-us-east-1"},
        "incident_event": {
            "incident_id": "postgres-db_84",
            "target_service": "postgres-db",
            "severity": "CRITICAL",
        },
        "infrastructure_topology": {"nodes": ["db-01"]},
        "service_health_status": {"health_score": 0.2},
        "telemetry_evidence": {"error_rate": 0.85},
        "injected_chaos_context": {"experiment": "db_disk_fill"},
    }


def make_valid_event() -> dict[str, Any]:
    payload = make_valid_payload()
    payload_hash = compute_payload_hash(payload)
    return {
        "schema_version": "1.0",
        "event_type": "autosre.incident.ready",
        "event_id": f"evt_{uuid.uuid4().hex}",
        "correlation_id": f"corr_{uuid.uuid4().hex}",
        "incident_id": "postgres-db_84",
        "source": {
            "engine": "laptop1",
            "dataset_version": "1.0",
            "git_sha": "cffb15e2b6e30e834bbb5c84eb355e42c99f9094",
            "generated_at": "2026-09-01T10:02:43Z",
        },
        "transport": {
            "sent_at": "2026-09-04T06:00:00Z",
            "payload_sha256": payload_hash,
        },
        "payload": payload,
    }


def test_valid_event_passes() -> None:
    event = make_valid_event()
    errors = validate_incident_event(event)
    assert errors == [], f"Expected valid event but got errors: {errors}"


def test_missing_canonical_block_fails() -> None:
    event = make_valid_event()
    del event["payload"]["injected_chaos_context"]
    errors = validate_incident_event(event)
    assert len(errors) > 0
    assert any("injected_chaos_context" in e for e in errors)


def test_extra_controlled_payload_field_fails() -> None:
    event = make_valid_event()
    event["payload"]["extra_illegal_field"] = {"foo": "bar"}
    errors = validate_incident_event(event)
    assert len(errors) > 0
    assert any("extra_illegal_field" in e for e in errors)


def test_incident_id_mismatch_fails() -> None:
    event = make_valid_event()
    event["incident_id"] = "order-service_51"  # differs from payload.incident_event.incident_id
    errors = validate_incident_event(event)
    assert len(errors) > 0
    assert any("Semantic error: top-level incident_id" in e for e in errors)


def test_invalid_payload_hash_fails() -> None:
    event = make_valid_event()
    event["transport"]["payload_sha256"] = "a" * 64
    errors = validate_incident_event(event)
    assert len(errors) > 0
    assert any("does not match recomputed hash" in e for e in errors)


def test_event_and_correlation_ids() -> None:
    event = make_valid_event()
    assert event["event_id"] != ""
    assert event["correlation_id"] != ""
    assert event["event_id"] != event["correlation_id"]
    assert event["event_id"].startswith("evt_")
    assert event["correlation_id"].startswith("corr_")


def test_exact_canonical_six_block_keys() -> None:
    event = make_valid_event()
    assert set(event["payload"].keys()) == {
        "system_context",
        "incident_event",
        "infrastructure_topology",
        "service_health_status",
        "telemetry_evidence",
        "injected_chaos_context",
    }
