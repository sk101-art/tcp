"""Tests for B4 & B5: BusinessImpactEngine sampling, ledger persistence, recomputation, replay exclusion, and Knowledge Engine integration."""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

import pytest

from server.business.api import BusinessImpactEngine
from server.business.ledger import list_ledgers, load_ledger, recompute_ledger, save_ledger, summarize_ledgers
from server.business.profile import resolve_effective_profile
from server.knowledge.store import KnowledgeStore


class _FakeSnap:
    def __init__(self, health: str = "paused") -> None:
        self.health = health

    def get_snapshot(self):
        return {
            "as_of": datetime.now(timezone.utc).isoformat(),
            "sources": {"docker_stats": {"stale": False}},
            "containers": [
                {"name": "order-service", "health": self.health, "p95_ms": 0.0, "error_rate": 0.0, "req_per_min": 0.0},
                {"name": "api-gateway", "health": "healthy", "p95_ms": 15.0, "error_rate": 0.0, "req_per_min": 10.0},
            ],
        }


class _FakeCtrl:
    def __init__(self) -> None:
        self.state = "NEEDS_APPROVAL"
        self.recovery_status = None
        self.mttr_s = None

    def get_current_run(self):
        return {
            "run_id": "run-s1-testb5",
            "incident_id": "order-service_live",
            "state": self.state,
            "demo_mode": "live",
            "replayed": False,
            "metadata": {"started_at": datetime.now(timezone.utc).isoformat()},
            "latest_action": {
                "decision": {"decision": "NEEDS_APPROVAL", "approval_status": "PENDING_APPROVAL", "plan": [{"target": "order-service"}]},
                "recovery": {"status": self.recovery_status, "mttr_seconds": self.mttr_s, "target": "order-service"} if self.recovery_status else {},
            },
        }


def test_ledger_recompute_and_replay_exclusion(tmp_path: Path) -> None:
    ks = KnowledgeStore(db_path=tmp_path / "rke.db")
    prof1 = resolve_effective_profile({"company": {"preset": "smb_ecommerce"}})
    ledger_live = {
        "run_id": "run-s1-live1",
        "scenario": "s1",
        "target_service": "order-service",
        "mode": "live",
        "replayed": False,
        "outcome": "VERIFIED",
        "recorded_at": datetime.now(timezone.utc).isoformat(),
        "duration_minutes": 2.0,
        "currency": "USD",
        "preset": "smb_ecommerce",
        "profile_hash": prof1["profile_hash"],
        "accumulated_loss": {"value": 1200.0, "low": 600.0, "high": 2000.0},
        "counterfactual_manual_loss": {"value": 27000.0, "low": 10000.0, "high": 50000.0},
        "savings": {"value": 25800.0, "low": 8000.0, "high": 49400.0},
        "approval_wait_cost": 400.0,
        "samples": [
            {"ts_epoch": 0.0, "effective_d_by_service": {"order-service": 1.0}, "approval_waiting": True},
            {"ts_epoch": 120.0, "effective_d_by_service": {"order-service": 1.0}, "approval_waiting": False},
        ],
    }
    ledger_replay = dict(ledger_live, run_id="run-s1-rep1", mode="replay", replayed=True)
    save_ledger(ledger_live, ledger_dir=tmp_path, knowledge_store=ks)
    save_ledger(ledger_replay, ledger_dir=tmp_path, knowledge_store=ks)

    listed = list_ledgers(ledger_dir=tmp_path, include_replay=False)
    assert [r["run_id"] for r in listed] == ["run-s1-live1"]

    summary = summarize_ledgers("7d", ledger_dir=tmp_path)
    assert summary["run_count"] == 1
    assert summary["total_savings"] == pytest.approx(25800.0)

    prof2 = resolve_effective_profile({"company": {"preset": "smb_ecommerce"}, "revenue": {"average_order_value": 110.0}})
    recomp = recompute_ledger(load_ledger("run-s1-live1", ledger_dir=tmp_path), prof2, ledger_dir=tmp_path)
    assert recomp["original_summary"]["accumulated_loss"]["value"] == 1200.0
    assert recomp["recomputed_summary"]["accumulated_loss"]["value"] > 1200.0

    # Verify knowledge engine ingested L2 impact page & L3 impact_sample evidence
    conn = ks.connect()
    try:
        page = conn.execute("SELECT title, body_layman FROM pages WHERE run_id='run-s1-live1' AND concept='impact'").fetchone()
        evs = conn.execute("SELECT kind, text FROM evidence WHERE run_id='run-s1-live1' AND kind='impact_sample'").fetchall()
        assert page is not None
        assert "Actual loss" in page[1]
        assert len(evs) == 2
    finally:
        conn.close()


def test_engine_live_tick_and_recovery_to_zero() -> None:
    snap = _FakeSnap("paused")
    ctrl = _FakeCtrl()
    eng = BusinessImpactEngine(snapshot_service=snap, controller=ctrl)
    s1 = eng.tick_once(now=100.0)
    assert s1["burn_rate"]["value"] > 0.0
    assert len(eng._active_samples) == 1

    snap.health = "healthy"
    ctrl.state = "COMPLETED"
    ctrl.recovery_status = "VERIFIED"
    ctrl.mttr_s = 60.0
    # Avoid writing to repo runtime/business/ledger during unit test
    eng._finalized_runs.add("run-s1-testb5")
    s2 = eng.tick_once(now=160.0)
    assert s2["burn_rate"]["value"] == 0.0
