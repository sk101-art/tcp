"""Unit tests for Phase34 Result Consumer, Validation, Store, and Parity."""
from __future__ import annotations

import copy
import json
import sys
import tempfile
import uuid
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))

from transport.result_consumer import Phase34ResultConsumer
from transport.result_store import ResultStore, ResultStoreOutcome
from transport.result_validation import validate_phase34_result_schema, validate_traceability
from transport.state_store import TransportStateStore

SCHEMA_PATH = Path(__file__).resolve().parent.parent.parent / "shared" / "contracts" / "phase34_completed_v1.schema.json"


def make_valid_phase34_result_event(
    root_event_id: str = "evt_00000000000000000000000000000001",
    parent_event_id: str = "evt_70cbb2cc70b04630ae49698d7fac19f7",
    correlation_id: str = "corr_2e1ea3d8df5345dcb3b15f623c51e827",
    incident_id: str = "order-service_51",
    input_payload_sha256: str = "a" * 64,
    report_hash: str = "b" * 64,
    events_log_hash: str = "c" * 64,
) -> dict[str, Any]:
    return {
        "schema_version": "v1",
        "event_id": f"evt_{uuid.uuid4().hex}",
        "event_type": "autosre.phase34.completed",
        "incident_id": incident_id,
        "root_event_id": root_event_id,
        "parent_event_id": parent_event_id,
        "correlation_id": correlation_id,
        "created_at": "2026-09-04T08:00:00Z",
        "source": {
            "engine": "laptop2",
            "git_sha": "ce1d50d8252fe4f160a82fbcfacead9458855a13",
            "generated_at": "2026-09-04T08:00:00Z",
        },
        "final_outcome": "SANDBOX_VERIFIED",
        "phase_3": {
            "status": "COMPLETED",
            "confidence_score": 0.95,
            "orchestrator_decision": "SCALE_REPLICAS",
            "safety_status": "PASSED",
            "selected_intent": {"action": "scale"},
        },
        "rl_advisory": {
            "status": "ADVISED",
            "operating_mode": "SHADOW",
            "advisory_decision": "SCALE_REPLICAS",
            "advisory_confidence": 0.92,
            "feature_schema_version": "v1",
            "feature_hash": "d" * 64,
        },
        "phase_4": {
            "status": "SANDBOX_VERIFIED",
            "target": {"deployment": "order-service"},
            "attestation_status": "PASSED",
            "execution_status": "SUCCESS",
            "execution_capability": "KUBERNETES",
            "verification_status": "PASSED",
            "rollback_status": "NOT_RUN",
        },
        "integrity": {
            "input_payload_sha256": input_payload_sha256,
            "report_hash": report_hash,
            "events_log_hash": events_log_hash,
        },
    }


class MockMessage:
    def __init__(self, data_dict: dict[str, Any]) -> None:
        self.data = json.dumps(data_dict).encode("utf-8")
        self.acked = False
        self.termed = False

    async def ack(self) -> None:
        self.acked = True

    async def term(self) -> None:
        self.termed = True


def test_schema_file_exists_and_valid() -> None:
    assert SCHEMA_PATH.is_file(), "phase34_completed_v1.schema.json does not exist in shared/contracts/"
    with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
        schema = json.load(f)
    assert schema.get("title") == "Phase34CompletedV1"
    assert "autosre.phase34.completed" in schema["properties"]["event_type"]["enum"]


def test_valid_result_event_accepted() -> None:
    event = make_valid_phase34_result_event()
    errors = validate_phase34_result_schema(event)
    assert errors == [], f"Expected no errors, got: {errors}"


def test_malformed_schema_rejected() -> None:
    event = make_valid_phase34_result_event()
    event["schema_version"] = "v2"  # invalid
    errors = validate_phase34_result_schema(event)
    assert len(errors) > 0


def test_no_hidden_reasoning_fields_accepted() -> None:
    event = make_valid_phase34_result_event()
    event["hidden_reasoning_field"] = "secret_chain_of_thought"
    errors = validate_phase34_result_schema(event)
    assert len(errors) > 0


def test_traceability_validations() -> None:
    with tempfile.TemporaryDirectory() as tmp_dir:
        pub_db = Path(tmp_dir) / "laptop1_transport.db"
        pub_store = TransportStateStore(pub_db)

        parent_evt_id = "evt_70cbb2cc70b04630ae49698d7fac19f7"
        corr_id = "corr_2e1ea3d8df5345dcb3b15f623c51e827"
        inc_id = "order-service_51"
        payload_hash = "a" * 64

        pub_store.record_published(
            incident_id=inc_id,
            payload_hash=payload_hash,
            event_id=parent_evt_id,
            correlation_id=corr_id,
            published_at="2026-09-04T07:00:00Z",
        )

        # 1. Valid traceability
        valid_event = make_valid_phase34_result_event(
            parent_event_id=parent_evt_id,
            correlation_id=corr_id,
            incident_id=inc_id,
            input_payload_sha256=payload_hash,
        )
        assert validate_traceability(valid_event, pub_store) == []

        # 2. Wrong parent_event_id
        wrong_parent = copy.deepcopy(valid_event)
        wrong_parent["parent_event_id"] = "evt_00000000000000000000000000000000"
        errs = validate_traceability(wrong_parent, pub_store)
        assert len(errs) > 0 and any("REJECT_TRACEABILITY" in e for e in errs)

        # 3. Wrong correlation_id
        wrong_corr = copy.deepcopy(valid_event)
        wrong_corr["correlation_id"] = "corr_00000000000000000000000000000000"
        errs = validate_traceability(wrong_corr, pub_store)
        assert len(errs) > 0 and any("correlation_id" in e for e in errs)

        # 4. Wrong incident_id
        wrong_inc = copy.deepcopy(valid_event)
        wrong_inc["incident_id"] = "postgres-db_84"
        errs = validate_traceability(wrong_inc, pub_store)
        assert len(errs) > 0 and any("incident_id" in e for e in errs)

        # 5. Wrong input_payload_sha256
        wrong_payload_hash = copy.deepcopy(valid_event)
        wrong_payload_hash["integrity"]["input_payload_sha256"] = "f" * 64
        errs = validate_traceability(wrong_payload_hash, pub_store)
        assert len(errs) > 0 and any("input_payload_sha256" in e for e in errs)


