"""Hybrid BM25 + vector + graph search with RRF fusion (Phase K4)."""
from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple

from server.knowledge.embed import EmbeddingEngine
from server.knowledge.store import KnowledgeStore

SYNONYMS: Dict[str, List[str]] = {
    "down": ["unhealthy", "paused", "stopped", "offline"],
    "break": ["paused", "down", "unhealthy", "failed", "issue"],
    "unhealthy": ["down", "paused", "degraded"],
    "paused": ["down", "unhealthy", "stopped"],
    "restart": ["reboot", "recover", "restart_service"],
    "reboot": ["restart"],
    "recver": ["recovered", "recovery"],
    "latency": ["slow", "p95", "timeout"],
    "slow": ["latency", "p95"],
    "veto": ["blocked", "unsafe", "destructive"],
    "blocked": ["veto", "unsafe"],
    "bloked": ["blocked", "veto"],
    "safe": ["safety", "veto", "policy", "shadow"],
    "proof": ["evidence", "verified", "recovery", "log"],
    "ai": ["debate", "orchestrator", "agent", "consensus"],
    "order": ["order-service"],
    "ordr": ["order-service"],
    "payment": ["payment-service"],
    "paymnt": ["payment-service"],
    "gateway": ["api-gateway"],
    "auth": ["auth-service"],
    "servce": ["service"],
}


def expand_query_terms(query: str) -> List[str]:
    tokens = [t for t in re.findall(r"[a-zA-Z0-9_-]+", (query or "").lower()) if len(t) >= 2]
    expanded: List[str] = []
    for t in tokens:
        expanded.append(t)
        for syn in SYNONYMS.get(t, []):
            expanded.append(syn)
    return list(dict.fromkeys(expanded))


def _fts_match_expr(terms: List[str]) -> str:
    safe = [f'"{t.replace(chr(34), "")}"' for t in terms[:12] if t]
    return " OR ".join(safe)


