"""Unit tests for SQLite persistent state store and publisher immutability."""
from __future__ import annotations

import copy
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))

from transport.state_store import TransportStateStore
from scripts.laptop1_incident_publisher import construct_event


def test_state_store_lifecycle() -> None:
    with tempfile.TemporaryDirectory() as tmp_dir:
        db_path = Path(tmp_dir) / "test_transport.db"
        store = TransportStateStore(db_path)

        inc_id = "postgres-db_84"
        hash_v1 = "a" * 64
        hash_v2 = "b" * 64

        # 1. New incident publishes
        assert store.should_publish(inc_id, hash_v1) is True

        # 2. Record publish
        store.record_published(
            incident_id=inc_id,
            payload_hash=hash_v1,
            event_id="evt_001",
            correlation_id="corr_001",
            published_at="2026-09-04T06:00:00Z",
        )

        # 3. Same hash skips
        assert store.should_publish(inc_id, hash_v1) is False

        # 4. Changed hash republishes
        assert store.should_publish(inc_id, hash_v2) is True

        # 5. State survives DB reconnect
        store2 = TransportStateStore(db_path)
        assert store2.should_publish(inc_id, hash_v1) is False
        record = store2.get_published_record(inc_id)
        assert record is not None
        assert record["payload_hash"] == hash_v1
        assert record["event_id"] == "evt_001"


def test_failed_publish_does_not_persist_state() -> None:
    with tempfile.TemporaryDirectory() as tmp_dir:
        db_path = Path(tmp_dir) / "test_transport.db"
        store = TransportStateStore(db_path)

        inc_id = "order-service_51"
        payload_hash = "c" * 64

        assert store.should_publish(inc_id, payload_hash) is True
        # Simulate publish failure: record_published is NOT called
        assert store.get_published_record(inc_id) is None
        # Still returns True on subsequent check
        assert store.should_publish(inc_id, payload_hash) is True


def test_dataset_immutability() -> None:
    entry = {
        "system_context": {"cluster": "test"},
        "incident_event": {"incident_id": "payment-service_51"},
        "infrastructure_topology": {"nodes": []},
        "service_health_status": {"health": 1.0},
        "telemetry_evidence": {"logs": []},
        "injected_chaos_context": {"chaos": "none"},
    }
    original_entry = copy.deepcopy(entry)
    dataset_meta = {"version": "1.0", "generated_at": "2026-09-01T10:02:43Z"}

    laptop1_dir = Path("laptop1")
    event, inc_id, payload_hash = construct_event(entry, dataset_meta, laptop1_dir)

    assert entry == original_entry, "construct_event mutated input entry dictionary!"
