import json
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

from server.knowledge.reconcile import reconcile_knowledge_db


def test_reconcile_stale_runs_and_duplicate_skills(tmp_path: Path):
    db = tmp_path / "rke.db"
    conn = sqlite3.connect(str(db))
    conn.execute(
        "CREATE TABLE runs (run_id TEXT PRIMARY KEY, final_state TEXT, outcome_class TEXT, started_at TEXT, ended_at TEXT, mttr_seconds REAL)"
    )
    conn.execute(
        "CREATE TABLE skills (skill_id TEXT PRIMARY KEY, status TEXT, title TEXT, problem_text TEXT, signature_json TEXT, uses INTEGER, successes INTEGER, failures INTEGER, notes TEXT, created_at TEXT)"
    )
    old_ts = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
    conn.execute("INSERT INTO runs VALUES ('run-old', 'IN_PROGRESS', '', ?, NULL, NULL)", (old_ts,))
    conn.execute(
        "INSERT INTO skills VALUES ('sk-1', 'APPROVED', 'Restart order-service', 'order-service unresponsive', '{\"target_service\":\"order-service\"}', 2, 2, 0, '', '2026-01-01')"
    )
    conn.execute(
        "INSERT INTO skills VALUES ('sk-2', 'CANDIDATE', 'Restart order-service', 'order-service unresponsive', '{\"target_service\":\"order-service\"}', 1, 1, 0, '', '2026-01-02')"
    )
    conn.commit()
    conn.close()

    res = reconcile_knowledge_db(db_path=db, ledgers_dir=tmp_path / "ledgers")
    assert res["runs_reconciled"] == 1
    assert res["skills_merged"] == 1

    conn = sqlite3.connect(str(db))
    state = conn.execute("SELECT final_state FROM runs WHERE run_id='run-old'").fetchone()[0]
    assert state == "ABANDONED"
    sk_count = conn.execute("SELECT COUNT(*) FROM skills").fetchone()[0]
    assert sk_count == 1
    uses = conn.execute("SELECT uses FROM skills WHERE skill_id='sk-1'").fetchone()[0]
    assert uses == 3
    conn.close()
