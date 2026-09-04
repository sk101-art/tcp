"""Unit tests for Laptop 1 Engine Service state machine, concurrency control, and restart recovery."""
import asyncio
import json
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from scripts.laptop1_engine_service import Laptop1EngineService
from shared.run_registry import RunRegistry


def test_engine_service_initialization_and_defaults(tmp_path: Path) -> None:
    with patch("scripts.laptop1_engine_service.ENGINE_DIR", tmp_path), patch(
        "scripts.laptop1_engine_service.ENGINE_STATE_FILE", tmp_path / "laptop1_state.json"
    ), patch("scripts.laptop1_engine_service.ENGINE_STATUS_FILE", tmp_path / "laptop1_status.json"):
        service = Laptop1EngineService(auto_chaos=False)
        assert service.state == "STARTING"
        assert service.auto_chaos is False
        assert service.max_concurrent_incidents == 1


def test_engine_service_state_transitions_and_persistence(tmp_path: Path) -> None:
    state_file = tmp_path / "laptop1_state.json"
    status_file = tmp_path / "laptop1_status.json"

    with patch("scripts.laptop1_engine_service.ENGINE_DIR", tmp_path), patch(
        "scripts.laptop1_engine_service.ENGINE_STATE_FILE", state_file
    ), patch("scripts.laptop1_engine_service.ENGINE_STATUS_FILE", status_file):
        service = Laptop1EngineService(auto_chaos=False)

        service.transition_to("IDLE", phase="idle")
        assert service.state == "IDLE"
        assert state_file.exists()
        assert status_file.exists()

        with open(state_file, "r", encoding="utf-8") as f:
            st = json.load(f)
        assert st["engine_state"] == "IDLE"
        assert st["phase"] == "idle"

        # DEGRADED state transition test
        service.transition_to("DEGRADED", error="NATS offline")
        assert service.state == "DEGRADED"
        assert service.last_error == "NATS offline"

        with open(status_file, "r", encoding="utf-8") as f:
            stat = json.load(f)
        assert stat["healthy"] is False


def test_engine_service_concurrency_control(tmp_path: Path) -> None:
    with patch("scripts.laptop1_engine_service.ENGINE_DIR", tmp_path), patch(
        "scripts.laptop1_engine_service.ENGINE_STATE_FILE", tmp_path / "laptop1_state.json"
    ), patch("scripts.laptop1_engine_service.ENGINE_STATUS_FILE", tmp_path / "laptop1_status.json"):
        service = Laptop1EngineService(auto_chaos=False)
        service.active_correlation_id = "corr_existing_unresolved"

        # Attempting incident cycle when correlation is unresolved must fail
        res = asyncio.run(service.run_incident_cycle("order-service_51"))
        assert res is False


def test_terminal_event_isolation_active_corr_a_terminal_corr_b(tmp_path: Path) -> None:
    """Test 6a: active corr A + terminal corr B: event is ignored and A remains WAITING_FOR_RESULT."""
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    registry.register_run("corr_A", "order-service_51")
    registry.register_run("corr_B", "order-service_51")

    with patch("scripts.laptop1_engine_service.ENGINE_DIR", tmp_path), patch(
        "scripts.laptop1_engine_service.ENGINE_STATE_FILE", tmp_path / "laptop1_state.json"
    ), patch("scripts.laptop1_engine_service.ENGINE_STATUS_FILE", tmp_path / "laptop1_status.json"):
        service = Laptop1EngineService(auto_chaos=False)
        service.run_registry = registry
        service.state = "WAITING_FOR_RESULT"
        service.active_correlation_id = "corr_A"
        service.active_incident_id = "order-service_51"

        event_b = {
            "event_id": "evt_B",
            "correlation_id": "corr_B",
            "incident_id": "order-service_51",
            "payload": {},
        }
        handled = service.handle_terminal_event("autosre.pipeline.completed.v1", event_b)
        assert handled is False
        assert service.state == "WAITING_FOR_RESULT"
        assert service.active_correlation_id == "corr_A"
        assert service.active_incident_id == "order-service_51"
        assert registry.get_run("corr_A")["terminal_status"] == "RUNNING"
        assert registry.get_run("corr_B")["terminal_status"] == "RUNNING"


