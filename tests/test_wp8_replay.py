"""WP8 unit and HTTP API tests for recording saver and offline golden replay."""
from __future__ import annotations

import asyncio
import json
from pathlib import Path
from unittest.mock import MagicMock

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from server import app as server_app
from server.engine_controller import EngineController
from server.live_event_store import LiveEventStore
from server.remediation.audit import RemediationAuditStore
from server.replay_manager import (
    list_recordings,
    load_recording_frames,
    resolve_recording_path,
    save_run_recording,
)


def test_golden_recordings_exist_for_s1_s2_s3():
    recs = list_recordings()
    golden_ids = {r["id"] for r in recs["golden"]}
    assert {"s1", "s2", "s3"}.issubset(golden_ids)
    for sid in ("s1", "s2", "s3"):
        frames = load_recording_frames(resolve_recording_path(sid))
        assert len(frames) > 0
        assert frames[0]["type"] == "meta"


def test_save_run_recording_writes_relative_offsets(tmp_path: Path):
    events = [
        {"timestamp": "2026-12-22T10:00:00+00:00", "subject": "autosre.phase1.started.v1", "correlation_id": "c1"},
        {"timestamp": "2026-12-22T10:00:02.500000+00:00", "subject": "autosre.phase3.debate.turn.v1", "correlation_id": "c1"},
        {"timestamp": "2026-12-22T10:00:05+00:00", "subject": "autosre.phase3.debate.turn.v1", "correlation_id": "other"},
    ]
    out = save_run_recording(
        events=events,
        scenario_id="s1",
        run_id="run-1",
        correlation_id="c1",
        result={"final_outcome": "OK"},
        recordings_dir=tmp_path,
    )
    frames = load_recording_frames(out)
    ev_frames = [f for f in frames if f["type"] == "event"]
    assert len(ev_frames) == 2
    assert ev_frames[0]["offset_ms"] == 0
    assert ev_frames[1]["offset_ms"] == 2500
    assert any(f["type"] == "result" for f in frames)


def test_replay_runs_offline_without_nats_docker_or_ollama_and_marks_audit_replayed(tmp_path: Path):
    async def _run():
        store = LiveEventStore()
        ctrl = EngineController(event_store=store)
        ctrl.audit_store = RemediationAuditStore(audit_dir=tmp_path / "audit")
        ctrl.live_executor = MagicMock()
        ctrl.live_executor.has_executed.return_value = False
        # NATS, Docker, Ollama not initialized (_nats_client is None)
        res = await ctrl.start_replay(scenario_id="s1", speed=50.0)
        assert res["replayed"] is True
        run_id = res["run_id"]
        assert ctrl._pipeline_task is not None
        await ctrl._pipeline_task

        assert ctrl.state == "COMPLETED"
        assert store.replayed is True
        assert len(store.get_stream_events(ctrl.current_correlation_id)) > 0

        entries = ctrl.audit_store.get_by_correlation(ctrl.current_correlation_id)
        assert len(entries) >= 1
        assert all(e.get("replayed") is True for e in entries)

        la = ctrl.get_latest_action(run_id)
        assert la is not None
        aid = la["decision"]["action_id"]
        app_res = await ctrl.approve_action(aid, operator="replay-tester")
        assert app_res["status"] == "APPROVED_AND_EXECUTED"
        assert app_res["action"]["recovery"]["replayed"] is True
        ctrl.live_executor.execute_plan.assert_not_called()

    asyncio.run(_run())


def test_http_replay_endpoints():
    async def _run():
        test_app = web.Application()
        test_app.add_routes(server_app.routes)
        async with TestClient(TestServer(test_app)) as client:
            r_list = await client.get("/api/replay/recordings")
            assert r_list.status == 200
            body = await r_list.json()
            assert any(g["id"] == "s1" for g in body["golden"])

    asyncio.run(_run())
