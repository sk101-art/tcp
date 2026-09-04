"""Unit tests for FinalReportAssembler idempotency, latest.json ordering, target resolution, and registry admission."""
from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import patch

from scripts.final_report_assembler import FinalReportAssembler
from shared.run_registry import RunRegistry


def make_sample_event(
    subject: str,
    event_id: str = "evt_00000000000000000000000000000001",
    root_event_id: str = "evt_00000000000000000000000000000001",
    correlation_id: str = "corr_00000000000000000000000000000001",
    incident_id: str = "order-service_51",
    payload: dict | None = None,
    created_at: str = "2026-09-04T12:00:00.000Z",
) -> dict:
    return {
        "event_id": event_id,
        "root_event_id": root_event_id,
        "correlation_id": correlation_id,
        "incident_id": incident_id,
        "timestamp": created_at,
        "payload": payload or {},
    }


def test_historical_replay_does_not_replace_newer_latest(tmp_path: Path) -> None:
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    registry.register_run("corr_newer", "order-service_51")
    registry.register_run("corr_older", "order-service_51")

    with patch("scripts.final_report_assembler.RUN_STATE_DIR", tmp_path / "run_state"), patch(
        "scripts.final_report_assembler.FINAL_REPORTS_DIR", tmp_path / "final_reports"
    ):
        (tmp_path / "run_state").mkdir(parents=True, exist_ok=True)
        (tmp_path / "final_reports").mkdir(parents=True, exist_ok=True)

        assembler = FinalReportAssembler(nats_url="nats://fake:4222", registry_file=reg_file)

        # 1. Process NEWER run (seq=500, ts=14:00)
        e_new = make_sample_event(
            "autosre.pipeline.completed.v1",
            event_id="evt_new",
            correlation_id="corr_newer",
            created_at="2026-09-04T14:00:00.000Z",
        )
        status, report = assembler.process_event("autosre.pipeline.completed.v1", e_new, jetstream_seq=500)
        assert status == "FINALIZED"

        latest_file = tmp_path / "final_reports" / "latest.json"
        with open(latest_file, "r", encoding="utf-8") as f:
            data_first = json.load(f)
        assert data_first["correlation_id"] == "corr_newer"

        # 2. Process REPLAYED HISTORICAL run (seq=200, ts=10:00)
        e_old = make_sample_event(
            "autosre.pipeline.completed.v1",
            event_id="evt_old",
            correlation_id="corr_older",
            created_at="2026-09-04T10:00:00.000Z",
        )
        status_old, report_old = assembler.process_event("autosre.pipeline.completed.v1", e_old, jetstream_seq=200)
        assert status_old == "FINALIZED"

        # Historical report MUST be created
        assert (tmp_path / "final_reports" / "corr_older" / "final_autosre_report.json").exists()

        # latest.json MUST NOT move backwards to older run
        with open(latest_file, "r", encoding="utf-8") as f:
            data_second = json.load(f)
        assert data_second["correlation_id"] == "corr_newer"


def test_newer_terminal_event_replaces_latest(tmp_path: Path) -> None:
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    registry.register_run("corr_1", "order-service_51")
    registry.register_run("corr_2", "order-service_51")

    with patch("scripts.final_report_assembler.RUN_STATE_DIR", tmp_path / "run_state"), patch(
        "scripts.final_report_assembler.FINAL_REPORTS_DIR", tmp_path / "final_reports"
    ):
        (tmp_path / "run_state").mkdir(parents=True, exist_ok=True)
        (tmp_path / "final_reports").mkdir(parents=True, exist_ok=True)

        assembler = FinalReportAssembler(nats_url="nats://fake:4222", registry_file=reg_file)

        # 1. First run
        e1 = make_sample_event("autosre.pipeline.completed.v1", event_id="e1", correlation_id="corr_1")
        assembler.process_event("autosre.pipeline.completed.v1", e1, jetstream_seq=100)

        # 2. Newer run
        e2 = make_sample_event("autosre.pipeline.completed.v1", event_id="e2", correlation_id="corr_2")
        assembler.process_event("autosre.pipeline.completed.v1", e2, jetstream_seq=200)

        with open(tmp_path / "final_reports" / "latest.json", "r", encoding="utf-8") as f:
            data = json.load(f)
        assert data["correlation_id"] == "corr_2"


def test_duplicate_terminal_does_not_change_latest(tmp_path: Path) -> None:
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    registry.register_run("corr_1", "order-service_51")

    with patch("scripts.final_report_assembler.RUN_STATE_DIR", tmp_path / "run_state"), patch(
        "scripts.final_report_assembler.FINAL_REPORTS_DIR", tmp_path / "final_reports"
    ):
        (tmp_path / "run_state").mkdir(parents=True, exist_ok=True)
        (tmp_path / "final_reports").mkdir(parents=True, exist_ok=True)

        assembler = FinalReportAssembler(nats_url="nats://fake:4222", registry_file=reg_file)

        e1 = make_sample_event("autosre.pipeline.completed.v1", event_id="e1", correlation_id="corr_1")
        status1, _ = assembler.process_event("autosre.pipeline.completed.v1", e1, jetstream_seq=100)
        assert status1 == "FINALIZED"

        # Re-delivering exact same terminal event_id
        status2, _ = assembler.process_event("autosre.pipeline.completed.v1", e1, jetstream_seq=100)
        assert status2 == "SKIPPED_DUPLICATE"


