"""SQLite + FTS5 Knowledge Store for Auto-SRE Run Knowledge Engine (RKE)."""
from __future__ import annotations

import hashlib
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_DB_PATH = PROJECT_ROOT / "runtime" / "knowledge" / "rke.db"
SCHEMA_PATH = Path(__file__).resolve().parent / "schema.sql"
CURRENT_SCHEMA_VERSION = 1


def _iso_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def make_evidence_id(source: str, source_ref: str) -> str:
    digest = hashlib.sha1(f"{source}::{source_ref}".encode("utf-8")).hexdigest()[:24]
    return f"ev_{digest}"


class KnowledgeStore:
    """Thread-safe WAL SQLite wrapper with idempotent migrations and upserts."""

    def __init__(self, db_path: Path | str = DEFAULT_DB_PATH) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.migrate()

    def connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=30.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def migrate(self) -> int:
        schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")
        conn = self.connect()
        try:
            conn.executescript(schema_sql)
            # Upgrade existing runs table CHECK constraint to allow 'legacy' if needed
            tbl_row = conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='runs'").fetchone()
            if tbl_row and tbl_row["sql"] and "'legacy'" not in tbl_row["sql"]:
                conn.execute("PRAGMA foreign_keys=OFF;")
                conn.execute("PRAGMA legacy_alter_table=ON;")
                with conn:
                    conn.execute("ALTER TABLE runs RENAME TO runs_old_mig;")
                    conn.executescript(
                        schema_sql.split("CREATE TABLE IF NOT EXISTS runs (")[1].split(");")[0].join(
                            ["CREATE TABLE runs (", ");"]
                        )
                    )
                    cols = [r["name"] for r in conn.execute("PRAGMA table_info(runs)").fetchall()]
                    col_list = ", ".join(cols)
                    conn.execute(f"INSERT INTO runs ({col_list}) SELECT {col_list} FROM runs_old_mig;")
                    conn.execute("DROP TABLE runs_old_mig;")
                conn.execute("PRAGMA legacy_alter_table=OFF;")
                conn.execute("PRAGMA foreign_keys=ON;")
            existing_cols = {r["name"] for r in conn.execute("PRAGMA table_info(runs)").fetchall()}
            for col_name, col_type in (
                ("shadow_verdict", "TEXT"),
                ("score_breakdown_json", "TEXT"),
                ("debate_root_cause", "TEXT"),
            ):
                if col_name not in existing_cols:
                    with conn:
                        conn.execute(f"ALTER TABLE runs ADD COLUMN {col_name} {col_type};")
            # Mark pre-WP6 historical runs (no scenario_id, not run-s* / golden-*) as legacy
            with conn:
                conn.execute(
                    """
                    UPDATE runs
                    SET mode = 'legacy'
                    WHERE COALESCE(mode, 'live') = 'live'
                      AND COALESCE(scenario_id, '') = ''
                      AND run_id NOT LIKE 'run-s%'
                      AND run_id NOT LIKE 'golden-%'
                    """
                )
            row = conn.execute("SELECT MAX(version) AS v FROM schema_version").fetchone()
            cur_v = int(row["v"]) if row and row["v"] is not None else 0
            if cur_v < CURRENT_SCHEMA_VERSION:
                with conn:
                    conn.execute(
                        "INSERT OR IGNORE INTO schema_version(version, applied_at) VALUES (?, ?)",
                        (CURRENT_SCHEMA_VERSION, _iso_now()),
                    )
            row2 = conn.execute("SELECT MAX(version) AS v FROM schema_version").fetchone()
            return int(row2["v"] or CURRENT_SCHEMA_VERSION)
        finally:
            conn.close()

    def get_run(self, run_id: str) -> Optional[Dict[str, Any]]:
        conn = self.connect()
        try:
            row = conn.execute("SELECT * FROM runs WHERE run_id = ?", (run_id,)).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()

    def list_runs(self, limit: int = 50, include_replay: bool = True, include_legacy: bool = False) -> List[Dict[str, Any]]:
        conn = self.connect()
        try:
            excluded = ["'test'"]
            if not include_replay:
                excluded.append("'replay'")
            if not include_legacy:
                excluded.append("'legacy'")
            excl_sql = f"WHERE COALESCE(mode, 'live') NOT IN ({','.join(excluded)})"
            rows = conn.execute(
                f"SELECT * FROM runs {excl_sql} ORDER BY COALESCE(started_at, ingested_at) DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()

    def upsert_run(self, run: Dict[str, Any]) -> None:
        conn = self.connect()
        try:
            with conn:
                self._upsert_run_conn(conn, run)
        finally:
            conn.close()

    def _upsert_run_conn(self, conn: sqlite3.Connection, run: Dict[str, Any]) -> None:
        conn.execute(
            """
            INSERT INTO runs (
              run_id, correlation_id, scenario_id, scenario_title, mode,
              started_at, ended_at, final_state, outcome_class, target_service,
              fault_type, mttr_seconds, confidence, tier, policy_decision,
              safety_veto, shadow_verdict, score_breakdown_json, debate_root_cause,
              skill_id_used, source_paths, ingested_at, content_hash
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(run_id) DO UPDATE SET
              correlation_id=excluded.correlation_id,
              scenario_id=excluded.scenario_id,
              scenario_title=excluded.scenario_title,
              mode=excluded.mode,
              started_at=excluded.started_at,
              ended_at=excluded.ended_at,
              final_state=excluded.final_state,
              outcome_class=excluded.outcome_class,
              target_service=excluded.target_service,
              fault_type=excluded.fault_type,
              mttr_seconds=excluded.mttr_seconds,
              confidence=excluded.confidence,
              tier=excluded.tier,
              policy_decision=excluded.policy_decision,
              safety_veto=excluded.safety_veto,
              shadow_verdict=COALESCE(NULLIF(excluded.shadow_verdict,''), runs.shadow_verdict),
              score_breakdown_json=COALESCE(excluded.score_breakdown_json, runs.score_breakdown_json),
              debate_root_cause=COALESCE(NULLIF(excluded.debate_root_cause,''), runs.debate_root_cause),
              skill_id_used=excluded.skill_id_used,
              source_paths=excluded.source_paths,
              ingested_at=excluded.ingested_at,
              content_hash=excluded.content_hash
            """,
            (
                run["run_id"],
                run.get("correlation_id"),
                run.get("scenario_id"),
                run.get("scenario_title"),
                run.get("mode", "live"),
                run.get("started_at"),
                run.get("ended_at"),
                run.get("final_state"),
                run.get("outcome_class"),
                run.get("target_service"),
                run.get("fault_type"),
                run.get("mttr_seconds"),
                run.get("confidence"),
                run.get("tier"),
                run.get("policy_decision"),
                1 if run.get("safety_veto") else 0,
                run.get("shadow_verdict"),
                json.dumps(run["score_breakdown"]) if isinstance(run.get("score_breakdown"), dict) else run.get("score_breakdown_json"),
                run.get("debate_root_cause"),
                run.get("skill_id_used"),
                json.dumps(run.get("source_paths") or []) if not isinstance(run.get("source_paths"), str) else run.get("source_paths"),
                run.get("ingested_at") or _iso_now(),
                run.get("content_hash"),
            ),
        )

    def upsert_evidence(self, ev: Dict[str, Any], conn: Optional[sqlite3.Connection] = None) -> str:
        ev_id = ev.get("evidence_id") or make_evidence_id(
            str(ev.get("source") or ""), str(ev.get("source_ref") or "")
        )
        own = conn is None
        c = conn or self.connect()
        try:
            def _write(db: sqlite3.Connection) -> None:
                data_json = ev.get("data_json")
                if not isinstance(data_json, str):
                    data_json = json.dumps(ev.get("data") or {}, default=str)
                db.execute(
                    """
                    INSERT INTO evidence (
                      evidence_id, run_id, kind, ts, service, container, text, data_json, source, source_ref
                    ) VALUES (?,?,?,?,?,?,?,?,?,?)
                    ON CONFLICT(evidence_id) DO UPDATE SET
                      run_id=excluded.run_id,
                      kind=excluded.kind,
                      ts=excluded.ts,
                      service=excluded.service,
                      container=excluded.container,
                      text=excluded.text,
                      data_json=excluded.data_json,
                      source=excluded.source,
                      source_ref=excluded.source_ref
                    """,
                    (
                        ev_id,
                        ev.get("run_id"),
                        ev.get("kind"),
                        ev.get("ts"),
                        ev.get("service"),
                        ev.get("container"),
                        ev.get("text") or "",
                        data_json,
                        ev.get("source"),
                        ev.get("source_ref"),
                    ),
                )
                db.execute("DELETE FROM fts_evidence WHERE evidence_id = ?", (ev_id,))
                db.execute(
                    "INSERT INTO fts_evidence (evidence_id, text, service, kind) VALUES (?,?,?,?)",
                    (ev_id, ev.get("text") or "", ev.get("service") or "", ev.get("kind") or ""),
                )

            if own:
                with c:
                    _write(c)
            else:
                _write(c)
        finally:
            if own:
                c.close()
        return ev_id

    def upsert_page(self, page: Dict[str, Any], conn: Optional[sqlite3.Connection] = None) -> str:
        page_id = page["page_id"]
        own = conn is None
        c = conn or self.connect()
        try:
            def _write(db: sqlite3.Connection) -> None:
                facts_json = page.get("facts_json")
                if not isinstance(facts_json, str):
                    facts_json = json.dumps(page.get("facts") or {}, default=str)
                body_layman = page.get("body_layman") or ""
                body_dev = page.get("body_dev") or ""
                tok_est = page.get("token_estimate")
                if tok_est is None:
                    tok_est = max(1, (len(body_layman) + len(body_dev)) // 4)
                db.execute(
                    """
                    INSERT INTO pages (
                      page_id, layer, run_id, concept, title,
                      body_layman, body_dev, facts_json, ts_start, ts_end,
                      token_estimate, created_at
                    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
                    ON CONFLICT(page_id) DO UPDATE SET
                      layer=excluded.layer,
                      run_id=excluded.run_id,
                      concept=excluded.concept,
                      title=excluded.title,
                      body_layman=excluded.body_layman,
                      body_dev=excluded.body_dev,
                      facts_json=excluded.facts_json,
                      ts_start=excluded.ts_start,
                      ts_end=excluded.ts_end,
                      token_estimate=excluded.token_estimate,
                      created_at=excluded.created_at
                    """,
                    (
                        page_id,
                        int(page["layer"]),
                        page.get("run_id"),
                        page.get("concept"),
                        page.get("title") or "",
                        body_layman,
                        body_dev,
                        facts_json,
                        page.get("ts_start"),
                        page.get("ts_end"),
                        int(tok_est),
                        page.get("created_at") or _iso_now(),
                    ),
                )
                db.execute("DELETE FROM fts_pages WHERE page_id = ?", (page_id,))
                db.execute(
                    "INSERT INTO fts_pages (page_id, title, body_layman, body_dev, concept) VALUES (?,?,?,?,?)",
                    (page_id, page.get("title") or "", body_layman, body_dev, page.get("concept") or ""),
                )

            if own:
                with c:
                    _write(c)
            else:
                _write(c)
        finally:
            if own:
                c.close()
        return page_id

    def upsert_link(
        self,
        parent_id: str,
        child_id: str,
        relation: str,
        ord_idx: int = 0,
        conn: Optional[sqlite3.Connection] = None,
    ) -> None:
        own = conn is None
        c = conn or self.connect()
        try:
            def _write(db: sqlite3.Connection) -> None:
                db.execute(
                    """
                    INSERT INTO page_links (parent_id, child_id, relation, ord)
                    VALUES (?,?,?,?)
                    ON CONFLICT(parent_id, child_id, relation) DO UPDATE SET ord=excluded.ord
                    """,
                    (parent_id, child_id, relation, int(ord_idx)),
                )

            if own:
                with c:
                    _write(c)
            else:
                _write(c)
        finally:
            if own:
                c.close()

    def replace_timeline_steps(
        self,
        run_id: str,
        steps: List[Dict[str, Any]],
        conn: Optional[sqlite3.Connection] = None,
    ) -> None:
        own = conn is None
        c = conn or self.connect()
        try:
            def _write(db: sqlite3.Connection) -> None:
                db.execute("DELETE FROM timeline_steps WHERE run_id = ?", (run_id,))
                for idx, s in enumerate(steps, 1):
                    db.execute(
                        """
                        INSERT INTO timeline_steps (
                          run_id, step_no, phase, title, status, started_at, ended_at,
                          duration_s, inputs_json, outputs_json, summary_layman, summary_dev,
                          evidence_ids, approach_tags
                        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                        """,
                        (
                            run_id,
                            int(s.get("step_no", idx)),
                            s.get("phase"),
                            s.get("title"),
                            s.get("status"),
                            s.get("started_at"),
                            s.get("ended_at"),
                            s.get("duration_s"),
                            json.dumps(s.get("inputs") or {}, default=str) if not isinstance(s.get("inputs_json"), str) else s["inputs_json"],
                            json.dumps(s.get("outputs") or {}, default=str) if not isinstance(s.get("outputs_json"), str) else s["outputs_json"],
                            s.get("summary_layman") or "",
                            s.get("summary_dev") or "",
                            json.dumps(s.get("evidence_ids") or []) if not isinstance(s.get("evidence_ids"), str) else s["evidence_ids"],
                            json.dumps(s.get("approach_tags") or []) if not isinstance(s.get("approach_tags"), str) else s["approach_tags"],
                        ),
                    )

            if own:
                with c:
                    _write(c)
            else:
                _write(c)
        finally:
            if own:
                c.close()

    def get_page_with_children(self, page_id: str) -> Optional[Dict[str, Any]]:
        conn = self.connect()
        try:
            row = conn.execute("SELECT * FROM pages WHERE page_id = ?", (page_id,)).fetchone()
            if not row:
                return None
            page = dict(row)
            try:
                page["facts"] = json.loads(page.get("facts_json") or "{}")
            except Exception:
                page["facts"] = {}

            child_rows = conn.execute(
                """
                SELECT pl.child_id, pl.relation, pl.ord, p.title, p.layer, p.concept,
                       e.kind AS ev_kind, e.ts AS ev_ts, e.service AS ev_service, e.text AS ev_text
                FROM page_links pl
                LEFT JOIN pages p ON p.page_id = pl.child_id
                LEFT JOIN evidence e ON e.evidence_id = pl.child_id
                WHERE pl.parent_id = ?
                ORDER BY pl.ord ASC
                """,
                (page_id,),
            ).fetchall()
            children = []
            for cr in child_rows:
                d = dict(cr)
                if d.get("layer") is not None:
                    children.append({
                        "id": d["child_id"],
                        "relation": d["relation"],
                        "layer": d["layer"],
                        "concept": d["concept"],
                        "title": d["title"],
                    })
                else:
                    children.append({
                        "id": d["child_id"],
                        "relation": d["relation"],
                        "layer": 3,
                        "kind": d.get("ev_kind"),
                        "ts": d.get("ev_ts"),
                        "service": d.get("ev_service"),
                        "title": (d.get("ev_text") or "")[:120],
                        "text": d.get("ev_text") or "",
                    })

            # Build breadcrumbs up to root
            breadcrumbs: List[Dict[str, Any]] = []
            cur_id = page_id
            seen = {cur_id}
            for _ in range(5):
                parent = conn.execute(
                    """
                    SELECT pl.parent_id, p.title, p.layer
                    FROM page_links pl
                    JOIN pages p ON p.page_id = pl.parent_id
                    WHERE pl.child_id = ? AND pl.relation = 'details'
                    LIMIT 1
                    """,
                    (cur_id,),
                ).fetchone()
                if not parent or parent["parent_id"] in seen:
                    break
                breadcrumbs.insert(0, {"id": parent["parent_id"], "title": parent["title"], "layer": parent["layer"]})
                cur_id = parent["parent_id"]
                seen.add(cur_id)

            page["children"] = children
            page["breadcrumbs"] = breadcrumbs
            return page
        finally:
            conn.close()

    def get_timeline(self, run_id: str) -> List[Dict[str, Any]]:
        conn = self.connect()
        try:
            rows = conn.execute(
                "SELECT * FROM timeline_steps WHERE run_id = ? ORDER BY step_no ASC",
                (run_id,),
            ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                for jf, target in (("inputs_json", "inputs"), ("outputs_json", "outputs"), ("evidence_ids", "evidence_ids"), ("approach_tags", "approach_tags")):
                    try:
                        d[target] = json.loads(d.get(jf) or ("[]" if jf in ("evidence_ids", "approach_tags") else "{}"))
                    except Exception:
                        d[target] = [] if jf in ("evidence_ids", "approach_tags") else {}
                out.append(d)
            return out
        finally:
            conn.close()

    def counts(self) -> Dict[str, int]:
        conn = self.connect()
        try:
            return {
                t: int(conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0])
                for t in ("runs", "pages", "page_links", "evidence", "timeline_steps", "skills", "approach_stats")
            }
        finally:
            conn.close()
