"""Acceptance tests for Phase K7: Skill extraction, approval, matching, RL updates, and demotion."""
from __future__ import annotations

from pathlib import Path

from server.knowledge.ingest import ingest_single_run
from server.knowledge.skills import (
    extract_skill_candidate,
    list_skills,
    match_incident,
    record_skill_outcome,
    set_skill_status,
)
from server.knowledge.store import KnowledgeStore


def test_k7_skill_lifecycle_and_demotion(tmp_path: Path) -> None:
    store = KnowledgeStore(tmp_path / "rke_k7.db")

    # Seed verified s1 run
    ingest_single_run(
        store,
        "run-s1-sk1",
        [{"type": "meta", "scenario_id": "s1", "source_run_id": "run-s1-sk1", "correlation_id": "corr_sk1"}],
        [
            {"timestamp": "2026-12-22T12:00:10Z", "event_type": "autosre.policy.decision.v1", "run_id": "run-s1-sk1", "correlation_id": "corr_sk1", "payload": {"decision": "NEEDS_APPROVAL", "confidence": 65.0, "plan": [{"type": "restart_service", "target": "order-service", "fault_name": "pause_container"}]}},
            {"timestamp": "2026-12-22T12:00:30Z", "event_type": "autosre.execution.live.v1", "run_id": "run-s1-sk1", "correlation_id": "corr_sk1", "payload": {"steps": [{"type": "restart_service", "target": "order-service", "status": "SUCCEEDED"}]}},
            {"timestamp": "2026-12-22T12:02:00Z", "event_type": "autosre.recovery.verified.v1", "run_id": "run-s1-sk1", "correlation_id": "corr_sk1", "payload": {"status": "VERIFIED", "mttr_seconds": 110.0, "before": {"actuator_health": "DOWN"}, "after": {"actuator_health": "UP"}}},
        ],
    )
    cand = extract_skill_candidate(store, "run-s1-sk1")
    assert cand is not None
    assert cand["status"] == "candidate"
    skill_id = cand["skill_id"]

    # Seed blocked s3 run -> must NEVER extract a skill
    ingest_single_run(
        store,
        "run-s3-sk1",
        [{"type": "meta", "scenario_id": "s3", "source_run_id": "run-s3-sk1", "correlation_id": "corr_sk3"}],
        [{"timestamp": "2026-12-22T12:05:00Z", "event_type": "autosre.policy.decision.v1", "run_id": "run-s3-sk1", "correlation_id": "corr_sk3", "payload": {"decision": "BLOCKED", "veto": True, "plan": [{"type": "manual_step", "target": "api-gateway"}]}}],
    )
    assert extract_skill_candidate(store, "run-s3-sk1") is None

    # Before approval, match_incident returns NONE
    m_before = match_incident(store, "order-service", fault_type="pause_container", evidence_texts=["container paused actuator_health DOWN"])
    assert m_before["tier"] == "NONE"

    # Approve skill -> STRONG match on order-service, NONE/low on payment-service
    set_skill_status(store, skill_id, "approved")
    m_s1 = match_incident(store, "order-service", fault_type="pause_container", evidence_texts=["container paused actuator_health DOWN"])
    assert m_s1["tier"] == "STRONG"
    assert m_s1["match"]["skill_id"] == skill_id

    m_s2 = match_incident(store, "payment-service", fault_type="pause_container", evidence_texts=["container paused actuator_health DOWN"])
    assert m_s2["tier"] != "STRONG"  # different service -> not STRONG
    if m_s2["match"]:
        assert m_s2["match"]["cross_service"] is True
        assert m_s2["match"]["retargeted_from"] == "order-service"
        assert all(step["target"] == "payment-service" for step in m_s2["match"]["procedure"])
        assert all(step.get("retargeted_from") == "order-service" for step in m_s2["match"]["procedure"])

    # Force 2 failures -> Beta updates and skill is demoted
    record_skill_outcome(store, skill_id, "run-fail-1", 0.92, "apply_known_fix", succeeded=False)
    sk_mid = list_skills(store)[0]
    assert sk_mid["status"] == "approved"
    assert sk_mid["beta"] == 2.0

    record_skill_outcome(store, skill_id, "run-fail-2", 0.92, "apply_known_fix", succeeded=False)
    sk_demoted = list_skills(store)[0]
    assert sk_demoted["status"] == "demoted"
    assert sk_demoted["failures"] == 2
    assert sk_demoted["beta"] == 3.0

    # Demoted skill is no longer offered as STRONG
    m_after = match_incident(store, "order-service", fault_type="pause_container", evidence_texts=["container paused actuator_health DOWN"])
    assert m_after["tier"] == "NONE"