def test_durable_result_store_and_dedup() -> None:
    with tempfile.TemporaryDirectory() as tmp_dir:
        res_db = Path(tmp_dir) / "laptop1_results.db"
        store = ResultStore(res_db)

        parent_evt_id = "evt_70cbb2cc70b04630ae49698d7fac19f7"
        report_hash_v1 = "b" * 64
        event_log_hash = "c" * 64

        event1 = make_valid_phase34_result_event(
            parent_event_id=parent_evt_id,
            report_hash=report_hash_v1,
            events_log_hash=event_log_hash,
        )

        # 1. First persist -> STORED
        outcome1 = store.persist_result(event1)
        assert outcome1 == ResultStoreOutcome.STORED

        # Exact report_hash and event_log_hash persisted
        rec1 = store.get_result_by_event_id(event1["event_id"])
        assert rec1 is not None
        assert rec1["report_hash"] == report_hash_v1
        assert rec1["event_log_hash"] == event_log_hash
        assert rec1["status"] == "STORED"
        assert rec1["phase3_status"] == "COMPLETED"
        assert rec1["rl_operating_mode"] == "SHADOW"
        assert rec1["phase4_status"] == "SANDBOX_VERIFIED"

        # 2. Same event_id -> EXACT_DUPLICATE
        outcome2 = store.persist_result(event1)
        assert outcome2 == ResultStoreOutcome.EXACT_DUPLICATE

        # 3. Different event_id, same parent_event_id + report_hash -> SEMANTIC_DUPLICATE
        event2 = copy.deepcopy(event1)
        event2["event_id"] = f"evt_{uuid.uuid4().hex}"
        outcome3 = store.persist_result(event2)
        assert outcome3 == ResultStoreOutcome.SEMANTIC_DUPLICATE

        # 4. Changed report_hash for same parent_event_id -> STORED (new version)
        report_hash_v2 = "e" * 64
        event3 = copy.deepcopy(event1)
        event3["event_id"] = f"evt_{uuid.uuid4().hex}"
        event3["integrity"]["report_hash"] = report_hash_v2
        outcome4 = store.persist_result(event3)
        assert outcome4 == ResultStoreOutcome.STORED

        # Check that both versions exist in DB
        versions = store.get_result_by_parent_event_id(parent_evt_id)
        assert len(versions) == 2
        assert {v["report_hash"] for v in versions} == {report_hash_v1, report_hash_v2}


def test_ack_only_after_durable_persistence() -> None:
    import asyncio

    with tempfile.TemporaryDirectory() as tmp_dir:
        pub_db = Path(tmp_dir) / "laptop1_transport.db"
        res_db = Path(tmp_dir) / "laptop1_results.db"
        pub_store = TransportStateStore(pub_db)
        res_store = ResultStore(res_db)

        parent_evt_id = "evt_70cbb2cc70b04630ae49698d7fac19f7"
        corr_id = "corr_2e1ea3d8df5345dcb3b15f623c51e827"
        inc_id = "order-service_51"
        payload_hash = "a" * 64

        pub_store.record_published(
            incident_id=inc_id,
            payload_hash=payload_hash,
            event_id=parent_evt_id,
            correlation_id=corr_id,
            published_at="2026-09-04T07:00:00Z",
        )

        consumer = Phase34ResultConsumer(
            publisher_store=pub_store,
            result_store=res_store,
        )

        event = make_valid_phase34_result_event(
            parent_event_id=parent_evt_id,
            correlation_id=corr_id,
            incident_id=inc_id,
            input_payload_sha256=payload_hash,
        )
        msg = MockMessage(event)

        status, parsed = asyncio.run(consumer.process_message(msg))

        assert status == "STORED"
        assert msg.acked is True, "Message MUST be ACKed after durable persistence"
        assert msg.termed is False

        # Confirm persisted record in DB
        stored = res_store.get_result_by_event_id(event["event_id"])
        assert stored is not None


def test_input_event_state_unchanged() -> None:
    event = make_valid_phase34_result_event()
    original_event = copy.deepcopy(event)

    with tempfile.TemporaryDirectory() as tmp_dir:
        res_db = Path(tmp_dir) / "laptop1_results.db"
        store = ResultStore(res_db)
        store.persist_result(event)

    assert event == original_event, "ResultStore mutated input event object!"
