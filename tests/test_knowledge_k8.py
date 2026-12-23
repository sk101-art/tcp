"""Phase K8 Hardening tests: redaction, DB concurrency, restart persistence, replay exclusion."""
from __future__ import annotations

import asyncio
import re
import sqlite3
import threading
from pathlib import Path

from server.knowledge.ingest import PROJECT_ROOT, ingest_single_run, redact_text
from server.knowledge.search import search
from server.knowledge.skills import extract_skill_candidate, list_skills, record_skill_outcome, set_skill_status
from server.knowledge.store import KnowledgeStore

_SECRET_PATTERNS = (
    re.compile(r"[A-Za-z]:\\Users\\[^\\\s\"']+", re.IGNORECASE),
    re.compile(r"/home/[^/\s\"']+"),
    re.compile(r"AIza[0-9A-Za-z_-]{20,}"),
    re.compile(r"xai-[0-9A-Za-z]{20,}"),
)


def test_k8_redaction_and_real_db_clean(tmp_path: Path) -> None:
    sample = r"Path C:\Users\alice\secret.txt and /home/bob/key AIzaSyTestKey12345678901234567890"
    red = redact_text(sample)
    assert "alice" not in red
    assert "bob" not in red
    assert "AIzaSy" not in red

    store = KnowledgeStore(tmp_path / "rke_red.db")
    ingest_single_run(
        store,
        "run-s1-red",
        [
            {"type": "meta", "scenario_id": "s1", "source_run_id": "run-s1-red", "correlation_id": "corr_red"},
            {
                "type": "event",
                "subject": "autosre.phase3.debate.turn.v1",
                "data": {"timestamp": "2026-12-22T10:00:00Z", "payload": {"stream_type": "orchestrator", "consensus_rc": sample}},
            },
        ],
        [],
    )
    conn = store.connect()
    try:
        rows = conn.execute("SELECT text FROM evidence").fetchall()
        for r in rows:
            for pat in _SECRET_PATTERNS:
                assert not pat.search(r["text"]), f"Leaked secret in tmp DB: {r['text']}"
    finally:
        conn.close()

    # Also scan real runtime/knowledge/rke.db if present
    real_db = PROJECT_ROOT / "runtime" / "knowledge" / "rke.db"
    if real_db.is_file():
        rconn = sqlite3.connect(real_db)
        try:
            for tbl, col in (("evidence", "text"), ("pages", "body_dev"), ("pages", "body_layman")):
                for (val,) in rconn.execute(f"SELECT {col} FROM {tbl}").fetchall():
                    if not val:
                        continue
                    for pat in _SECRET_PATTERNS:
                        assert not pat.search(val), f"Leaked path/key in real {tbl}.{col}: {val[:120]}"
        finally:
            rconn.close()


def test_k8_concurrent_ingest_and_search(tmp_path: Path) -> None:
    db_path = tmp_path / "rke_conc.db"
    store = KnowledgeStore(db_path)
    errors: list[str] = []

    def writer() -> None:
        try:
            for i in range(6):
                ingest_single_run(
                    store,
                    f"run-s1-conc-{i}",
                    [{"type": "meta", "scenario_id": "s1", "source_run_id": f"run-s1-conc-{i}", "correlation_id": f"c_{i}"}],
                    [
                        {
                            "timestamp": f"2026-12-22T10:0{i}:00Z",
                            "event_type": "autosre.recovery.verified.v1",
                            "run_id": f"run-s1-conc-{i}",
                            "correlation_id": f"c_{i}",
                            "payload": {"status": "VERIFIED", "mttr_seconds": 100.0 + i},
                        }
                    ],
                )
        except Exception as exc:
            errors.append(f"writer: {exc}")

    def reader() -> None:
        try:
            for _ in range(10):
                store.list_runs(limit=20)
                search(store, "order-service", depth=1, k=5)
        except Exception as exc:
            errors.append(f"reader: {exc}")

    t_w = threading.Thread(target=writer)
    t_r1 = threading.Thread(target=reader)
    t_r2 = threading.Thread(target=reader)
    t_w.start()
    t_r1.start()
    t_r2.start()
    t_w.join(timeout=15)
    t_r1.join(timeout=15)
    t_r2.join(timeout=15)
    assert not errors, f"Concurrency errors: {errors}"


def test_k8_restart_persistence_and_replay_exclusion(tmp_path: Path) -> None:
    db_path = tmp_path / "rke_persist.db"
    store1 = KnowledgeStore(db_path)
    ingest_single_run(
        store1,
        "run-s1-live1",
        [{"type": "meta", "scenario_id": "s1", "source_run_id": "run-s1-live1", "correlation_id": "c_live1"}],
        [
            {"timestamp": "2026-12-22T10:00:00Z", "event_type": "autosre.policy.decision.v1", "run_id": "run-s1-live1", "correlation_id": "c_live1", "payload": {"decision": "NEEDS_APPROVAL", "confidence": 65.0, "plan": [{"type": "restart_service", "target": "order-service"}]}},
            {"timestamp": "2026-12-22T10:02:00Z", "event_type": "autosre.recovery.verified.v1", "run_id": "run-s1-live1", "correlation_id": "c_live1", "payload": {"status": "VERIFIED", "mttr_seconds": 120.0}},
        ],
    )
    cand = extract_skill_candidate(store1, "run-s1-live1")
    assert cand is not None
    set_skill_status(store1, cand["skill_id"], "approved")
    record_skill_outcome(store1, cand["skill_id"], "run-s1-live2", 0.95, "apply_known_fix", True, mttr_seconds=45.0)

    # Replay run must be excluded from skill learning and live-only run list
    ingest_single_run(
        store1,
        "golden-s1",
        [{"type": "meta", "scenario_id": "s1", "source_run_id": "golden-s1", "correlation_id": "c_rep"}],
        [{"timestamp": "2026-12-22T11:00:00Z", "event_type": "autosre.recovery.verified.v1", "run_id": "golden-s1", "correlation_id": "c_rep", "replayed": True, "payload": {"status": "VERIFIED", "mttr_seconds": 10.0}}],
    )
    assert extract_skill_candidate(store1, "golden-s1") is None
    assert all(r["run_id"] != "golden-s1" for r in store1.list_runs(include_replay=False))

    # Simulate restart by opening a fresh KnowledgeStore on the same DB
    store2 = KnowledgeStore(db_path)
    skills = list_skills(store2, status="approved")
    assert len(skills) == 1
    assert skills[0]["skill_id"] == cand["skill_id"]
    assert skills[0]["uses"] == 1
    assert skills[0]["alpha"] == 2.0
    assert skills[0]["beta"] == 1.0
