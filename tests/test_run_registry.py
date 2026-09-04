"""Unit tests for RunRegistry provenance and FinalReportAssembler admission logic."""
from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import patch

from shared.run_registry import RunRegistry
from scripts.final_report_assembler import FinalReportAssembler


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


def test_run_registry_lifecycle_and_persistence(tmp_path: Path) -> None:
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)

    corr_id = "corr_runtime_001"
    inc_id = "order-service_51"

    assert registry.is_registered_run(corr_id) is False

    # 1. Register run
    entry = registry.register_run(corr_id, inc_id, root_event_id="evt_root_001")
    assert entry["correlation_id"] == corr_id
    assert entry["terminal_status"] == "RUNNING"
    assert registry.is_registered_run(corr_id) is True

    # 2. Update terminal status
    updated = registry.update_terminal_status(corr_id, "COMPLETED", terminal_event_id="evt_term_001")
    assert updated is not None
    assert updated["terminal_status"] == "COMPLETED"
    assert updated["terminal_event_id"] == "evt_term_001"

    # 3. Persistence across restart
    registry2 = RunRegistry(reg_file)
    assert registry2.is_registered_run(corr_id) is True
    saved = registry2.get_run(corr_id)
    assert saved is not None
    assert saved["terminal_status"] == "COMPLETED"


def test_unregistered_test_correlation_never_updates_latest(tmp_path: Path) -> None:
    reg_file = tmp_path / "engine" / "run_registry.json"
    run_state_dir = tmp_path / "run_state"
    final_reports_dir = tmp_path / "final_reports"

    with patch("scripts.final_report_assembler.RUN_STATE_DIR", run_state_dir), patch(
        "scripts.final_report_assembler.FINAL_REPORTS_DIR", final_reports_dir
    ):
        assembler = FinalReportAssembler(nats_url="nats://fake:4222", registry_file=reg_file)

        # Process synthetic/unregistered event (e.g. corr_test12345...)
        unregistered_corr = "corr_test1234567890abcdef1234567890a"
        e = make_sample_event("autosre.pipeline.completed.v1", event_id="e_unreg", correlation_id=unregistered_corr)

        status, report = assembler.process_event("autosre.pipeline.completed.v1", e, jetstream_seq=100)
        assert status == "FINALIZED"

        # Historical report MUST exist
        assert (final_reports_dir / unregistered_corr / "final_autosre_report.json").exists()

        # latest.json MUST NOT be created for unregistered correlation
        assert not (final_reports_dir / "latest.json").exists()
        assert not (final_reports_dir / "latest_meta.json").exists()


def test_registered_runtime_correlation_updates_latest(tmp_path: Path) -> None:
    reg_file = tmp_path / "engine" / "run_registry.json"
    run_state_dir = tmp_path / "run_state"
    final_reports_dir = tmp_path / "final_reports"

    registry = RunRegistry(reg_file)
    registered_corr = "corr_prod_001"
    registry.register_run(registered_corr, "order-service_51")

    with patch("scripts.final_report_assembler.RUN_STATE_DIR", run_state_dir), patch(
        "scripts.final_report_assembler.FINAL_REPORTS_DIR", final_reports_dir
    ):
        assembler = FinalReportAssembler(nats_url="nats://fake:4222", registry_file=reg_file)

        e = make_sample_event("autosre.pipeline.completed.v1", event_id="e_reg", correlation_id=registered_corr)
        status, report = assembler.process_event("autosre.pipeline.completed.v1", e, jetstream_seq=100)

        assert status == "FINALIZED"
        assert (final_reports_dir / "latest.json").exists()
        with open(final_reports_dir / "latest.json", "r", encoding="utf-8") as f:
            latest_data = json.load(f)
        assert latest_data["correlation_id"] == registered_corr


def test_newer_unregistered_cannot_replace_older_registered_latest(tmp_path: Path) -> None:
    reg_file = tmp_path / "engine" / "run_registry.json"
    run_state_dir = tmp_path / "run_state"
    final_reports_dir = tmp_path / "final_reports"

    registry = RunRegistry(reg_file)
    registered_corr = "corr_prod_001"
    registry.register_run(registered_corr, "order-service_51")

    with patch("scripts.final_report_assembler.RUN_STATE_DIR", run_state_dir), patch(
        "scripts.final_report_assembler.FINAL_REPORTS_DIR", final_reports_dir
    ):
        assembler = FinalReportAssembler(nats_url="nats://fake:4222", registry_file=reg_file)

        # 1. Registered older run (seq=100)
        e_reg = make_sample_event("autosre.pipeline.completed.v1", event_id="e_reg", correlation_id=registered_corr)
        assembler.process_event("autosre.pipeline.completed.v1", e_reg, jetstream_seq=100)

        # 2. Newer unregistered synthetic run (seq=500)
        e_unreg = make_sample_event("autosre.pipeline.completed.v1", event_id="e_unreg", correlation_id="corr_synthetic_newer")
        assembler.process_event("autosre.pipeline.completed.v1", e_unreg, jetstream_seq=500)

        # latest.json MUST still point to registered_corr
        with open(final_reports_dir / "latest.json", "r", encoding="utf-8") as f:
            latest_data = json.load(f)
        assert latest_data["correlation_id"] == registered_corr


def test_registered_newer_production_replaces_registered_older_production(tmp_path: Path) -> None:
    reg_file = tmp_path / "engine" / "run_registry.json"
    run_state_dir = tmp_path / "run_state"
    final_reports_dir = tmp_path / "final_reports"

    registry = RunRegistry(reg_file)
    corr_1 = "corr_prod_100"
    corr_2 = "corr_prod_200"

    registry.register_run(corr_1, "order-service_51")
    registry.register_run(corr_2, "order-service_51")

    with patch("scripts.final_report_assembler.RUN_STATE_DIR", run_state_dir), patch(
        "scripts.final_report_assembler.FINAL_REPORTS_DIR", final_reports_dir
    ):
        assembler = FinalReportAssembler(nats_url="nats://fake:4222", registry_file=reg_file)

        e1 = make_sample_event("autosre.pipeline.completed.v1", event_id="e1", correlation_id=corr_1)
        assembler.process_event("autosre.pipeline.completed.v1", e1, jetstream_seq=100)

        e2 = make_sample_event("autosre.pipeline.completed.v1", event_id="e2", correlation_id=corr_2)
        assembler.process_event("autosre.pipeline.completed.v1", e2, jetstream_seq=200)

        with open(final_reports_dir / "latest.json", "r", encoding="utf-8") as f:
            latest_data = json.load(f)
        assert latest_data["correlation_id"] == corr_2
