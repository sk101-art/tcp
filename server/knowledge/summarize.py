"""Deterministic mechanical summarizer for Auto-SRE Run Knowledge Engine (Phase K3).

Builds L1/L2/L3 pages, page links, timeline steps, and approach_stats without any LLM.
"""
from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from server.knowledge.store import KnowledgeStore

# Terms forbidden in layman text (checked by K3 unit tests)
LAYMAN_JARGON_BLOCKLIST = (
    "shadow sandbox",
    "jetstream",
    "drain3",
    "attestation",
    "tier_1",
    "tier_2",
    "tier_3",
    "netem",
    "qdisc",
    "pg_settings",
)

STEP_ORDER = [
    ("detect", "Incident Detection"),
    ("memory", "Memory & Past Cases"),
    ("debate", "Multi-Agent Diagnosis"),
    ("safety", "Safety Shell Check"),
    ("shadow", "Safe Copy Verification"),
    ("policy", "Policy Gate"),
    ("approval", "Operator Approval"),
    ("execute", "Live Remediation"),
    ("verify", "Recovery Verification"),
    ("learn", "RL Outcome Feedback"),
]

POSSIBLE_OUTPUTS = {
    "detect": ["DETECTED", "NOT_DETECTED"],
    "memory": ["SIMILAR_FOUND", "NO_PRIOR_MATCH", "SKIPPED"],
    "debate": ["CONSENSUS", "LOW_CONFIDENCE", "NO_SUPPORTED_ACTION"],
    "safety": ["PASSED", "VETO_BLOCKED"],
    "shadow": ["PASSED", "FAILED", "NOT_APPLICABLE", "NOT_RUN"],
    "policy": ["AUTO", "NEEDS_APPROVAL", "BLOCKED"],
    "approval": ["APPROVED", "REJECTED", "PENDING_APPROVAL", "NOT_REQUIRED"],
    "execute": ["SUCCEEDED", "FAILED", "SKIPPED"],
    "verify": ["VERIFIED", "FAILED", "NOT_APPLICABLE", "SKIPPED"],
    "learn": ["RECORDED", "SKIPPED"],
}


def classify_outcome(final_state: Optional[str], policy_decision: Optional[str], safety_veto: bool) -> str:
    st = (final_state or "").upper()
    dec = (policy_decision or "").upper()
    if safety_veto or dec == "BLOCKED" or st == "BLOCKED":
        return "blocked"
    if st in ("VERIFIED", "SUCCEEDED", "COMPLETED"):
        return "recovered"
    if st in ("FAILED", "REJECTED"):
        return "failed"
    if st in ("ABORTED", "STOPPED"):
        return "aborted"
    return "in_progress"


def infer_service_kind(service: Optional[str]) -> str:
    s = (service or "").lower()
    if "postgres" in s or "db" in s:
        return "database"
    if "redis" in s:
        return "cache"
    if "rabbit" in s:
        return "broker"
    if "gateway" in s:
        return "gateway"
    if s:
        return "java-service"
    return "service"


def infer_fault_family(fault_type: Optional[str], text_blob: str = "") -> str:
    ft = (fault_type or "").lower()
    tb = text_blob.lower()
    if "pause" in ft or "down" in tb or "shutdown" in tb or "unresponsive" in tb:
        return "unresponsive"
    if "latency" in ft or "slow" in tb or "timeout" in tb:
        return "latency"
    if "pool" in ft or "connection" in tb or "exhaust" in tb:
        return "resource-exhaustion"
    if "veto" in tb or "delete" in tb or "drop" in tb:
        return "unsafe-mutation"
    return ft or "unknown"


def extract_approach_tags(run: Dict[str, Any], evidence_rows: List[Dict[str, Any]]) -> Dict[str, List[str]]:
    tags_by_phase: Dict[str, List[str]] = {p: [] for p, _ in STEP_ORDER}
    if run.get("safety_veto"):
        tags_by_phase["safety"].append("veto_block")
    if (run.get("policy_decision") or "").upper() == "NEEDS_APPROVAL":
        tags_by_phase["policy"].append("human_review")

    fault = (run.get("fault_type") or "").lower()
    if fault:
        tags_by_phase["shadow"].append(f"shadow_reproduce:{fault}")

    for ev in evidence_rows:
        kind = ev.get("kind") or ""
        txt = (ev.get("text") or "").lower()
        if kind == "execution_step":
            if "restart" in txt:
                tags_by_phase["execute"].append("container.restart")
            if "recover_chaos" in txt or "unpause" in txt:
                tags_by_phase["execute"].append("chaos.rollback")
            if "max_connections" in txt:
                tags_by_phase["execute"].append("postgres.setting:max_connections")
        elif kind == "policy_decision" and "manual_step" in txt:
            tags_by_phase["execute"].append("no_action")

    for k in tags_by_phase:
        tags_by_phase[k] = list(dict.fromkeys(tags_by_phase[k]))
    return tags_by_phase


