"""Unit tests for WP3 Part B: LiveEventStore validation & stale correlation filtering."""
from __future__ import annotations

import asyncio

from server.live_event_store import LiveEventStore
from shared.subjects import AUTOSRE_PHASE3_DEBATE_TURN, AUTOSRE_PHASE4_STAGE


def _make_turn_event(corr_id: str, seq: int = 1, ev_id: str = "evt_1") -> dict:
    return {
        "schema_version": "1.0.0",
        "event_id": ev_id,
        "event_type": AUTOSRE_PHASE3_DEBATE_TURN,
        "root_event_id": "evt_root_1",
        "parent_event_id": "evt_parent_0",
        "correlation_id": corr_id,
        "incident_id": "order-service_51",
        "phase": "phase3",
        "component": "debate_manager",
        "status": "RUNNING",
        "timestamp": "2026-12-20T09:00:00Z",
        "payload": {
            "seq": seq,
            "stream_type": "agent_turn",
            "agent": "optimist",
            "iteration": 1,
            "confidence": 0.9,
        },
    }


def _make_stage_event(corr_id: str, seq: int = 2, ev_id: str = "evt_2") -> dict:
    return {
        "schema_version": "1.0.0",
        "event_id": ev_id,
        "event_type": AUTOSRE_PHASE4_STAGE,
        "root_event_id": "evt_root_1",
        "parent_event_id": "evt_1",
        "correlation_id": corr_id,
        "incident_id": "order-service_51",
        "phase": "phase4",
        "component": "shadow_sandbox",
        "status": "ATTESTED",
        "timestamp": "2026-12-20T09:00:05Z",
        "payload": {
            "seq": seq,
            "stream_type": "phase4_stage",
            "stage": "attestation",
            "status": "ATTESTED",
            "reason_code": "ATTESTED",
            "duration_ms": 12.5,
            "attempted": True,
        },
    }


def test_live_event_store_accepts_valid_and_rejects_stale_or_invalid():
    store = LiveEventStore()
    store.set_active_correlation("corr_active")

    async def _run():
        # 1. Valid debate turn for active correlation -> stored
        rec1 = await store.add_event(AUTOSRE_PHASE3_DEBATE_TURN, _make_turn_event("corr_active", seq=1))
        assert rec1["correlation_id"] == "corr_active"

        # 2. Valid phase4 stage for active correlation -> stored
        rec2 = await store.add_event(AUTOSRE_PHASE4_STAGE, _make_stage_event("corr_active", seq=2))
        assert rec2["payload"]["stage"] == "attestation"

        # 3. Stale correlation -> ignored
        stale = await store.add_event(AUTOSRE_PHASE3_DEBATE_TURN, _make_turn_event("corr_old", seq=1, ev_id="evt_stale"))
        assert stale == {}

        # 4. Invalid schema (missing seq) -> ignored
        bad = _make_turn_event("corr_active", seq=3, ev_id="evt_bad")
        del bad["payload"]["seq"]
        bad_res = await store.add_event(AUTOSRE_PHASE3_DEBATE_TURN, bad)
        assert bad_res == {}

    asyncio.run(_run())

    stored = store.get_stream_events("corr_active")
    assert len(stored) == 2
    assert [e["payload"]["seq"] for e in stored] == [1, 2]
    assert store.get_stream_events("corr_old") == []
