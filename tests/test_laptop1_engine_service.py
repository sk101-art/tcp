"""Unit tests for Laptop 1 Engine Service state machine, concurrency control, and restart recovery."""
import asyncio
import json
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from scripts.laptop1_engine_service import Laptop1EngineService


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