def test_terminal_event_isolation_active_corr_a_completed_terminal_corr_a(tmp_path: Path) -> None:
    """Test 6b: active corr A + completed terminal corr A: A transitions correctly."""
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    registry.register_run("corr_A", "order-service_51")

    with patch("scripts.laptop1_engine_service.ENGINE_DIR", tmp_path), patch(
        "scripts.laptop1_engine_service.ENGINE_STATE_FILE", tmp_path / "laptop1_state.json"
    ), patch("scripts.laptop1_engine_service.ENGINE_STATUS_FILE", tmp_path / "laptop1_status.json"):
        service = Laptop1EngineService(auto_chaos=False)
        service.run_registry = registry
        service.state = "WAITING_FOR_RESULT"
        service.active_correlation_id = "corr_A"
        service.active_incident_id = "order-service_51"

        event_a = {
            "event_id": "evt_term_A",
            "correlation_id": "corr_A",
            "incident_id": "order-service_51",
            "payload": {},
        }
        handled = service.handle_terminal_event("autosre.pipeline.completed.v1", event_a)
        assert handled is True
        assert service.state == "COOLDOWN"
        assert service.active_correlation_id is None
        assert service.last_completed_correlation_id == "corr_A"
        assert registry.get_run("corr_A")["terminal_status"] == "COMPLETED"
        assert registry.get_run("corr_A")["terminal_event_id"] == "evt_term_A"


def test_terminal_event_isolation_active_corr_a_failed_terminal_corr_a(tmp_path: Path) -> None:
    """Test 6c: active corr A + failed terminal corr A: A transitions FAILED correctly."""
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    registry.register_run("corr_A", "order-service_51")

    with patch("scripts.laptop1_engine_service.ENGINE_DIR", tmp_path), patch(
        "scripts.laptop1_engine_service.ENGINE_STATE_FILE", tmp_path / "laptop1_state.json"
    ), patch("scripts.laptop1_engine_service.ENGINE_STATUS_FILE", tmp_path / "laptop1_status.json"):
        service = Laptop1EngineService(auto_chaos=False)
        service.run_registry = registry
        service.state = "WAITING_FOR_RESULT"
        service.active_correlation_id = "corr_A"
        service.active_incident_id = "order-service_51"

        event_a = {
            "event_id": "evt_fail_A",
            "correlation_id": "corr_A",
            "incident_id": "order-service_51",
            "payload": {"error": "Phase3 execution timeout"},
        }
        handled = service.handle_terminal_event("autosre.pipeline.failed.v1", event_a)
        assert handled is True
        assert service.state == "COOLDOWN"
        assert service.last_error == "Phase3 execution timeout"
        assert service.active_correlation_id is None
        assert registry.get_run("corr_A")["terminal_status"] == "FAILED"
        assert registry.get_run("corr_A")["terminal_event_id"] == "evt_fail_A"


def test_terminal_event_isolation_synthetic_stale_corr_test(tmp_path: Path) -> None:
    """Test 6d: corr_test / synthetic stale terminal event cannot complete an authoritative runtime correlation."""
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    registry.register_run("corr_5aac55072c4f473eafbcc98de588bd21", "order-service_51")

    with patch("scripts.laptop1_engine_service.ENGINE_DIR", tmp_path), patch(
        "scripts.laptop1_engine_service.ENGINE_STATE_FILE", tmp_path / "laptop1_state.json"
    ), patch("scripts.laptop1_engine_service.ENGINE_STATUS_FILE", tmp_path / "laptop1_status.json"):
        service = Laptop1EngineService(auto_chaos=False)
        service.run_registry = registry
        service.state = "WAITING_FOR_RESULT"
        service.active_correlation_id = "corr_5aac55072c4f473eafbcc98de588bd21"
        service.active_incident_id = "order-service_51"

        stale_event = {
            "event_id": "evt_c6df221b70524ef1895f023dca1c0381",
            "correlation_id": "corr_test1234567890abcdef1234567890a",
            "incident_id": "order-service_51",
            "payload": {},
        }
        handled = service.handle_terminal_event("autosre.pipeline.completed.v1", stale_event)
        assert handled is False
        assert service.state == "WAITING_FOR_RESULT"
        assert service.active_correlation_id == "corr_5aac55072c4f473eafbcc98de588bd21"
        assert registry.get_run("corr_5aac55072c4f473eafbcc98de588bd21")["terminal_status"] == "RUNNING"


