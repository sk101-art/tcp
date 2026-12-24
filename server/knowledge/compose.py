"""Deterministic conversational composer, explainers, and evidence bundle builder."""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional


BUSINESS_SERVICES = {
    "api-gateway", "auth-service", "order-service", "payment-service",
    "postgres-db", "redis", "rabbitmq",
}


def _fmt_dur(seconds: Any) -> str:
    if seconds is None:
        return "not recorded"
    try:
        s = float(seconds)
    except (TypeError, ValueError):
        return "not recorded"
    if s < 60:
        return f"{s:.1f}s"
    return f"{int(s // 60)}m {int(round(s % 60))}s"


def _fmt_rollback_step(fault_name: str, target: str) -> str:
    if fault_name == "pause_container":
        return f"undid the injected pause (unpaused {target})"
    if fault_name == "network_latency":
        return f"cleared injected network latency on {target}"
    return f"rolled back {fault_name} on {target}"


def compute_safety_verdict(
    intent: str,
    run_record: Optional[Dict[str, Any]],
    active_run: Optional[Dict[str, Any]],
) -> Optional[str]:
    """Deterministically compute the safety verdict string from policy/shadow/confidence slots."""
    if intent != "safety_check":
        return None
    target = active_run if (active_run and active_run.get("latest_action")) else None
    dec = ((target or {}).get("latest_action") or {}).get("decision") or {}
    pol = str(dec.get("decision") or (run_record or {}).get("policy_decision") or "not recorded").upper()
    veto = bool(dec.get("veto") or (run_record or {}).get("safety_veto"))
    conf = dec.get("confidence") if dec.get("confidence") is not None else (run_record or {}).get("confidence")
    shadow = str(dec.get("shadow_status") or (run_record or {}).get("shadow_verdict") or "not recorded").upper()
    if veto or shadow in ("FAILED", "ATTESTATION_FAILED"):
        return "Not safe"
    if shadow in ("NOT_APPLICABLE", "NOT_RUN"):
        return "Needs caution: fix not verified in sandbox"
    try:
        conf_val = float(conf) if conf is not None else None
    except (TypeError, ValueError):
        conf_val = None
    if pol == "AUTO" and not veto and shadow in ("PASSED", "VERIFIED") and conf_val is not None and conf_val >= 85:
        return "Safe; eligible for automatic execution"
    if shadow in ("PASSED", "VERIFIED"):
        return f"Safe to approve with human check (not auto-approved: confidence {conf} < 85)"
    return f"Needs caution: fix not verified in sandbox (shadow={shadow})"


