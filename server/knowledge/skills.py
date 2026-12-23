"""Skill Memory & RL outcome learning for Auto-SRE (Phase K7)."""
from __future__ import annotations

import hashlib
import json
import random
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import yaml

from server.knowledge.compose import _is_baseline_log_noise
from server.knowledge.embed import EmbeddingEngine
from server.knowledge.store import KnowledgeStore
from server.knowledge.summarize import infer_fault_family, infer_service_kind
from server.remediation.live_executor import ALLOWED_ACTIONS, ALLOWED_TARGETS


def is_action_allowlisted(action_type: str, target: str) -> bool:
    return action_type in ALLOWED_ACTIONS and target in ALLOWED_TARGETS

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
SKILLS_CFG_PATH = PROJECT_ROOT / "config" / "skills.yaml"


def _iso_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def load_skills_config() -> Dict[str, Any]:
    defaults = {
        "strong_threshold": 0.85,
        "possible_threshold": 0.70,
        "demote_consecutive_failures": 2,
        "demote_min_uses": 5,
        "demote_min_success_rate": 0.60,
        "user_choice_timeout_seconds": 300,
    }
    if SKILLS_CFG_PATH.is_file():
        try:
            raw = yaml.safe_load(SKILLS_CFG_PATH.read_text(encoding="utf-8")) or {}
            defaults.update({k: raw[k] for k in defaults if k in raw})
        except Exception:
            pass
    return defaults


def build_symptom_signature(
    service: str,
    fault_type: Optional[str] = None,
    evidence_texts: Optional[List[str]] = None,
) -> Dict[str, Any]:
    blob = " ".join(evidence_texts or []) + " " + str(fault_type or "")
    svc_kind = infer_service_kind(service)
    fault_fam = infer_fault_family(fault_type, blob)
    symptoms: List[str] = []
    low = blob.lower()
    for token, sym in (
        ("down", "health_down"),
        ("pause", "container_paused"),
        ("unhealthy", "health_down"),
        ("latency", "high_latency"),
        ("timeout", "timeout"),
        ("5xx", "http_5xx"),
        ("pool", "pool_exhausted"),
        ("probe", "probe_slow"),
        ("shutdown", "shutdown"),
    ):
        if token in low:
            symptoms.append(sym)
    if not symptoms:
        symptoms.append(f"fault:{fault_fam}")
    return {
        "service": service,
        "service_kind": svc_kind,
        "fault_family": fault_fam,
        "symptoms": sorted(set(symptoms)),
    }


