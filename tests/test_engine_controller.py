"""Unit & Integration Tests for AutoSRE Laptop 1 Central Engine Controller."""
from __future__ import annotations

import asyncio
import json
from pathlib import Path
from unittest.mock import AsyncMock, patch

from server.engine_controller import EngineController, EngineState
from server.live_event_store import LiveEventStore


def run_async(coro):
    return asyncio.run(coro)


def test_initial_state():
    async def _test():
        store = LiveEventStore()
        controller = EngineController(event_store=store)
        status = await controller.get_engine_status()
        assert status["state"] == EngineState.STOPPED
        assert status["run_id"] is None
        assert status["laptop2_healthy"] is False
    run_async(_test())


def test_double_start_rejection():
    async def _test():
        store = LiveEventStore()
        controller = EngineController(event_store=store)
        controller.state = EngineState.RUNNING
        try:
            await controller.start_engine()
            assert False, "Should have raised ValueError"
        except ValueError as e:
            assert "Cannot start engine" in str(e)
    run_async(_test())


def test_start_engine_heartbeat_failure():
    async def _test():
        store = LiveEventStore()
        controller = EngineController(event_store=store)
        store.latest_laptop2_heartbeat = None
        store.laptop2_heartbeat_time = None

        with patch("transport.nats_client.NatsTransportClient.connect", new_callable=AsyncMock):
            try:
                await controller.start_engine()
                assert False, "Should have raised RuntimeError"
            except RuntimeError as e:
                assert "Laptop 2 heartbeat is stale or missing" in str(e)

        assert controller.state == EngineState.FAILED
    run_async(_test())


def test_start_engine_success_flow():
    async def _test():
        store = LiveEventStore()
        controller = EngineController(event_store=store)
        store.record_laptop2_heartbeat({"receiver_status": "READY", "worker_status": "READY", "state": "LISTENING"})

        with patch("transport.nats_client.NatsTransportClient.connect", new_callable=AsyncMock), \
             patch("server.engine_controller.EngineController._verify_infrastructure"), \
             patch("server.engine_controller.EngineController._execute_run_pipeline", new_callable=AsyncMock):

            res = await controller.start_engine(incident_id="order-service_51")
            assert res["status"] == EngineState.STARTING
            assert res["run_id"].startswith("run_")
            assert controller.state == EngineState.RUNNING
    run_async(_test())


def test_stop_behavior():
    async def _test():
        store = LiveEventStore()
        controller = EngineController(event_store=store)
        controller.state = EngineState.RUNNING
        controller.current_run_id = "run_test_123"

        res = await controller.stop_engine()
        assert res["status"] == EngineState.STOPPED
        assert controller.state == EngineState.STOPPED
    run_async(_test())


def test_reset_behavior_when_running_fails():
    async def _test():
        store = LiveEventStore()
        controller = EngineController(event_store=store)
        controller.state = EngineState.RUNNING
        try:
            await controller.reset_engine()
            assert False, "Should have raised ValueError"
        except ValueError as e:
            assert "Cannot reset engine" in str(e)
    run_async(_test())


def test_reset_behavior_success():
    async def _test():
        store = LiveEventStore()
        controller = EngineController(event_store=store)
        controller.state = EngineState.COMPLETED
        controller.current_run_id = "run_test_456"

        store.record_laptop2_heartbeat({"state": "LISTENING"})

        res = await controller.reset_engine()
        assert res["status"] == EngineState.READY
        assert controller.state == EngineState.READY
        assert controller.current_run_id is None
    run_async(_test())


def test_event_store_and_result_generation(tmp_path):
    async def _test():
        store = LiveEventStore()
        run_id = "run_test_789"
        run_dir = tmp_path / run_id
        store.set_active_run(run_id, "order-service_51", run_dir)

        await store.add_event("autosre.phase1.started.v1", {"event_id": "e1", "root_event_id": "e1", "correlation_id": "c1"})
        await store.add_event("autosre.phase1.completed.v1", {"event_id": "e2", "parent_event_id": "e1", "root_event_id": "e1", "payload": {"anomaly": "High Latency"}})
        await store.add_event("autosre.phase2.completed.v1", {"event_id": "e3", "payload": {"selected_diagnosis": "DB Conn Pool Starvation"}})
        await store.add_event("autosre.phase3.completed.v1", {"event_id": "e4", "payload": {"orchestrator_decision": "REMEDIATE_POSTGRES"}})
        await store.add_event("autosre.phase4.completed.v1", {"event_id": "e5", "payload": {"execution_capability": "postgres.setting.update"}})
        await store.add_event("autosre.pipeline.completed.v1", {"event_id": "e6", "payload": {"final_outcome": "REMEDIATED_POSTGRES_MAX_CONNECTIONS"}})

        result = store.build_and_save_result(run_id)

        assert result["run_id"] == run_id
        assert result["incident_id"] == "order-service_51"
        assert result["root_event_id"] == "e1"
        assert result["correlation_id"] == "c1"
        assert result["final_outcome"] == "REMEDIATED_POSTGRES_MAX_CONNECTIONS"
        assert result["resolved"] is True
        assert (run_dir / "result.json").is_file()
    run_async(_test())


def test_run_isolation(tmp_path):
    async def _test():
        store = LiveEventStore()
        run1 = "run_001"
        run2 = "run_002"
        dir1 = tmp_path / run1
        dir2 = tmp_path / run2

        store.set_active_run(run1, "inc_1", dir1)
        await store.add_event("autosre.phase1.started.v1", {"event_id": "e1_1"})

        store.set_active_run(run2, "inc_2", dir2)
        await store.add_event("autosre.phase1.started.v1", {"event_id": "e2_1"})

        events1 = store.get_events(run1)
        events2 = store.get_events(run2)

        assert len(events1) == 1
        assert events1[0]["event_id"] == "e1_1"
        assert len(events2) == 1
        assert events2[0]["event_id"] == "e2_1"
    run_async(_test())