def test_terminal_order_uses_stream_sequence_when_available(tmp_path: Path) -> None:
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    registry.register_run("corr_A", "order-service_51")
    registry.register_run("corr_B", "order-service_51")

    with patch("scripts.final_report_assembler.RUN_STATE_DIR", tmp_path / "run_state"), patch(
        "scripts.final_report_assembler.FINAL_REPORTS_DIR", tmp_path / "final_reports"
    ):
        (tmp_path / "run_state").mkdir(parents=True, exist_ok=True)
        (tmp_path / "final_reports").mkdir(parents=True, exist_ok=True)

        assembler = FinalReportAssembler(nats_url="nats://fake:4222", registry_file=reg_file)

        # Run A: timestamp=12:00, seq=300
        eA = make_sample_event("autosre.pipeline.completed.v1", event_id="eA", correlation_id="corr_A", created_at="2026-09-04T12:00:00.000Z")
        assembler.process_event("autosre.pipeline.completed.v1", eA, jetstream_seq=300)

        # Run B: timestamp=11:59 (clock skew), but seq=400 (higher stream sequence)
        eB = make_sample_event("autosre.pipeline.completed.v1", event_id="eB", correlation_id="corr_B", created_at="2026-09-04T11:59:00.000Z")
        assembler.process_event("autosre.pipeline.completed.v1", eB, jetstream_seq=400)

        with open(tmp_path / "final_reports" / "latest.json", "r", encoding="utf-8") as f:
            data = json.load(f)
        assert data["correlation_id"] == "corr_B"


def test_logical_target_not_promoted_to_physical_target(tmp_path: Path) -> None:
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    corr_id = "corr_target_test"
    registry.register_run(corr_id, "order-service_51")

    with patch("scripts.final_report_assembler.RUN_STATE_DIR", tmp_path / "run_state"), patch(
        "scripts.final_report_assembler.FINAL_REPORTS_DIR", tmp_path / "final_reports"
    ):
        (tmp_path / "run_state").mkdir(parents=True, exist_ok=True)
        (tmp_path / "final_reports").mkdir(parents=True, exist_ok=True)

        assembler = FinalReportAssembler(nats_url="nats://fake:4222", registry_file=reg_file)

        # Phase 3 intent specifies logical_target = "postgres-db"
        e_p3 = make_sample_event(
            "autosre.phase3.completed.v1",
            event_id="e_p3",
            correlation_id=corr_id,
            payload={"selected_intent": {"target": "postgres-db", "action": "postgres.setting.update"}},
        )
        assembler.process_event("autosre.phase3.completed.v1", e_p3)

        # Phase 4 execution payload without physical target override
        e_p4 = make_sample_event(
            "autosre.phase4.execution.v1",
            event_id="e_p4",
            correlation_id=corr_id,
            payload={"target": {"container": "postgres-db", "action": "postgres.setting.update"}, "execution_status": "SUCCESS"},
        )
        assembler.process_event("autosre.phase4.execution.v1", e_p4)

        e_term = make_sample_event("autosre.pipeline.completed.v1", event_id="e_term", correlation_id=corr_id)
        _, report = assembler.process_event("autosre.pipeline.completed.v1", e_term)

        assert report["phase_4"]["logical_target"] == "postgres-db"
        assert report["phase_4"]["physical_execution_target"] is None


def test_authoritative_shadow_target_preserved(tmp_path: Path) -> None:
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    corr_id = "corr_shadow_test"
    registry.register_run(corr_id, "order-service_51")

    with patch("scripts.final_report_assembler.RUN_STATE_DIR", tmp_path / "run_state"), patch(
        "scripts.final_report_assembler.FINAL_REPORTS_DIR", tmp_path / "final_reports"
    ):
        (tmp_path / "run_state").mkdir(parents=True, exist_ok=True)
        (tmp_path / "final_reports").mkdir(parents=True, exist_ok=True)

        assembler = FinalReportAssembler(nats_url="nats://fake:4222", registry_file=reg_file)

        e_p4 = make_sample_event(
            "autosre.phase4.execution.v1",
            event_id="e_p4",
            correlation_id=corr_id,
            payload={"shadow_container": "shadow-postgres-db", "execution_status": "SUCCESS"},
        )
        assembler.process_event("autosre.phase4.execution.v1", e_p4)

        e_term = make_sample_event("autosre.pipeline.completed.v1", event_id="e_term", correlation_id=corr_id)
        _, report = assembler.process_event("autosre.pipeline.completed.v1", e_term)

        assert report["phase_4"]["physical_execution_target"] == "shadow-postgres-db"