def search(
    store: KnowledgeStore,
    query: str,
    filters: Optional[Dict[str, Any]] = None,
    depth: int = 1,
    k: int = 5,
    embedder: Optional[EmbeddingEngine] = None,
) -> List[Dict[str, Any]]:
    """Hybrid search over pages (L1/L2) and evidence (L3) with RRF fusion."""
    flt = filters or {}
    run_id = flt.get("run_id")
    service = flt.get("service")
    concept = flt.get("concept")
    layer = flt.get("layer")
    include_replay = bool(flt.get("include_replay", False))
    include_legacy = bool(flt.get("include_legacy", False))
    q_low = (query or "").lower()
    if re.search(r"\b(legacy|historical|archive)\b", q_low):
        include_legacy = True

    terms = expand_query_terms(query)
    fts_expr = _fts_match_expr(terms)
    rrf_scores: Dict[str, float] = {}
    meta_map: Dict[str, Dict[str, Any]] = {}

    conn = store.connect()
    try:
        # Resolve "last run" / "latest" / "previous" to the latest live run when no explicit run_id filter
        if not run_id and re.search(r"\b(last\s+run|latest\s+run|previous\s+run|last\s+time)\b", q_low):
            latest_row = conn.execute(
                "SELECT run_id FROM runs WHERE COALESCE(mode, 'live') NOT IN ('replay','test','legacy') "
                "ORDER BY COALESCE(started_at, ingested_at) DESC LIMIT 1"
            ).fetchone()
            if latest_row:
                run_id = latest_row["run_id"]

        excluded_modes = ["'test'"]
        if not include_replay:
            excluded_modes.append("'replay'")
        if not include_legacy:
            excluded_modes.append("'legacy'")
        mode_filter_sql = f" AND COALESCE(r.mode, 'live') NOT IN ({','.join(excluded_modes)})"
        # 1. FTS5 BM25 on pages (L1/L2)
        if fts_expr and (layer in (None, 1, 2)):
            sql_pages = """
                SELECT p.page_id, p.layer, p.run_id, p.concept, p.title, p.body_layman, p.body_dev,
                       r.mode, r.target_service, bm25(fts_pages) AS rank_score
                FROM fts_pages
                JOIN pages p ON p.page_id = fts_pages.page_id
                LEFT JOIN runs r ON r.run_id = p.run_id
                WHERE fts_pages MATCH ?
            """
            params: List[Any] = [fts_expr]
            if run_id:
                sql_pages += " AND p.run_id = ?"
                params.append(run_id)
            if concept:
                sql_pages += " AND p.concept = ?"
                params.append(concept)
            if layer in (1, 2):
                sql_pages += " AND p.layer = ?"
                params.append(int(layer))
            if service:
                sql_pages += " AND (r.target_service = ? OR p.body_dev LIKE ?)"
                params.extend([service, f"%{service}%"])
            sql_pages += mode_filter_sql
            sql_pages += " ORDER BY rank_score ASC LIMIT 25"

            for rank_idx, row in enumerate(conn.execute(sql_pages, params).fetchall(), 1):
                pid = row["page_id"]
                layer_bonus = 1.25 if (depth == int(row["layer"])) else 1.0
                rrf_scores[pid] = rrf_scores.get(pid, 0.0) + layer_bonus / (60.0 + rank_idx)
                meta_map[pid] = {
                    "id": pid,
                    "layer": int(row["layer"]),
                    "run_id": row["run_id"],
                    "concept": row["concept"],
                    "title": row["title"],
                    "snippet": (row["body_dev"] or row["body_layman"] or "")[:220],
                    "body_layman": row["body_layman"],
                    "body_dev": row["body_dev"],
                }

        # 2. FTS5 BM25 on evidence (L3)
        if fts_expr and (layer in (None, 3) or depth == 3):
            sql_ev = """
                SELECT e.evidence_id, e.run_id, e.kind, e.ts, e.service, e.text,
                       r.mode, bm25(fts_evidence) AS rank_score
                FROM fts_evidence
                JOIN evidence e ON e.evidence_id = fts_evidence.evidence_id
                LEFT JOIN runs r ON r.run_id = e.run_id
                WHERE fts_evidence MATCH ?
            """
            eparams: List[Any] = [fts_expr]
            if run_id:
                sql_ev += " AND e.run_id = ?"
                eparams.append(run_id)
            if service:
                sql_ev += " AND (e.service = ? OR e.text LIKE ?)"
                eparams.extend([service, f"%{service}%"])
            sql_ev += mode_filter_sql
            sql_ev += " ORDER BY rank_score ASC LIMIT 25"

            for rank_idx, row in enumerate(conn.execute(sql_ev, eparams).fetchall(), 1):
                eid = row["evidence_id"]
                l3_bonus = 1.3 if depth == 3 else 0.85
                rrf_scores[eid] = rrf_scores.get(eid, 0.0) + l3_bonus / (60.0 + rank_idx)
                meta_map[eid] = {
                    "id": eid,
                    "layer": 3,
                    "run_id": row["run_id"],
                    "concept": row["kind"],
                    "title": f"[{row['kind']}] {row['service'] or ''}".strip(),
                    "snippet": (row["text"] or "")[:220],
                    "ts": row["ts"],
                    "service": row["service"],
                    "text": row["text"],
                }

        # 3. Direct structured fallback when query is empty or FTS had few hits
        if len(rrf_scores) < k and run_id:
            rows = conn.execute(
                "SELECT page_id, layer, run_id, concept, title, body_layman, body_dev FROM pages WHERE run_id = ? ORDER BY layer ASC LIMIT 10",
                (run_id,),
            ).fetchall()
            for rank_idx, row in enumerate(rows, 1):
                pid = row["page_id"]
                rrf_scores[pid] = rrf_scores.get(pid, 0.0) + 0.5 / (60.0 + rank_idx)
                meta_map.setdefault(
                    pid,
                    {
                        "id": pid,
                        "layer": int(row["layer"]),
                        "run_id": row["run_id"],
                        "concept": row["concept"],
                        "title": row["title"],
                        "snippet": (row["body_dev"] or row["body_layman"] or "")[:220],
                        "body_layman": row["body_layman"],
                        "body_dev": row["body_dev"],
                    },
                )

        # 4. Optional vector similarity boost if embedder is ready and embeddings exist
        if embedder is not None and embedder.is_ready():
            qvec = embedder.encode_one(query)
            if qvec is not None:
                import numpy as np

                emb_rows = conn.execute("SELECT owner_id, dim, vector FROM embeddings").fetchall()
                if emb_rows:
                    ids = [r["owner_id"] for r in emb_rows]
                    mat = np.vstack([np.frombuffer(r["vector"], dtype=np.float32) for r in emb_rows])
                    scores_v = mat @ qvec
                    top_idx = np.argsort(-scores_v)[:15]
                    for rank_idx, idx in enumerate(top_idx, 1):
                        oid = ids[int(idx)]
                        if oid in meta_map and float(scores_v[int(idx)]) > 0:
                            rrf_scores[oid] = rrf_scores.get(oid, 0.0) + 1.0 / (60.0 + rank_idx)

        ranked_ids = sorted(rrf_scores.keys(), key=lambda x: rrf_scores[x], reverse=True)
        results = []
        seen_runs: set[str] = set()
        dedup_per_run = bool(flt.get("dedup_per_run", not bool(run_id)))
        for item_id in ranked_ids:
            m = dict(meta_map[item_id])
            rid_item = m.get("run_id")
            if dedup_per_run and rid_item:
                if rid_item in seen_runs:
                    continue
                seen_runs.add(rid_item)
            m["score"] = round(rrf_scores[item_id], 6)
            results.append(m)
            if len(results) >= k:
                break
        return results
    finally:
        conn.close()
