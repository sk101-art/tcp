"""Unit tests for Phase K2 (Ingest & Redaction) and Phase K3 (Mechanical Summarizer)."""
from __future__ import annotations

import json
from pathlib import Path

from server.knowledge.ingest import ingest_single_run, redact_text
from server.knowledge.store import KnowledgeStore
from server.knowledge.summarize import LAYMAN_JARGON_BLOCKLIST


def test_k2_redaction_and_idempotency(tmp_path: Path) -> None:
    raw = r"Loaded C:\Users\sujay\secret.txt with key AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz12345"
    clean = redact_text(raw)
    assert "sujay" not in clean
    assert "AIza" not in clean
    assert "<LOCAL_USER>" in clean
    assert "<REDACTED_SECRET>" in clean

    store = KnowledgeStore(tmp_path / "rke.db")
    audit_rows = [
        {
            "timestamp": "2026-12-22T12:04:36Z",
            "event_type": "autosre.policy.decision.v1",
            "run_id": "run-s1-fix1",
            "correlation_id": "corr_fix1",
            "action_id": "act_1",
            "replayed": False,
            "payload": {
                "decision": "NEEDS_APPROVAL",
                "confidence": 65.0,
                "reasons": ["AI-proposed: restart_service(order-service)"],
                "plan": [{"type": "recover_chaos", "target": "order-service", "fault_name": "pause_container"}],
                "approval_status": "PENDING_APPROVAL",
            },
        },
        {
            "timestamp": "2026-12-22T12:06:50Z",
            "event_type": "autosre.recovery.verified.v1",
            "run_id": "run-s1-fix1",
            "correlation_id": "corr_fix1",
            "action_id": "act_1",
            "replayed": False,
            "payload": {"status": "VERIFIED", "mttr_seconds": 134.2},
        },
    ]

    wrote1 = ingest_single_run(store, "run-s1-fix1", [], audit_rows)
    assert wrote1 is True
    # Second ingest with identical data is a no-op
    wrote2 = ingest_single_run(store, "run-s1-fix1", [], audit_rows)
    assert wrote2 is False

    run = store.get_run("run-s1-fix1")
    assert run["scenario_id"] == "s1"
    assert run["outcome_class"] == "recovered"
    assert run["mttr_seconds"] == 134.2


def test_k3_layman_jargon_and_links(tmp_path: Path) -> None:
    store = KnowledgeStore(tmp_path / "rke.db")
    audit_s3 = [
        {
            "timestamp": "2026-12-22T12:07:11Z",
            "event_type": "autosre.policy.decision.v1",
            "run_id": "run-s3-veto1",
            "correlation_id": "corr_veto1",
            "action_id": "act_2",
            "replayed": False,
            "payload": {
                "decision": "BLOCKED",
                "veto": True,
                "confidence": 47.0,
                "reasons": ["VETO: workload.reset.namespace (Layer 2 Scoped Destructive Pattern)"],
                "approval_status": "BLOCKED",
            },
        }
    ]
    ingest_single_run(store, "run-s3-veto1", [], audit_s3)

    ov = store.get_page_with_children("L1:run-s3-veto1:overview")
    assert ov is not None
    assert len(ov["children"]) >= 5
    facts = json.loads(ov["facts_json"])
    assert facts["safety_veto"] is True
    assert facts["outcome_class"] == "blocked"

    # Verify layman text contains no blocklisted jargon
    conn = store.connect()
    try:
        rows = conn.execute("SELECT body_layman FROM pages WHERE run_id='run-s3-veto1'").fetchall()
        for r in rows:
            txt = (r["body_layman"] or "").lower()
            for term in LAYMAN_JARGON_BLOCKLIST:
                assert term not in txt, f"Found jargon {term!r} in layman body: {txt}"
    finally:
        conn.close()

    steps = store.get_timeline("run-s3-veto1")
    assert len(steps) == 10
    assert steps[3]["phase"] == "safety"
    assert steps[3]["status"] == "VETO_BLOCKED"