def _fmt_duration(seconds: Optional[float]) -> str:
    if seconds is None:
        return "not recorded"
    s = float(seconds)
    if s < 60:
        return f"{s:.1f}s"
    m = int(s // 60)
    rem = int(round(s % 60))
    return f"{m}m {rem}s"


def _layman_sanitize(text: str) -> str:
    replacements = {
        "shadow sandbox": "safe copy of the system",
        "Shadow Sandbox": "Safe copy of the system",
        "TIER_2": "needs a human check",
        "TIER_1": "low-risk check",
        "TIER_3": "high-risk check",
        "JetStream": "message queue",
        "Drain3": "log pattern grouping",
        "attestation": "environment check",
        "Attestation": "Environment check",
    }
    out = text
    for k, v in replacements.items():
        out = out.replace(k, v)
    return out


def build_timeline_and_pages(
    store: KnowledgeStore,
    run: Dict[str, Any],
    evidence_rows: List[Dict[str, Any]],
    conn: Optional[sqlite3.Connection] = None,
) -> Dict[str, Any]:
    """Deterministically construct timeline_steps, L1/L2 pages, links, and approach_stats."""
    run_id = run["run_id"]
    service = run.get("target_service") or "not recorded"
    scenario = run.get("scenario_title") or run.get("scenario_id") or "not recorded"
    outcome = run.get("outcome_class") or classify_outcome(
        run.get("final_state"), run.get("policy_decision"), bool(run.get("safety_veto"))
    )
    mttr = run.get("mttr_seconds")
    conf = run.get("confidence")
    tier = run.get("tier") or "not recorded"
    pol_dec = run.get("policy_decision") or "not recorded"
    veto = bool(run.get("safety_veto"))

    by_kind: Dict[str, List[Dict[str, Any]]] = {}
    for ev in evidence_rows:
        by_kind.setdefault(str(ev.get("kind") or "other"), []).append(ev)

    tags_by_phase = extract_approach_tags(run, evidence_rows)

    def _ev_ids(kinds: Tuple[str, ...]) -> List[str]:
        ids: List[str] = []
        for k in kinds:
            for item in by_kind.get(k, []):
                ids.append(item["evidence_id"])
        return ids

    # Extract key facts from evidence
    veto_reason = None
    policy_reasons: List[str] = []
    approval_status = "PENDING_APPROVAL" if pol_dec == "NEEDS_APPROVAL" else ("BLOCKED" if veto else "NOT_REQUIRED")
    for ev in by_kind.get("policy_decision", []):
        try:
            d = json.loads(ev.get("data_json") or "{}")
            p = d.get("payload") or d
            policy_reasons = [str(r) for r in (p.get("reasons") or [])]
            if p.get("approval_status"):
                approval_status = str(p["approval_status"])
            for r in policy_reasons:
                if "VETO:" in r:
                    veto_reason = r
        except Exception:
            pass
    for ev in by_kind.get("audit_entry", []):
        if "approved" in (ev.get("text") or "").lower():
            approval_status = "APPROVED"

    shadow_evs = by_kind.get("shadow_stage", [])
    shadow_summary = str(run.get("shadow_verdict") or "NOT_RUN").upper()
    if shadow_summary == "NOT_RUN" and shadow_evs:
        last_sh = shadow_evs[-1].get("text") or ""
        shadow_summary = "FAILED" if "FAILED" in last_sh else ("NOT_APPLICABLE" if "NOT_APPLICABLE" in last_sh else ("PASSED" if "PASSED" in last_sh else "NOT_APPLICABLE"))

    # Separate live execution steps from shadow execution events (P8)
    exec_texts = [
        e.get("text") or ""
        for e in by_kind.get("execution_step", [])
        if "shadow execution" not in (e.get("text") or "").lower()
    ]
    # Human-readable debate turn & round counts (P8)
    debate_evs = by_kind.get("debate_turn", [])
    agent_turns = sum(1 for e in debate_evs if not (e.get("text") or "").startswith("Orchestrator consensus:"))
    iters = set()
    for e in debate_evs:
        txt = e.get("text") or ""
        if "(iter " in txt:
            try:
                iters.add(txt.split("(iter ", 1)[1].split(")", 1)[0])
            except Exception:
                pass
    n_rounds = max(1, len(iters)) if debate_evs else 0
    verify_evs = by_kind.get("recovery_check", [])
    verify_status = (
        "VERIFIED"
        if outcome == "recovered"
        else ("FAILED" if outcome == "failed" else ("SKIPPED" if veto else "NOT_RUN"))
    )

    # Build the 10-phase mechanical timeline
    steps: List[Dict[str, Any]] = []
    phase_map = {
        "detect": (
            "DETECTED" if (by_kind.get("incident") or service != "not recorded") else "NOT_RECORDED",
            f"Detected an issue affecting {service}." if service != "not recorded" else "Detection details were not recorded.",
            f"Target service={service}, scenario={run.get('scenario_id') or 'none'}.",
            _ev_ids(("incident", "chaos_event")),
        ),
        "memory": (
            "CHECKED" if by_kind.get("skill_match") else "NO_PRIOR_MATCH",
            "Checked past solved cases before running a fresh investigation.",
            f"Prior skill match check ({len(by_kind.get('skill_match', []))} records).",
            _ev_ids(("skill_match",)),
        ),
        "debate": (
            "COMPLETED" if debate_evs else "NOT_RECORDED",
            f"AI agents analyzed the symptoms on {service} (confidence {conf if conf is not None else 'not recorded'}).",
            f"{agent_turns} agent turns across {n_rounds} rounds; confidence={conf}, tier={tier}.",
            _ev_ids(("debate_turn",)),
        ),
        "safety": (
            "VETO_BLOCKED" if veto else "PASSED",
            f"Safety checks blocked a dangerous proposed command." if veto else "Safety checks found no dangerous commands.",
            veto_reason or "No safety-shell violations triggered.",
            _ev_ids(("policy_decision",)),
        ),
        "shadow": (
            shadow_summary,
            "Tested the proposed fix on a safe copy of the system." if shadow_evs else "Safe-copy verification did not run.",
            f"{len(shadow_evs)} safe-copy stage events recorded (verdict={shadow_summary}).",
            _ev_ids(("shadow_stage",)),
        ),
        "policy": (
            pol_dec,
            f"Policy decided {pol_dec}." if pol_dec != "not recorded" else "Policy decision was not recorded.",
            f"decision={pol_dec}; reasons={'; '.join(policy_reasons) if policy_reasons else 'none'}",
            _ev_ids(("policy_decision",)),
        ),
        "approval": (
            approval_status,
            f"Human approval status: {approval_status}.",
            f"approval_status={approval_status}",
            _ev_ids(("audit_entry",)),
        ),
        "execute": (
            "SUCCEEDED" if exec_texts else ("SKIPPED" if veto else "NOT_RUN"),
            f"Ran {len(exec_texts)} repair step(s) on {service}." if exec_texts else "No live changes were executed.",
            "; ".join(exec_texts) if exec_texts else "No execution steps recorded.",
            _ev_ids(("execution_step",)),
        ),
        "verify": (
            verify_status,
            f"Confirmed {service} recovered in {_fmt_duration(mttr)}." if outcome == "recovered" else f"Recovery check status: {verify_status}.",
            f"status={verify_status}, mttr_seconds={mttr}",
            _ev_ids(("recovery_check",)),
        ),
        "learn": (
            "RECORDED" if by_kind.get("audit_entry") else "SKIPPED",
            "Saved outcome feedback for future incidents.",
            f"Outcome={outcome} recorded in audit/RL trail.",
            _ev_ids(("audit_entry",)),
        ),
    }

    for idx, (phase, title) in enumerate(STEP_ORDER, 1):
        st, lay, dev, ev_ids = phase_map[phase]
        poss = POSSIBLE_OUTPUTS.get(phase, [])
        poss_line = "Possible outputs: " + " / ".join(f"**{p}**" if p == st else p for p in poss)
        steps.append(
            {
                "step_no": idx,
                "phase": phase,
                "title": title,
                "status": st,
                "started_at": run.get("started_at"),
                "ended_at": run.get("ended_at"),
                "duration_s": mttr if phase == "verify" else None,
                "inputs": {"service": service, "scenario_id": run.get("scenario_id")},
                "outputs": {"status": st, "possible_outputs": poss, "possible_line": poss_line},
                "summary_layman": _layman_sanitize(lay),
                "summary_dev": f"{dev} ({poss_line})",
                "evidence_ids": ev_ids,
                "approach_tags": tags_by_phase.get(phase, []),
            }
        )

    store.replace_timeline_steps(run_id, steps, conn=conn)

    # Build L1 overview page
    if outcome == "recovered":
        ov_layman = (
            f"The {service} issue ({scenario}) was detected, checked safely, approved by an operator, "
            f"and recovered in {_fmt_duration(mttr)}."
        )
    elif outcome == "blocked":
        ov_layman = (
            f"Safety checks blocked the proposed fix for {service} ({scenario}) before any live change ran."
        )
    else:
        ov_layman = f"Run {run_id} on {service} ({scenario}) ended with status {outcome}."

    ov_layman = _layman_sanitize(ov_layman)
    ov_dev = (
        f"run_id={run_id} scenario={run.get('scenario_id') or 'not recorded'} mode={run.get('mode', 'live')} "
        f"service={service} outcome={outcome} policy={pol_dec} conf={conf} tier={tier} mttr={mttr}s"
    )
    ov_facts = {
        "run_id": run_id,
        "scenario_id": run.get("scenario_id"),
        "scenario_title": scenario,
        "mode": run.get("mode", "live"),
        "target_service": service,
        "outcome_class": outcome,
        "final_state": run.get("final_state"),
        "mttr_seconds": mttr,
        "confidence": conf,
        "tier": tier,
        "policy_decision": pol_dec,
        "safety_veto": veto,
        "veto_reason": veto_reason,
        "approval_status": approval_status,
        "shadow_verdict": shadow_summary,
        "policy_reasons": policy_reasons,
        "executed_steps": exec_texts,
    }

    ov_id = f"L1:{run_id}:overview"
    store.upsert_page(
        {
            "page_id": ov_id,
            "layer": 1,
            "run_id": run_id,
            "concept": "overview",
            "title": f"{scenario} ({run_id})",
            "body_layman": ov_layman,
            "body_dev": ov_dev,
            "facts": ov_facts,
            "ts_start": run.get("started_at"),
            "ts_end": run.get("ended_at"),
        },
        conn=conn,
    )

    # Concept L1 + L2 pages
    concept_defs = [
        ("detection", "Incident Detection", ("incident", "chaos_event"), f"Issue detected on {service}.", f"service={service}, scenario={run.get('scenario_id')}"),
        ("diagnosis", "Root Cause Diagnosis", ("debate_turn",), f"AI reviewed logs and health for {service}.", f"turns={len(by_kind.get('debate_turn', []))}, confidence={conf}, tier={tier}"),
        ("safety", "Safety Check", ("policy_decision",), "Safety check blocked an unsafe command." if veto else "Safety check passed.", veto_reason or "No safety violation."),
        ("sandbox", "Safe Copy Check", ("shadow_stage",), "Tested the fix on a safe copy of the system." if shadow_evs else "Safe-copy check did not run.", f"stages={len(shadow_evs)}, verdict={shadow_summary}"),
        ("policy", "Policy & Approval", ("policy_decision", "audit_entry"), f"Policy decision: {pol_dec} (approval: {approval_status}).", f"decision={pol_dec}, approval={approval_status}, reasons={'; '.join(policy_reasons) or 'none'}"),
        ("execution", "Remediation Execution", ("execution_step",), f"Executed {len(exec_texts)} repair action(s)." if exec_texts else "No live execution ran.", "; ".join(exec_texts) or "none"),
        ("recovery", "Recovery Verification", ("recovery_check",), f"Recovered in {_fmt_duration(mttr)}." if outcome == "recovered" else f"Recovery status: {verify_status}.", f"status={verify_status}, mttr_seconds={mttr}"),
    ]

    for ord_idx, (concept, c_title, ev_kinds, l_lay, l_dev) in enumerate(concept_defs, 1):
        l1_id = f"L1:{run_id}:{concept}"
        l2_id = f"L2:{run_id}:{concept}"
        ev_ids = _ev_ids(ev_kinds)
        ev_snippets = [str(e.get("text") or "")[:180] for e in evidence_rows if e["evidence_id"] in ev_ids][:4]
        l2_dev = f"{l_dev}\nEvidence: " + (" | ".join(ev_snippets) if ev_snippets else "none")
        l2_lay = _layman_sanitize(l_lay + (" Evidence recorded." if ev_snippets else " No detailed evidence recorded."))

        store.upsert_page(
            {
                "page_id": l1_id,
                "layer": 1,
                "run_id": run_id,
                "concept": concept,
                "title": f"{c_title} — {run_id}",
                "body_layman": _layman_sanitize(l_lay),
                "body_dev": l_dev,
                "facts": ov_facts,
                "ts_start": run.get("started_at"),
                "ts_end": run.get("ended_at"),
            },
            conn=conn,
        )
        store.upsert_page(
            {
                "page_id": l2_id,
                "layer": 2,
                "run_id": run_id,
                "concept": concept,
                "title": f"{c_title} Detail — {run_id}",
                "body_layman": l2_lay,
                "body_dev": l2_dev,
                "facts": ov_facts,
                "ts_start": run.get("started_at"),
                "ts_end": run.get("ended_at"),
            },
            conn=conn,
        )
        store.upsert_link(ov_id, l1_id, "details", ord_idx, conn=conn)
        store.upsert_link(l1_id, l2_id, "details", 1, conn=conn)
        for ev_ord, eid in enumerate(ev_ids[:12], 1):
            store.upsert_link(l2_id, eid, "evidence", ev_ord, conn=conn)

    # Update approach_stats for live/simulated runs only (never replay)
    if (run.get("mode") or "live") not in ("replay", "test"):
        problem_class = f"{infer_service_kind(service)}:{infer_fault_family(run.get('fault_type'), ' '.join(policy_reasons))}"
        all_tags = sorted({t for tl in tags_by_phase.values() for t in tl})
        if not all_tags:
            all_tags = ["no_action"]
        own_conn = conn is None
        c = conn or store.connect()
        try:
            for tag in all_tags:
                row = c.execute(
                    "SELECT attempts, successes, mean_mttr_s FROM approach_stats WHERE approach_tag=? AND problem_class=?",
                    (tag, problem_class),
                ).fetchone()
                att = (int(row["attempts"]) if row else 0) + 1
                suc = (int(row["successes"]) if row else 0) + (1 if outcome == "recovered" else 0)
                prev_mean = row["mean_mttr_s"] if row else None
                if outcome == "recovered" and mttr is not None:
                    new_mean = float(mttr) if prev_mean is None else round(((float(prev_mean) * (att - 1)) + float(mttr)) / att, 2)
                else:
                    new_mean = prev_mean
                c.execute(
                    """
                    INSERT INTO approach_stats (approach_tag, problem_class, attempts, successes, mean_mttr_s)
                    VALUES (?,?,?,?,?)
                    ON CONFLICT(approach_tag, problem_class) DO UPDATE SET
                      attempts=excluded.attempts,
                      successes=excluded.successes,
                      mean_mttr_s=excluded.mean_mttr_s
                    """,
                    (tag, problem_class, att, suc, new_mean),
                )
        finally:
            if own_conn:
                c.close()

    return {"run_id": run_id, "steps": len(steps), "outcome_class": outcome}


def refresh_global_pages(store: KnowledgeStore, snapshot: Optional[Dict[str, Any]] = None) -> None:
    """Rebuild L1:global:recent_runs and L1:global:health_now deterministically (no LLM)."""
    runs = store.list_runs(limit=10, include_replay=False)
    lines = [
        f"{r['run_id']} ({r.get('scenario_id') or 'none'}): {r.get('outcome_class') or r.get('final_state')} on {r.get('target_service') or 'unknown'} (MTTR={_fmt_duration(r.get('mttr_seconds'))})"
        for r in runs
    ]
    store.upsert_page(
        {
            "page_id": "L1:global:recent_runs",
            "layer": 1,
            "run_id": None,
            "concept": "overview",
            "title": "Recent Live Runs (Last 10)",
            "body_layman": f"Recorded {len(runs)} recent run(s). " + (lines[0] if lines else "No runs recorded yet."),
            "body_dev": "\n".join(lines) if lines else "No runs recorded yet.",
            "facts": {"runs": runs},
        }
    )

    if snapshot:
        from server.knowledge.compose import BUSINESS_SERVICES
        containers = [c for c in (snapshot.get("containers") or [])
                      if str(c.get("name", "")).lower() in BUSINESS_SERVICES]
        unhealthy = [c["name"] for c in containers if c.get("health") not in ("healthy", "unknown")]
        lay = (
            f"{len(unhealthy)} service(s) need attention: {', '.join(unhealthy)}."
            if unhealthy
            else f"All {len(containers)} business services are healthy."
        )
        dev = "\n".join(
            f"{c.get('name')}: health={c.get('health')} cpu={c.get('cpu_pct')}% mem={c.get('mem_pct')}% actuator={c.get('actuator_status')}"
            for c in containers
        )
        store.upsert_page(
            {
                "page_id": "L1:global:health_now",
                "layer": 1,
                "run_id": None,
                "concept": "topology_health",
                "title": "Current System Health",
                "body_layman": lay,
                "body_dev": dev or "No containers in snapshot.",
                "facts": {"as_of": snapshot.get("as_of"), "containers": containers, "unhealthy": unhealthy},
                "ts_end": snapshot.get("as_of"),
            }
        )