def build_live_health_evidence(snapshot: Optional[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Build synthetic live_health evidence from the current snapshot (P9)."""
    if not snapshot:
        return []
    as_of = str(snapshot.get("as_of") or "now")
    containers = snapshot.get("containers") or []
    if not containers:
        return []
    unhealthy = [c for c in containers if c.get("health") not in ("healthy", "unknown")]
    healthy = [c for c in containers if c.get("health") == "healthy"]
    items: List[Dict[str, Any]] = []
    if unhealthy:
        desc = ", ".join(f"{c['name']} ({c.get('health')}, cpu={c.get('cpu_pct')}%, mem={c.get('mem_pct')}%)" for c in unhealthy)
        items.append({
            "ref": "E1",
            "evidence_id": "live_health_unhealthy",
            "kind": "live_health",
            "ts": as_of,
            "service": unhealthy[0].get("name"),
            "text": f"Live container status: {desc}",
            "source": "live_snapshot",
        })
    if healthy:
        items.append({
            "ref": f"E{len(items) + 1}",
            "evidence_id": "live_health_ok",
            "kind": "live_health",
            "ts": as_of,
            "service": "system",
            "text": f"{len(healthy)} other container(s) healthy ({', '.join(c['name'] for c in healthy[:6])})",
            "source": "live_snapshot",
        })
    return items


def explain_confidence(run_record: Optional[Dict[str, Any]]) -> str:
    """Deterministic explanation of debate confidence (never blames shadow_verdict)."""
    if not run_record:
        return "I don't have a stored run to inspect confidence for."
    conf = run_record.get("confidence")
    conf_txt = f"{conf}%" if conf is not None else "not recorded"
    raw_bd = run_record.get("score_breakdown_json")
    if not raw_bd:
        return (
            f"The {conf_txt} confidence comes from the multi-agent debate's own scoring before the sandbox ran. "
            "The debate result for this run carries only the final score, not its per-component breakdown, "
            "so I can't say exactly which part pulled it down. In this system, scores usually stay below the "
            "85% auto-execute threshold because of weak log grounding or evidence-gate caps, which is why a "
            "human was asked to approve."
        )
    try:
        bd = json.loads(raw_bd) if isinstance(raw_bd, str) else raw_bd
    except Exception:
        bd = {}
    parts = []
    if bd.get("component_agreement") is not None or bd.get("agreement") is not None:
        ag = bd.get("component_agreement") if bd.get("component_agreement") is not None else bd.get("agreement")
        parts.append(f"agreement={ag}")
    if bd.get("evidence_grounding") is not None:
        parts.append(f"grounding={bd['evidence_grounding']}")
    if bd.get("reason_codes"):
        parts.append(f"gates={', '.join(str(x) for x in bd['reason_codes'][:4])}")
    bd_str = "; ".join(parts) if parts else "scored from agent agreement and evidence grounding"
    return (
        f"The {conf_txt} score comes from the debate's own scoring before the sandbox ran ({bd_str}). "
        "Because it stayed below the 85% auto-execute threshold, policy required human approval."
    )


def explain_approval(
    run_record: Optional[Dict[str, Any]],
    evidence: List[Dict[str, Any]],
    active_run: Optional[Dict[str, Any]] = None,
    question: str = "",
) -> str:
    """Deterministic explanation of who approved, when, and why."""
    if not run_record:
        return "I don't have a stored run to check approval details for."
    svc = run_record.get("target_service") or "the service"
    conf = run_record.get("confidence")
    conf_txt = f"{conf}%" if conf is not None else "below 85%"
    pol = run_record.get("policy_decision") or "NEEDS_APPROVAL"
    mttr = _fmt_dur(run_record.get("mttr_seconds"))
    shadow_v = run_record.get("shadow_verdict") or "NOT_RUN"

    approver = None
    approved_ts = None
    for ev in evidence:
        if ev.get("kind") == "audit_entry" and "approved by" in (ev.get("text") or "").lower():
            approver = ev["text"]
            approved_ts = str(ev.get("ts") or "")[11:19]
            break

    q_low = (question or "").lower()
    prefix = ""
    if any(p in q_low for p in ("did the agent approve", "agent approve", "ai approve", "did it approve")):
        prefix = "Small correction: the AI didn't approve it — you (the human operator) did. "

    if pol == "BLOCKED":
        return f"{prefix}Policy blocked this run, so no approval was allowed and nothing executed."
    if approver:
        when_str = f" at {approved_ts}" if approved_ts else ""
        return (
            f"{prefix}The debate scored {conf_txt}, which is below the 85% needed for automatic execution, "
            f"so policy stopped at {pol} (safe-copy verdict: {shadow_v}) and waited for a human. "
            f"Operator approved{when_str}, the fix ran, and {svc} recovered in {mttr}."
        )
    return (
        f"{prefix}Policy stopped at {pol} because confidence ({conf_txt}) was below the 85% auto-execute threshold "
        f"(safe-copy verdict: {shadow_v})."
    )


def explain_fix_choice(
    run_record: Optional[Dict[str, Any]],
    evidence: List[Dict[str, Any]],
) -> str:
    """Deterministic explanation of why the AI chose the fix, with honest rollback wording (P5)."""
    if not run_record:
        return "I don't have a stored run to explain the chosen fix for."
    svc = run_record.get("target_service") or "the service"
    rc = run_record.get("debate_root_cause")
    if not rc:
        for ev in evidence:
            if ev.get("kind") == "debate_turn" and "Orchestrator consensus:" in (ev.get("text") or ""):
                rc = ev["text"].replace("Orchestrator consensus:", "").strip()
                break
    rc_txt = f"The debate concluded: \"{rc}\". " if rc else ""

    fault = run_record.get("fault_type") or "pause_container"
    rollback_txt = _fmt_rollback_step(fault, svc) if fault else ""
    shadow_v = run_record.get("shadow_verdict") or "NOT_RUN"
    pol_steps = []
    for ev in evidence:
        if ev.get("kind") == "execution_step" and "shadow execution" not in (ev.get("text") or "").lower():
            txt = ev.get("text") or ""
            if "restart_service" in txt:
                pol_steps.append(f"restarted {svc}")
            elif "recover_chaos" in txt:
                pol_steps.append(rollback_txt)
    actions_txt = " and ".join(dict.fromkeys(pol_steps)) if pol_steps else f"restarted {svc} and {rollback_txt}"
    return (
        f"{rc_txt}Based on that diagnosis, the system {actions_txt}. "
        f"Safe-copy verification status was {shadow_v}."
    )


_NOISE_LOG_PATTERNS = (
    "noresourcefoundexception",
    "no static resource actuator",
    "no static resource favicon.ico",
)


def _is_baseline_log_noise(ev: Dict[str, Any]) -> bool:
    if ev.get("kind") != "log_line":
        return False
    low = str(ev.get("text") or "").lower()
    return any(p in low for p in _NOISE_LOG_PATTERNS)


def rank_evidence_for_intent(evidence: List[Dict[str, Any]], intent: str) -> List[Dict[str, Any]]:
    """Rank evidence by intent & causal relevance, down-ranking baseline log noise."""
    if intent == "impact_cost":
        weights = {"impact_sample": 120, "policy_decision": 80, "health_change": 70, "chaos_event": 65}
    elif intent == "safety_check":
        weights = {
            "policy_decision": 100, "shadow_stage": 95, "chaos_event": 85,
            "recovery_check": 80, "health_change": 75, "debate_turn": 70,
            "execution_step": 65, "incident": 60, "metric_sample": 55, "log_line": 30,
        }
    elif intent == "evidence_request":
        weights = {
            "log_line": 95, "chaos_event": 85, "health_change": 82,
            "metric_sample": 80, "recovery_check": 78, "debate_turn": 72,
            "shadow_stage": 68, "policy_decision": 66, "execution_step": 65, "incident": 60,
        }
    elif intent in ("explain_decision", "explain_confidence"):
        weights = {
            "debate_turn": 98, "policy_decision": 95, "audit_entry": 90,
            "recovery_check": 85, "shadow_stage": 82, "execution_step": 80,
            "health_change": 75, "chaos_event": 72, "metric_sample": 50, "log_line": 25,
        }
    else:
        weights = {
            "live_health": 105, "chaos_event": 100, "health_change": 95,
            "debate_turn": 74, "shadow_stage": 88, "policy_decision": 86,
            "execution_step": 84, "recovery_check": 82, "incident": 78,
            "metric_sample": 60, "log_line": 35,
        }

    def _score(ev: Dict[str, Any]) -> int:
        kind = str(ev.get("kind") or "")
        if _is_baseline_log_noise(ev):
            return 5
        base = weights.get(kind, 40)
        if kind == "debate_turn":
            txt = str(ev.get("text") or "").lower()
            if "orchestrator" in txt or "final" in txt or "root cause" in txt:
                base = max(base, 99 if intent in ("explain_decision", "explain_confidence") else 92)
        return base

    return sorted(evidence, key=lambda ev: (-_score(ev), str(ev.get("ts") or "")))


def extract_required_slots(
    intent: str,
    run_record: Optional[Dict[str, Any]],
    timeline: List[Dict[str, Any]],
    snapshot: Optional[Dict[str, Any]],
    active_run: Optional[Dict[str, Any]],
) -> Dict[str, str]:
    """Return key=value slots that an answer for `intent` must cover."""
    slots: Dict[str, str] = {}
    if intent == "safety_check":
        target = active_run if (active_run and active_run.get("latest_action")) else None
        dec = ((target or {}).get("latest_action") or {}).get("decision") or {}
        veto = bool(dec.get("veto") or (run_record or {}).get("safety_veto"))
        conf = dec.get("confidence") if dec.get("confidence") is not None else (run_record or {}).get("confidence")
        shadow = str(dec.get("shadow_status") or (run_record or {}).get("shadow_verdict") or "not recorded")
        reasons = "; ".join(dec.get("reasons") or []) or "none"
        plan_steps = ", ".join(
            f"{s.get('type')}({s.get('target')})" for s in (dec.get("plan") or []) if isinstance(s, dict)
        ) or "none"
        mismatch = "AI diagnosis mismatch" if "mismatch" in reasons.lower() else "none"
        slots = {
            "veto_status": "True" if veto else "False",
            "shadow_verdict": shadow,
            "confidence_vs_85": f"{conf} (auto threshold=85)",
            "planned_steps": plan_steps,
            "policy_reasons": reasons,
            "diagnosis_mismatch": mismatch,
        }
    elif intent == "run_summary" and run_record:
        slots = {
            "scenario": str(run_record.get("scenario_id") or "not recorded"),
            "outcome": str(run_record.get("outcome_class") or run_record.get("final_state") or "not recorded"),
            "target_service": str(run_record.get("target_service") or "not recorded"),
            "mttr_seconds": f"{run_record.get('mttr_seconds')}s" if run_record.get("mttr_seconds") is not None else "not recorded",
        }
    elif intent == "explain_decision" and run_record:
        slots = {
            "target_service": str(run_record.get("target_service") or "not recorded"),
        }
    elif intent == "status_now" and snapshot:
        containers = snapshot.get("containers") or []
        unhealthy = [c["name"] for c in containers if c.get("health") not in ("healthy", "unknown")]
        slots = {
            "as_of": str(snapshot.get("as_of") or "not recorded"),
            "health_summary": ", ".join(unhealthy) if unhealthy else f"{len(containers)} healthy",
        }
    return slots


def select_mode(intent: str, depth: int, wants_proof: bool = False) -> str:
    if wants_proof or intent == "safety_check":
        return "proof"
    if intent in ("run_summary",) and depth >= 1:
        return "walkthrough"
    return "brief"


def build_evidence_bundle(
    evidence: List[Dict[str, Any]],
    run_record: Optional[Dict[str, Any]],
    timeline: List[Dict[str, Any]],
    snapshot: Optional[Dict[str, Any]],
    max_tokens: int = 1200,
    intent: str = "run_summary",
) -> Dict[str, Any]:
    """Pack numbered [E1]..[En] evidence + run facts within <= 1,200 tokens."""
    items: List[Dict[str, Any]] = []
    lines: List[str] = []

    if intent == "status_now" and snapshot:
        ranked_evidence = build_live_health_evidence(snapshot)
    else:
        ranked_evidence = rank_evidence_for_intent(evidence, intent)

    if run_record and intent != "status_now":
        lines.append(
            f"RUN: id={run_record.get('run_id')} scenario={run_record.get('scenario_id') or 'not recorded'} "
            f"mode={run_record.get('mode')} service={run_record.get('target_service') or 'not recorded'} "
            f"outcome={run_record.get('outcome_class')} state={run_record.get('final_state')} "
            f"mttr={run_record.get('mttr_seconds')}s policy={run_record.get('policy_decision')} "
            f"conf={run_record.get('confidence')} tier={run_record.get('tier') or 'not recorded'} "
            f"shadow={run_record.get('shadow_verdict') or 'NOT_RUN'} veto={bool(run_record.get('safety_veto'))}"
        )

    if snapshot and snapshot.get("containers") and intent == "status_now":
        c_lines = [
            f"{c.get('name')}:{c.get('health')}(cpu={c.get('cpu_pct')}%,mem={c.get('mem_pct')}%,act={c.get('actuator_status')})"
            for c in (snapshot.get("containers") or [])[:8]
        ]
        lines.append("LIVE HEALTH (" + str(snapshot.get("as_of") or "") + "): " + "; ".join(c_lines))

    char_budget = max_tokens * 4
    cur_chars = sum(len(l) for l in lines)

    for idx, ev in enumerate(ranked_evidence[:12], 1):
        ref = f"E{idx}"
        txt = str(ev.get("text") or "").strip()
        if not txt:
            continue
        is_noise = _is_baseline_log_noise(ev)
        display_txt = f"[baseline noise — also seen in healthy runs] {txt}" if is_noise else txt
        entry_line = f"[{ref}] ({ev.get('ts') or 'no-ts'} | {ev.get('kind')} | {ev.get('service') or 'system'}): {display_txt}"
        if cur_chars + len(entry_line) > char_budget:
            break
        lines.append(entry_line)
        cur_chars += len(entry_line)
        items.append(
            {
                "ref": ref,
                "evidence_id": ev.get("evidence_id"),
                "kind": ev.get("kind"),
                "ts": ev.get("ts"),
                "service": ev.get("service"),
                "text": display_txt,
                "baseline_noise": is_noise,
                "source": ev.get("source"),
            }
        )

    bundle_text = "\n".join(lines)
    return {
        "bundle_text": bundle_text,
        "evidence_items": items,
        "estimated_tokens": max(1, (len(bundle_text) + 3) // 4),
    }


def _context_followups(intent: str, run_record: Optional[Dict[str, Any]], active_run: Optional[Dict[str, Any]]) -> List[str]:
    if intent == "status_now":
        if active_run and ((active_run.get("latest_action") or {}).get("decision") or {}).get("decision") == "NEEDS_APPROVAL":
            return ["Is it safe to approve?", "Summarize the last run"]
        return ["Summarize the last run", "Show past incidents"]
    if run_record:
        conf = run_record.get("confidence")
        chips: List[str] = []
        if conf is not None and float(conf) < 85 and intent != "explain_confidence":
            chips.append(f"Why only {int(round(float(conf)))}% confidence?")
        if intent != "evidence_request":
            chips.append("Show the evidence")
        if intent != "explain_decision":
            chips.append("Why did the AI choose this fix?")
        else:
            chips.append("What would make it auto-fix?")
        return chips[:3]
    return ["What's failing right now?", "Summarize the last run"]


def compose_deterministic(
    plan: Dict[str, Any],
    sufficiency: Dict[str, Any],
    run_record: Optional[Dict[str, Any]],
    timeline: List[Dict[str, Any]],
    evidence_items: List[Dict[str, Any]],
    snapshot: Optional[Dict[str, Any]],
    active_run: Optional[Dict[str, Any]],
    nearest_run: Optional[Dict[str, Any]] = None,
    audience: str = "simple",
    question: str = "",
    session: Optional[Any] = None,
) -> Dict[str, Any]:
    """Build conversational, answer-first structured reply with zero LLM calls."""
    intent = plan["intent"]
    depth = plan["depth"]
    wants_proof = bool((plan.get("entities") or {}).get("wants_proof"))
    mode = select_mode(intent, depth, wants_proof=wants_proof)
    followups = _context_followups(intent, run_record, active_run)

    if intent == "identity_smalltalk":
        ans = "Hi! I can tell you what's happening right now, walk you through a past run, or explain a decision the system made. What do you want to look at?"
        return {
            "mode": "brief",
            "answer": ans,
            "sections": {"introduction": ans, "explanation": "", "reasoning": ""},
            "evidence": [],
            "steps": [],
            "sufficiency": sufficiency,
            "follow_ups": ["What's failing right now?", "Summarize the last run"],
        }

    if intent == "out_of_scope":
        ans = "That's outside Auto-SRE operations — ask me about live service health, recent runs, or policy decisions."
        return {
            "mode": "brief",
            "answer": ans,
            "sections": {"introduction": ans, "explanation": "", "reasoning": ""},
            "evidence": [],
            "steps": [],
            "sufficiency": sufficiency,
            "follow_ups": ["What's failing right now?", "Summarize the last run"],
        }

    if sufficiency["status"] == "INSUFFICIENT":
        missing_str = ", ".join(sufficiency.get("missing") or ["required telemetry"])
        hint = (
            f" The closest recorded run is {nearest_run['run_id']} ({nearest_run.get('outcome_class') or nearest_run.get('final_state')})."
            if nearest_run
            else " Start a scenario in Live Theater or ask about a specific run."
        )
        ans = f"I don't have {missing_str} to answer that reliably.{hint}"
        return {
            "mode": "brief",
            "answer": ans,
            "sections": {"introduction": ans, "explanation": "", "reasoning": ""},
            "evidence": evidence_items[:2],
            "steps": [],
            "sufficiency": sufficiency,
            "follow_ups": [f"Summarize {nearest_run['run_id']}"] if nearest_run else ["What's failing right now?"],
        }

    if intent == "status_now" and snapshot:
        # Business scope = the 7 services customers depend on; shadow copies and the
        # observability stack are reported separately so counts match the UI.
        all_containers = snapshot.get("containers") or []
        containers = [c for c in all_containers if str(c.get("name", "")).lower() in BUSINESS_SERVICES]
        infra = [c for c in all_containers
                 if str(c.get("name", "")).lower() not in BUSINESS_SERVICES
                 and not str(c.get("name", "")).startswith("shadow-")]
        unhealthy = [c for c in containers if c.get("health") not in ("healthy", "unknown")]
        live_ev = build_live_health_evidence(snapshot)
        q = (question or "").lower()
        named = next((c for c in containers if str(c.get("name", "")).lower() in q), None)
        if named is not None and named.get("health") == "healthy" and not unhealthy:
            ans = (f"{named['name']} isn't down: it's healthy right now, along with the other "
                   f"{len(containers) - 1} business services [1].")
            return {
                "mode": "brief", "answer": ans,
                "sections": {"introduction": ans, "explanation": "", "reasoning": ""},
                "evidence": live_ev, "steps": [], "sufficiency": sufficiency, "follow_ups": followups,
            }
        if unhealthy:
            names = ", ".join(f"{c['name']} ({c['health']})" for c in unhealthy)
            gate_note = ""
            if active_run and ((active_run.get("latest_action") or {}).get("decision") or {}).get("decision") == "NEEDS_APPROVAL":
                gate_note = f" {active_run.get('run_id')}'s fix is waiting in Live Theater if you want to approve it."
            ans = f"{names} {'is' if len(unhealthy) == 1 else 'are'} down right now [1]. Everything else is healthy [2].{gate_note}"
        else:
            infra_ok = sum(1 for c in infra if c.get("health") == "healthy")
            infra_note = f" Monitoring stack: {infra_ok}/{len(infra)} healthy." if infra else ""
            ans = f"All {len(containers)} business services are healthy right now, and nothing is at risk [1].{infra_note}"
        return {
            "mode": "brief",
            "answer": ans,
            "sections": {"introduction": ans, "explanation": "", "reasoning": ""},
            "evidence": live_ev,
            "steps": [],
            "sufficiency": sufficiency,
            "follow_ups": followups,
        }

    if intent == "explain_confidence":
        ans = explain_confidence(run_record)
        ev_out = evidence_items[:3]
        if ev_out:
            ans += " [1]"
        return {
            "mode": "brief",
            "answer": ans,
            "sections": {"introduction": ans, "explanation": "", "reasoning": ""},
            "evidence": ev_out,
            "steps": [],
            "sufficiency": sufficiency,
            "follow_ups": followups,
        }

    if intent == "explain_decision":
        q_low = (question or "").lower()
        if any(w in q_low for w in ("approve", "agent approve", "did it approve")):
            ans = explain_approval(run_record, evidence_items, active_run=active_run, question=question)
        else:
            ans = explain_fix_choice(run_record, evidence_items)
        ev_out = evidence_items[:3]
        if ev_out:
            ans += " [1]"
        return {
            "mode": "proof" if wants_proof else "brief",
            "answer": ans,
            "sections": {"introduction": ans, "explanation": "", "reasoning": ""},
            "evidence": ev_out,
            "steps": [],
            "sufficiency": sufficiency,
            "follow_ups": followups,
        }

    if intent == "safety_check":
        target = active_run if (active_run and active_run.get("latest_action")) else None
        dec = ((target or {}).get("latest_action") or {}).get("decision") or {}
        pol = dec.get("decision") or (run_record or {}).get("policy_decision") or "not recorded"
        veto = bool(dec.get("veto") or (run_record or {}).get("safety_veto"))
        conf = dec.get("confidence") if dec.get("confidence") is not None else (run_record or {}).get("confidence")
        shadow = dec.get("shadow_status") or (run_record or {}).get("shadow_verdict") or "not recorded"
        reasons = "; ".join(dec.get("reasons") or []) or "see policy record"
        plan_steps = ", ".join(
            f"{s.get('type')}({s.get('target')})" for s in (dec.get("plan") or []) if isinstance(s, dict)
        ) or "see policy plan"
        mismatch = "AI diagnosis mismatch flagged" if "mismatch" in reasons.lower() else "no diagnosis mismatch"
        verdict = compute_safety_verdict(intent, run_record, active_run) or "Needs caution"
        prefix = "" if target else f"No run is currently waiting for approval; looking at the latest run ({(run_record or {}).get('run_id')}): "
        ans = (
            f"{prefix}{verdict}. "
            f"Key facts: veto={veto}; shadow={shadow}; confidence={conf} (threshold 85); "
            f"planned_steps={plan_steps}; policy_reasons={reasons}; {mismatch}."
        )
        return {
            "mode": "proof",
            "answer": ans,
            "sections": {"introduction": f"{prefix}{verdict}.", "explanation": ans, "reasoning": f"Policy={pol}, veto={veto}, shadow={shadow}."},
            "evidence": evidence_items[:4],
            "steps": [],
            "sufficiency": sufficiency,
            "follow_ups": followups,
        }

    if run_record:
        sc = run_record.get("scenario_id") or "run"
        out = run_record.get("outcome_class") or run_record.get("final_state") or "completed"
        mttr_txt = _fmt_dur(run_record.get("mttr_seconds"))
        svc = run_record.get("target_service") or "the target service"

        if intent == "impact_cost":
            from server.business.ledger import load_ledger

            rid = run_record["run_id"]
            impact_ev = [e for e in evidence_items if e.get("kind") == "impact_sample"]
            ledger = load_ledger(rid)
            if ledger:
                act = ledger.get("accumulated_loss") or {}
                cf = ledger.get("counterfactual_manual_loss") or {}
                sav_raw = ledger.get("savings")
                sav = sav_raw or {}
                unit = ledger.get("currency") or "USD"
                wait_c = float(ledger.get("approval_wait_cost") or 0.0)
                preset = ledger.get("preset") or "smb_ecommerce"
                ans = (
                    f"Run {rid} ({sc}) on {svc} cost {unit} {act.get('value', 0):.2f} "
                    f"(range {unit} {act.get('low', 0):.2f}–{act.get('high', 0):.2f}) over {ledger.get('duration_minutes', 0):.2f} min "
                    f"[1]. Manual recovery is estimated at {unit} {cf.get('value', 0):.2f} (assumed preset: {preset}), "
                    + (f"saving {unit} {sav.get('value', 0):.2f} (range {unit} {sav.get('low', 0):.2f}–{sav.get('high', 0):.2f}); "
                       if sav_raw else "but the run did not recover, so no savings are claimed; ")
                    + f"approval wait cost was {unit} {wait_c:.2f}."
                )
                selected_ev = impact_ev[:3] if impact_ev else [
                    {
                        "ref": "E1",
                        "evidence_id": f"ledger_{rid}",
                        "kind": "impact_sample",
                        "ts": ledger.get("recorded_at"),
                        "service": svc,
                        "text": ans,
                        "source": "business_ledger",
                    }
                ]
            elif impact_ev:
                ans = f"Impact record for {rid} on {svc}: {impact_ev[0].get('text')} [1]."
                selected_ev = impact_ev[:3]
            else:
                ans = f"No business impact ledger is recorded for {rid} yet."
                selected_ev = evidence_items[:2]
            return {
                "mode": "brief",
                "answer": ans,
                "sections": {"introduction": ans, "explanation": ans, "reasoning": "Grounded in per-run business impact ledger."},
                "evidence": selected_ev,
                "steps": [],
                "sufficiency": sufficiency,
                "follow_ups": ["Summarize the last run", "Show proof"],
            }

        if intent == "evidence_request":
            drill = int(getattr(session, "proof_drill_level", 0) or 0)
            noise_items = [e for e in evidence_items if e.get("baseline_noise")]
            signal_items = [e for e in evidence_items if e.get("kind") in ("health_change", "chaos_event", "recovery_check", "metric_sample", "debate_turn", "policy_decision")]
            if drill >= 2:
                # Deeper drill-down: show raw L3 records & timestamps
                selected = evidence_items[:8]
                ans = f"Raw L3 evidence records for {run_record['run_id']} ({len(selected)} entries):"
            else:
                selected = (signal_items[:3] + [e for e in evidence_items if e not in signal_items[:3]])[:6]
                noise_note = (
                    " Baseline-noise log lines matching healthy runs are labeled separately."
                    if noise_items
                    else ""
                )
                ans = f"Here is the evidence for {run_record['run_id']} on {svc}.{noise_note}"
            return {
                "mode": "proof",
                "answer": ans,
                "sections": {"introduction": ans, "explanation": "", "reasoning": ""},
                "evidence": selected,
                "steps": [],
                "sufficiency": sufficiency,
                "follow_ups": ["Show deeper raw records", "Summarize the last run"],
            }

        # Avoid repeating the full 10-step timeline if shown within the last 3 turns (§1.6)
        shown_at = getattr(session, "shown_timeline_at_turn", None) if session else None
        cur_turn = getattr(session, "turn_count", 0) if session else 0
        suppress_steps = bool(shown_at is not None and (cur_turn - shown_at) <= 3 and not (plan.get("entities") or {}).get("wants_walkthrough"))

        steps_out = [] if suppress_steps else [
            {
                "phase": s["phase"],
                "title": s["title"],
                "what": s["summary_layman"] if audience == "simple" else s["summary_dev"],
                "result": s["status"],
                "possible": (s.get("outputs") or {}).get("possible_line", ""),
                "evidence_ids": s.get("evidence_ids") or [],
            }
            for s in timeline
        ]
        shadow_v = run_record.get("shadow_verdict") or "NOT_RUN"
        conf = run_record.get("confidence")
        conf_note = f", confidence {conf}%" if conf is not None else ""
        if suppress_steps:
            ans = f"As in the walkthrough above for {run_record['run_id']} ({sc}) on {svc}: it {out} in {mttr_txt}{conf_note} (safe-copy: {shadow_v})."
        else:
            ans = f"Run {run_record['run_id']} ({sc}) on {svc} {out} in {mttr_txt} (policy: {run_record.get('policy_decision')}{conf_note}, safe-copy: {shadow_v})."
        return {
            "mode": "walkthrough" if steps_out else "brief",
            "answer": ans,
            "sections": {"introduction": ans, "explanation": "", "reasoning": ""},
            "evidence": evidence_items[:4],
            "steps": steps_out,
            "sufficiency": sufficiency,
            "follow_ups": followups,
        }

    ans = "I couldn't find a matching run or evidence record for that. Try running a scenario in Live Theater."
    return {
        "mode": "brief",
        "answer": ans,
        "sections": {"introduction": ans, "explanation": "", "reasoning": ""},
        "evidence": [],
        "steps": [],
        "sufficiency": sufficiency,
        "follow_ups": ["What's failing right now?"],
    }