def extract_skill_candidate(store: KnowledgeStore, run_id: str) -> Optional[Dict[str, Any]]:
    """Extract a candidate skill ONLY from a clean VERIFIED live/simulated run."""
    run = store.get_run(run_id)
    if not run:
        return None
    if (run.get("mode") or "live") in ("replay", "test"):
        return None
    if run.get("outcome_class") != "recovered" or run.get("safety_veto"):
        return None
    if (run.get("policy_decision") or "").upper() == "BLOCKED":
        return None

    service = run.get("target_service") or ""
    if not service or service == "not recorded":
        return None

    conn = store.connect()
    try:
        ev_rows = [
            dict(r)
            for r in conn.execute("SELECT * FROM evidence WHERE run_id = ?", (run_id,)).fetchall()
        ]
    finally:
        conn.close()

    # Check if any rollback occurred or steps are not allowlisted
    steps: List[Dict[str, Any]] = []
    for ev in ev_rows:
        if ev.get("kind") == "execution_step":
            txt = (ev.get("text") or "").lower()
            if "rollback" in txt and "recover_chaos" not in txt:
                return None
            if "restart_service" in txt:
                action_type = "restart_service"
            elif "recover_chaos" in txt:
                action_type = "recover_chaos"
            else:
                continue
            if not is_action_allowlisted(action_type, service):
                return None
            steps.append({"action": action_type, "target": service, "evidence_id": ev["evidence_id"]})

    if not steps:
        steps = [{"action": "restart_service", "target": service, "evidence_id": None}]

    causal_ev_rows = [
        e for e in ev_rows
        if e.get("kind") in ("chaos_event", "health_change", "recovery_check", "metric_sample", "policy_decision", "incident", "execution_step")
        or (e.get("kind") == "log_line" and not _is_baseline_log_noise(e))
    ]
    ev_texts = [str(e.get("text") or "") for e in causal_ev_rows]
    sig = build_symptom_signature(service, run.get("fault_type"), ev_texts)
    mttr = float(run.get("mttr_seconds") or 120.0)
    impact = round(0.5 * 1.0 + 0.2 * (1.0 - min(mttr / 150.0, 2.0) / 2.0) + 0.2 * 1.0 + 0.1 * 1.0, 3)

    skill_id = "sk_" + hashlib.sha1(f"{service}:{sig['fault_family']}:{run_id}".encode("utf-8")).hexdigest()[:12]
    title = f"Restart unresponsive {service}"
    problem_text = f"{service} ({sig['service_kind']}, {sig['fault_family']}) with symptoms {', '.join(sig['symptoms'])}"

    conn = store.connect()
    try:
        with conn:
            conn.execute(
                """
                INSERT INTO skills (
                  skill_id, status, title, problem_text, signature_json, procedure_json,
                  expected_outcome_json, source_run_id, created_at, impact_score
                ) VALUES (?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT(skill_id) DO NOTHING
                """,
                (
                    skill_id,
                    "candidate",
                    title,
                    problem_text,
                    json.dumps(sig),
                    json.dumps(steps),
                    json.dumps({"expected_status": "VERIFIED", "observed_mttr_s": mttr}),
                    run_id,
                    _iso_now(),
                    impact,
                ),
            )
        row = conn.execute("SELECT * FROM skills WHERE skill_id = ?", (skill_id,)).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def list_skills(store: KnowledgeStore, status: Optional[str] = None) -> List[Dict[str, Any]]:
    conn = store.connect()
    try:
        if status:
            rows = conn.execute("SELECT * FROM skills WHERE status = ? ORDER BY created_at DESC", (status,)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM skills ORDER BY created_at DESC").fetchall()
        out = []
        for r in rows:
            d = dict(r)
            for jf, k in (("signature_json", "signature"), ("procedure_json", "procedure"), ("expected_outcome_json", "expected_outcome")):
                try:
                    d[k] = json.loads(d.get(jf) or "{}")
                except Exception:
                    d[k] = {}
            out.append(d)
        return out
    finally:
        conn.close()


def set_skill_status(store: KnowledgeStore, skill_id: str, new_status: str, actor: str = "operator") -> Optional[Dict[str, Any]]:
    if new_status not in ("approved", "rejected", "retired", "demoted"):
        raise ValueError(f"Invalid skill status: {new_status}")
    conn = store.connect()
    try:
        with conn:
            conn.execute(
                "UPDATE skills SET status = ?, approved_at = ?, approved_by = ? WHERE skill_id = ?",
                (new_status, _iso_now() if new_status == "approved" else None, actor, skill_id),
            )
        row = conn.execute("SELECT * FROM skills WHERE skill_id = ?", (skill_id,)).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def match_incident(
    store: KnowledgeStore,
    service: str,
    fault_type: Optional[str] = None,
    evidence_texts: Optional[List[str]] = None,
    embedder: Optional[EmbeddingEngine] = None,
) -> Dict[str, Any]:
    """Match an incoming incident against approved skills (with pre-flight allowlist check)."""
    cfg = load_skills_config()
    inc_sig = build_symptom_signature(service, fault_type, evidence_texts)
    inc_syms = set(inc_sig["symptoms"])

    approved = list_skills(store, status="approved")
    candidates: List[Dict[str, Any]] = []

    for sk in approved:
        sig = sk.get("signature") or {}
        if sig.get("service_kind") != inc_sig["service_kind"]:
            continue
        if sig.get("fault_family") != inc_sig["fault_family"]:
            continue

        # Pre-flight validation + cross-service re-targeting (never apply a fix to the wrong service)
        proc = sk.get("procedure") or []
        cross_service = sig.get("service") != service
        effective_proc = [
            {
                "action": str(step.get("action") or ""),
                "target": service if cross_service else str(step.get("target") or service),
                **({"retargeted_from": sig.get("service")} if cross_service else {}),
            }
            for step in proc
        ]
        preflight_ok = bool(effective_proc) and all(
            is_action_allowlisted(str(step.get("action") or ""), str(step.get("target") or ""))
            for step in effective_proc
        )
        if not preflight_ok:
            continue

        struct_score = 1.0 if not cross_service else 0.45
        sk_syms = set(sig.get("symptoms") or [])
        union = inc_syms | sk_syms
        jacc = (len(inc_syms & sk_syms) / len(union)) if union else 0.0

        emb_score = jacc
        if embedder is not None and embedder.is_ready():
            vecs = embedder.encode([f"{service} {inc_sig['fault_family']} {' '.join(inc_syms)}", sk.get("problem_text") or ""])
            if vecs is not None and len(vecs) == 2:
                emb_score = float(max(0.0, min(1.0, float(vecs[0] @ vecs[1]))))

        match_score = round(0.35 * struct_score + 0.35 * jacc + 0.30 * emb_score, 4)
        alpha = float(sk.get("alpha") or 1.0)
        beta = float(sk.get("beta") or 1.0)
        thompson = random.betavariate(alpha, beta) * match_score
        candidates.append(
            {
                "skill_id": sk["skill_id"],
                "title": sk["title"],
                "match_score": match_score,
                "thompson_rank": round(thompson, 4),
                "uses": sk.get("uses", 0),
                "successes": sk.get("successes", 0),
                "mean_mttr_s": sk.get("mean_mttr_s"),
                "procedure": effective_proc,
                "signature": sig,
                "cross_service": cross_service,
                "retargeted_from": sig.get("service") if cross_service else None,
            }
        )

    candidates.sort(key=lambda c: c["thompson_rank"], reverse=True)
    if not candidates:
        return {"tier": "NONE", "match": None, "candidates": [], "incident_signature": inc_sig}

    best = candidates[0]
    if best["match_score"] >= float(cfg["strong_threshold"]):
        tier = "STRONG"
    elif best["match_score"] >= float(cfg["possible_threshold"]):
        tier = "POSSIBLE"
    else:
        tier = "NONE"

    return {
        "tier": tier,
        "match": best if tier != "NONE" else None,
        "candidates": candidates[:3],
        "incident_signature": inc_sig,
    }


def record_skill_outcome(
    store: KnowledgeStore,
    skill_id: str,
    run_id: str,
    match_score: float,
    user_choice: str,
    succeeded: bool,
    mttr_seconds: Optional[float] = None,
) -> Optional[Dict[str, Any]]:
    """Update Beta posterior, stats, and demote after 2 consecutive failures or <60% over >=5 uses."""
    cfg = load_skills_config()
    conn = store.connect()
    try:
        row = conn.execute("SELECT * FROM skills WHERE skill_id = ?", (skill_id,)).fetchone()
        if not row:
            return None
        sk = dict(row)
        uses = int(sk.get("uses") or 0) + 1
        successes = int(sk.get("successes") or 0) + (1 if succeeded else 0)
        failures = int(sk.get("failures") or 0) + (0 if succeeded else 1)
        alpha = float(sk.get("alpha") or 1.0) + (1.0 if succeeded else 0.0)
        beta = float(sk.get("beta") or 1.0) + (0.0 if succeeded else 1.0)

        prev_mean = sk.get("mean_mttr_s")
        if succeeded and mttr_seconds is not None:
            mean_mttr = float(mttr_seconds) if prev_mean is None else round(((float(prev_mean) * (uses - 1)) + float(mttr_seconds)) / uses, 2)
        else:
            mean_mttr = prev_mean

        # Check consecutive recent failures
        use_id = "use_" + hashlib.sha1(f"{skill_id}:{run_id}:{_iso_now()}".encode("utf-8")).hexdigest()[:12]
        with conn:
            conn.execute(
                """
                INSERT INTO skill_uses (use_id, skill_id, run_id, match_score, user_choice, outcome, mttr_seconds, created_at)
                VALUES (?,?,?,?,?,?,?,?)
                """,
                (use_id, skill_id, run_id, match_score, user_choice, "SUCCEEDED" if succeeded else "FAILED", mttr_seconds, _iso_now()),
            )
            recent = conn.execute(
                "SELECT outcome FROM skill_uses WHERE skill_id = ? ORDER BY created_at DESC LIMIT ?",
                (skill_id, int(cfg["demote_consecutive_failures"])),
            ).fetchall()
            consec_fail = (
                len(recent) >= int(cfg["demote_consecutive_failures"])
                and all(r["outcome"] == "FAILED" for r in recent)
            )
            low_rate = uses >= int(cfg["demote_min_uses"]) and (successes / uses) < float(cfg["demote_min_success_rate"])
            new_status = "demoted" if (consec_fail or low_rate) else sk["status"]

            conn.execute(
                """
                UPDATE skills
                SET uses=?, successes=?, failures=?, alpha=?, beta=?, mean_mttr_s=?, last_used_at=?, status=?
                WHERE skill_id=?
                """,
                (uses, successes, failures, alpha, beta, mean_mttr, _iso_now(), new_status, skill_id),
            )
        updated = conn.execute("SELECT * FROM skills WHERE skill_id = ?", (skill_id,)).fetchone()
        return dict(updated) if updated else None
    finally:
        conn.close()