def test_missing_physical_target_is_null(tmp_path: Path) -> None:
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    corr_id = "corr_null_target_test"
    registry.register_run(corr_id, "order-service_51")

    with patch("scripts.final_report_assembler.RUN_STATE_DIR", tmp_path / "run_state"), patch(
        "scripts.final_report_assembler.FINAL_REPORTS_DIR", tmp_path / "final_reports"
    ):
        (tmp_path / "run_state").mkdir(parents=True, exist_ok=True)
        (tmp_path / "final_reports").mkdir(parents=True, exist_ok=True)

        assembler = FinalReportAssembler(nats_url="nats://fake:4222", registry_file=reg_file)

        e_term = make_sample_event("autosre.pipeline.completed.v1", event_id="e_term", correlation_id=corr_id)
        _, report = assembler.process_event("autosre.pipeline.completed.v1", e_term)

        assert report["phase_4"]["physical_execution_target"] is None


def test_phase4_completed_propagates_physical_execution_target(tmp_path: Path) -> None:
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    corr_id = "corr_phase4_comp_target"
    registry.register_run(corr_id, "order-service_51")

    with patch("scripts.final_report_assembler.RUN_STATE_DIR", tmp_path / "run_state"), patch(
        "scripts.final_report_assembler.FINAL_REPORTS_DIR", tmp_path / "final_reports"
    ):
        assembler = FinalReportAssembler(nats_url="nats://fake:4222", registry_file=reg_file)

        e_p4_comp = make_sample_event(
            "autosre.phase4.completed.v1",
            event_id="e_p4_comp",
            correlation_id=corr_id,
            payload={
                "logical_target": "postgres-db",
                "physical_execution_target": "shadow-postgres-db",
                "rollback_status": "NOT_REQUIRED",
            },
        )
        assembler.process_event("autosre.phase4.completed.v1", e_p4_comp)

        e_term = make_sample_event("autosre.pipeline.completed.v1", event_id="e_term", correlation_id=corr_id)
        _, report = assembler.process_event("autosre.pipeline.completed.v1", e_term)

        assert report["phase_4"]["logical_target"] == "postgres-db"
        assert report["phase_4"]["physical_execution_target"] == "shadow-postgres-db"


def test_pipeline_completed_propagates_physical_execution_target(tmp_path: Path) -> None:
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    corr_id = "corr_pipe_comp_target"
    registry.register_run(corr_id, "order-service_51")

    with patch("scripts.final_report_assembler.RUN_STATE_DIR", tmp_path / "run_state"), patch(
        "scripts.final_report_assembler.FINAL_REPORTS_DIR", tmp_path / "final_reports"
    ):
        assembler = FinalReportAssembler(nats_url="nats://fake:4222", registry_file=reg_file)

        e_term = make_sample_event(
            "autosre.pipeline.completed.v1",
            event_id="e_term",
            correlation_id=corr_id,
            payload={
                "logical_target": "postgres-db",
                "physical_execution_target": "shadow-postgres-db",
                "final_outcome": "REMEDIATED",
            },
        )
        _, report = assembler.process_event("autosre.pipeline.completed.v1", e_term)

        assert report["phase_4"]["logical_target"] == "postgres-db"
        assert report["phase_4"]["physical_execution_target"] == "shadow-postgres-db"


def test_null_later_event_does_not_erase_authoritative_physical_target(tmp_path: Path) -> None:
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    corr_id = "corr_target_no_erase"
    registry.register_run(corr_id, "order-service_51")

    with patch("scripts.final_report_assembler.RUN_STATE_DIR", tmp_path / "run_state"), patch(
        "scripts.final_report_assembler.FINAL_REPORTS_DIR", tmp_path / "final_reports"
    ):
        assembler = FinalReportAssembler(nats_url="nats://fake:4222", registry_file=reg_file)

        e_p4_comp = make_sample_event(
            "autosre.phase4.completed.v1",
            event_id="e_p4_comp",
            correlation_id=corr_id,
            payload={
                "logical_target": "postgres-db",
                "physical_execution_target": "shadow-postgres-db",
            },
        )
        assembler.process_event("autosre.phase4.completed.v1", e_p4_comp)

        e_term = make_sample_event(
            "autosre.pipeline.completed.v1",
            event_id="e_term",
            correlation_id=corr_id,
            payload={"final_outcome": "REMEDIATED"},
        )
        _, report = assembler.process_event("autosre.pipeline.completed.v1", e_term)

        assert report["phase_4"]["logical_target"] == "postgres-db"
        assert report["phase_4"]["physical_execution_target"] == "shadow-postgres-db"