def test_terminal_event_isolation_duplicate_old_terminal_event(tmp_path: Path) -> None:
    """Test 6e: duplicate old terminal event arriving during a later correlation cannot affect that later correlation."""
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    registry.register_run("corr_1_old", "order-service_51")
    registry.register_run("corr_2_later", "order-service_51")
    registry.update_terminal_status("corr_1_old", "COMPLETED", "evt_1")

    with patch("scripts.laptop1_engine_service.ENGINE_DIR", tmp_path), patch(
        "scripts.laptop1_engine_service.ENGINE_STATE_FILE", tmp_path / "laptop1_state.json"
    ), patch("scripts.laptop1_engine_service.ENGINE_STATUS_FILE", tmp_path / "laptop1_status.json"):
        service = Laptop1EngineService(auto_chaos=False)
        service.run_registry = registry
        service.state = "WAITING_FOR_RESULT"
        service.active_correlation_id = "corr_2_later"
        service.active_incident_id = "order-service_51"

        duplicate_old_event = {
            "event_id": "evt_1",
            "correlation_id": "corr_1_old",
            "incident_id": "order-service_51",
            "payload": {},
        }
        handled = service.handle_terminal_event("autosre.pipeline.completed.v1", duplicate_old_event)
        assert handled is False
        assert service.state == "WAITING_FOR_RESULT"
        assert service.active_correlation_id == "corr_2_later"
        assert registry.get_run("corr_2_later")["terminal_status"] == "RUNNING"


def test_terminal_event_isolation_missing_or_empty_correlation(tmp_path: Path) -> None:
    """Test 6f: missing/empty terminal correlation is ignored."""
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    registry.register_run("corr_active", "order-service_51")

    with patch("scripts.laptop1_engine_service.ENGINE_DIR", tmp_path), patch(
        "scripts.laptop1_engine_service.ENGINE_STATE_FILE", tmp_path / "laptop1_state.json"
    ), patch("scripts.laptop1_engine_service.ENGINE_STATUS_FILE", tmp_path / "laptop1_status.json"):
        service = Laptop1EngineService(auto_chaos=False)
        service.run_registry = registry
        service.state = "WAITING_FOR_RESULT"
        service.active_correlation_id = "corr_active"
        service.active_incident_id = "order-service_51"

        missing_corr_event = {
            "event_id": "evt_no_corr",
            "correlation_id": None,
            "incident_id": "order-service_51",
            "payload": {},
        }
        handled = service.handle_terminal_event("autosre.pipeline.completed.v1", missing_corr_event)
        assert handled is False
        assert service.state == "WAITING_FOR_RESULT"
        assert service.active_correlation_id == "corr_active"


def test_terminal_event_isolation_run_registry_updated_only_for_matching_active(tmp_path: Path) -> None:
    """Test 6g: run registry is updated only for matching active correlation."""
    reg_file = tmp_path / "engine" / "run_registry.json"
    registry = RunRegistry(reg_file)
    registry.register_run("corr_active", "order-service_51")
    registry.register_run("corr_unrelated", "order-service_51")

    with patch("scripts.laptop1_engine_service.ENGINE_DIR", tmp_path), patch(
        "scripts.laptop1_engine_service.ENGINE_STATE_FILE", tmp_path / "laptop1_state.json"
    ), patch("scripts.laptop1_engine_service.ENGINE_STATUS_FILE", tmp_path / "laptop1_status.json"):
        service = Laptop1EngineService(auto_chaos=False)
        service.run_registry = registry
        service.state = "WAITING_FOR_RESULT"
        service.active_correlation_id = "corr_active"
        service.active_incident_id = "order-service_51"

        unrelated_event = {
            "event_id": "evt_unrelated",
            "correlation_id": "corr_unrelated",
            "incident_id": "order-service_51",
            "payload": {},
        }
        service.handle_terminal_event("autosre.pipeline.completed.v1", unrelated_event)

        # Unrelated run registry status MUST remain RUNNING
        assert registry.get_run("corr_unrelated")["terminal_status"] == "RUNNING"
        assert registry.get_run("corr_active")["terminal_status"] == "RUNNING"

        matching_event = {
            "event_id": "evt_matching",
            "correlation_id": "corr_active",
            "incident_id": "order-service_51",
            "payload": {},
        }
        service.handle_terminal_event("autosre.pipeline.completed.v1", matching_event)

        # Active run registry status MUST be updated to COMPLETED
        assert registry.get_run("corr_active")["terminal_status"] == "COMPLETED"
        assert registry.get_run("corr_unrelated")["terminal_status"] == "RUNNING"
