"""Knowledge Engine data reconciliation (stale runs & duplicate skills)."""
from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

TERMINAL_STATES = {"RECOVERED", "FAILED", "BLOCKED", "ABANDONED"}


def _parse_iso(ts: str | None) -> datetime | None:
    if not ts:
        return None
    try:
        s = ts.strip()
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


def _sig_tokens(row: tuple) -> set[str]:
    title, prob, sig_json = row
    tokens = set((title or "").lower().split()) | set((prob or "").lower().split())
    try:
        sig = json.loads(sig_json or "{}")
        for k in ("target_service", "fault_type", "scenario_id"):
            if sig.get(k):
                tokens.add(str(sig[k]).lower())
    except Exception:
        pass
    return {t for t in tokens if len(t) > 2}


def reconcile_knowledge_db(
    db_path: Path | str = Path("runtime/knowledge/rke.db"),
    ledgers_dir: Path | str = Path("runtime/business/ledgers"),
    stale_minutes: int = 30,
) -> Dict[str, Any]:
    dbp = Path(db_path)
    if not dbp.exists():
        return {"runs_reconciled": 0, "skills_merged": 0}

    ldir = Path(ledgers_dir)
    now = datetime.now(timezone.utc)
    conn = sqlite3.connect(str(dbp))
    runs_reconciled = 0
    skills_merged = 0

    try:
        rows = conn.execute(
            "SELECT run_id, final_state, outcome_class, started_at, ended_at, mttr_seconds FROM runs"
        ).fetchall()
        for run_id, final_state, outcome_class, started_at, ended_at, mttr in rows:
            st = (final_state or "").upper()
            if st in TERMINAL_STATES:
                continue

            new_state = None
            new_mttr = mttr
            new_ended = ended_at

            ledger_file = ldir / f"{run_id}.json"
            if ledger_file.exists():
                try:
                    led = json.loads(ledger_file.read_text(encoding="utf-8"))
                    oc = str(led.get("outcome") or "").upper()
                    if oc in TERMINAL_STATES:
                        new_state = oc
                    elif led.get("recovered") is True:
                        new_state = "RECOVERED"
                    if new_mttr is None and led.get("mttr_seconds") is not None:
                        new_mttr = float(led["mttr_seconds"])
                    if not new_ended and led.get("ended_at"):
                        new_ended = led["ended_at"]
                except Exception:
                    pass

            if not new_state:
                dt = _parse_iso(started_at)
                if dt and (now - dt).total_seconds() > stale_minutes * 60:
                    new_state = "ABANDONED"
                    new_ended = new_ended or now.isoformat()

            if new_state:
                conn.execute(
                    "UPDATE runs SET final_state=?, outcome_class=COALESCE(NULLIF(outcome_class,''), ?), "
                    "ended_at=COALESCE(ended_at, ?), mttr_seconds=COALESCE(mttr_seconds, ?) WHERE run_id=?",
                    (new_state, new_state, new_ended, new_mttr, run_id),
                )
                runs_reconciled += 1

        # Deduplicate skills with >= 0.85 similarity
        skill_rows = conn.execute(
            "SELECT skill_id, status, title, problem_text, signature_json, uses, successes, failures, notes "
            "FROM skills ORDER BY CASE WHEN status='APPROVED' THEN 0 ELSE 1 END, uses DESC, created_at ASC"
        ).fetchall()
        kept: List[tuple] = []
        for row in skill_rows:
            sid, status, title, prob, sig_json, uses, succ, fail, notes = row
            toks = _sig_tokens((title, prob, sig_json))
            matched_parent = None
            for k in kept:
                ktoks = _sig_tokens((k[2], k[3], k[4]))
                if not toks or not ktoks:
                    continue
                sim = len(toks & ktoks) / max(1, len(toks | ktoks))
                if sim >= 0.85 or (title and title == k[2]):
                    matched_parent = k[0]
                    break
            if matched_parent:
                conn.execute(
                    "UPDATE skills SET uses = uses + ?, successes = successes + ?, failures = failures + ?, "
                    "notes = COALESCE(notes, '') || ? WHERE skill_id = ?",
                    (uses or 0, succ or 0, fail or 0, f"\nMerged duplicate {sid}", matched_parent),
                )
                conn.execute("DELETE FROM skills WHERE skill_id = ?", (sid,))
                skills_merged += 1
            else:
                kept.append(row)

        conn.commit()
    finally:
        conn.close()

    return {"runs_reconciled": runs_reconciled, "skills_merged": skills_merged}


if __name__ == "__main__":
    print(json.dumps(reconcile_knowledge_db(), indent=2))
