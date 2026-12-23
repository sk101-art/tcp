"""Unit tests for Part B: LiveSnapshotService, staleness, history buffer, and Copilot snapshot wiring."""
from __future__ import annotations

import asyncio
import time
from typing import Any, Dict

import pytest
from aiohttp.test_utils import TestClient, TestServer

from server.copilot.context import build_context_pack
from server.live_snapshot import LiveSnapshotService, _parse_mem_usage, _parse_pct


def test_parse_helpers() -> None:
    assert _parse_pct("12.34%") == 12.34
    assert _parse_pct("bad") is None
    assert _parse_mem_usage("128MiB / 512MiB") == {"used_mb": 128.0, "limit_mb": 512.0}
    assert _parse_mem_usage("1GiB / 2GiB") == {"used_mb": 1024.0, "limit_mb": 2048.0}


def test_snapshot_staleness_and_history_buffer(monkeypatch: pytest.MonkeyPatch) -> None:
    svc = LiveSnapshotService()

    def fake_stats(*args: Any, **kwargs: Any) -> list[Dict[str, Any]]:
        return [
            {
                "Name": "order-service",
                "CPUPerc": "14.50%",
                "MemPerc": "42.10%",
                "MemUsage": "210MiB / 500MiB",
                "NetIO": "1.2MB / 800kB",
            }
        ]

    def fake_compose(*args: Any, **kwargs: Any) -> list[Dict[str, Any]]:
        return [
            {"Service": "order-service", "State": "paused", "Health": "", "Status": "Up 2m (Paused)", "Restarts": 1}
        ]

    monkeypatch.setattr("server.live_snapshot._run_cmd_json_lines", lambda args, timeout_s=4.0: fake_stats() if "stats" in args else fake_compose())

    asyncio.run(svc.collect_compose_ps_once())
    asyncio.run(svc.collect_docker_stats_once())

    snap = svc.get_snapshot()
    assert snap["sources"]["docker_stats"]["stale"] is False
    assert snap["sources"]["compose_ps"]["stale"] is False
    assert len(snap["containers"]) == 1
    c = snap["containers"][0]
    assert c["name"] == "order-service"
    assert c["health"] == "paused"
    assert c["cpu_pct"] == 14.5
    assert c["mem_pct"] == 42.1
    assert c["restarts"] == 1
    assert len(c["history"]) == 1

    # Simulate source aging > 15s -> marked stale while preserving last value
    svc._sources["docker_stats"]["last_ok_epoch"] = time.time() - 20.0
    snap_stale = svc.get_snapshot()
    assert snap_stale["sources"]["docker_stats"]["stale"] is True
    assert snap_stale["sources"]["docker_stats"]["age_seconds"] >= 20.0
    assert snap_stale["containers"][0]["cpu_pct"] == 14.5


def test_copilot_context_uses_live_snapshot() -> None:
    svc = LiveSnapshotService()
    svc._containers["order-service"] = {
        "name": "order-service",
        "health": "paused",
        "cpu_pct": 0.0,
        "mem_pct": 44.0,
        "restarts": 0,
    }
    svc._ollama = {
        "reachable": True,
        "models": [{"name": "qwen2.5:3b", "processor": "100% GPU"}],
    }
    snap = svc.get_snapshot()
    pack = build_context_pack(snapshot=snap)
    assert "order-service | paused | 0.0% | 44.0%" in pack["context_text"]
    assert "qwen2.5:3b(100% GPU)" in pack["context_text"]


def test_live_snapshot_http_endpoint(monkeypatch: pytest.MonkeyPatch) -> None:
    import server.app as srv_app

    monkeypatch.setenv("AUTOSRE_DISABLE_SNAPSHOT_LOOP", "1")
    srv_app.snapshot_service._containers["api-gateway"] = {
        "name": "api-gateway",
        "health": "healthy",
        "cpu_pct": 3.2,
        "mem_pct": 51.0,
    }

    async def check_http() -> None:
        app = await srv_app.init_app()
        async with TestClient(TestServer(app)) as client:
            resp = await client.get("/api/live/snapshot")
            assert resp.status == 200
            data = await resp.json()
            assert any(c["name"] == "api-gateway" for c in data["containers"])

    asyncio.run(check_http())
