"""Compact, grounded context pack builder for Auto-SRE Copilot (<= 2,500 tokens)."""
from __future__ import annotations

import hashlib
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
MAX_CONTEXT_TOKENS = 2500


def estimate_tokens(text: str) -> int:
    """Conservative token estimate (~4 chars per token)."""
    if not text:
        return 0
    return max(1, (len(text) + 3) // 4)


def _bucket_5pt(val: Any) -> Any:
    try:
        return int(round(float(val) / 5.0) * 5)
    except (TypeError, ValueError):
        return val


def _load_top_incident_from_disk() -> Optional[Dict[str, Any]]:
    candidates = [
        PROJECT_ROOT / "laptop1" / "data" / "processed_incidents.json",
        PROJECT_ROOT / "laptop1" / "frontend_data" / "processed_incidents.json",
    ]
    for path in candidates:
        if not path.is_file():
            continue
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
            items = data if isinstance(data, list) else (data.get("incidents") or data.get("data") or [])
            if items and isinstance(items[0], dict):
                return items[0]
        except Exception:
            continue
    return None


def _load_recent_completed_runs(audit_store: Any, limit: int = 3) -> List[Dict[str, Any]]:
    if not audit_store:
        return []
    try:
        entries = audit_store.get_all_recent(limit=200)
    except Exception:
        return []
    seen_runs: Dict[str, Dict[str, Any]] = {}
    for entry in entries:
        rid = entry.get("run_id")
        if not rid:
            continue
        payload = entry.get("payload") or {}
        etype = entry.get("event_type", "")
        rec = seen_runs.setdefault(rid, {"run_id": rid, "outcome": None, "mttr": None, "scenario": payload.get("scenario")})
        if etype == "autosre.policy.decision.v1":
            rec["outcome"] = rec["outcome"] or payload.get("decision")
        elif etype in ("autosre.recovery.verified.v1", "autosre.recovery.failed.v1"):
            rec["outcome"] = payload.get("status") or etype.split(".")[-2].upper()
            if payload.get("mttr_seconds") is not None:
                rec["mttr"] = payload.get("mttr_seconds")
    out = [r for r in seen_runs.values() if r.get("outcome")]
    return out[:limit]


def build_context_pack(
    store: Any = None,
    controller: Any = None,
    snapshot: Optional[Dict[str, Any]] = None,
    max_tokens: int = MAX_CONTEXT_TOKENS,
) -> Dict[str, Any]:
    """Build a <= 2,500-token grounded context pack and material context_version."""
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    as_of = str((snapshot or {}).get("as_of") or now_iso)

    run_data: Dict[str, Any] = {}
    if store is not None and hasattr(store, "get_current_run"):
        try:
            run_data = store.get_current_run() or {}
        except Exception:
            run_data = {}
    elif isinstance(snapshot, dict) and isinstance(snapshot.get("current_run"), dict):
        run_data = snapshot["current_run"]

    demo_mode = os.environ.get("DEMO_MODE", "live").strip().upper()
    if run_data.get("replayed") or getattr(store, "replayed", False):
        mode_str = "REPLAY"
    elif run_data.get("simulated") or (run_data.get("result") or {}).get("simulated"):
        mode_str = "SIMULATED"
    else:
        mode_str = demo_mode or "LIVE"

    # 1. Header
    ollama_info = (snapshot or {}).get("ollama") or {}
    ollama_models = ollama_info.get("models") or []
    ollama_str = (
        ", ".join(f"{m.get('name')}({m.get('processor')})" for m in ollama_models[:3])
        if ollama_models
        else ("no models loaded" if ollama_info.get("reachable") else "no data")
    )
    sec1 = f"1. TELEMETRY: as_of={as_of} | mode={mode_str} | ollama={ollama_str}"

    # 2. Current run
    run_id = run_data.get("run_id") or "none"
    scenario = run_data.get("scenario") or run_data.get("scenario_id") or "none"
    state = run_data.get("state") or run_data.get("status") or "IDLE"
    elapsed = run_data.get("elapsed_seconds")
    elapsed_str = f"{elapsed:.1f}s" if isinstance(elapsed, (int, float)) else "no data"
    sec2 = f"2. CURRENT RUN: id={run_id} | scenario={scenario} | state={state} | elapsed={elapsed_str}"

    # 3. Top incident
    top_inc = (snapshot or {}).get("top_incident") or _load_top_incident_from_disk()
    if top_inc:
        inc_id = top_inc.get("id") or top_inc.get("incident_id") or run_data.get("incident_id") or "unknown"
        svc = top_inc.get("targetService") or top_inc.get("service") or "unknown"
        sev = top_inc.get("severity") or "unknown"
        det = top_inc.get("detectedAt") or top_inc.get("timestamp") or "no data"
        logs = (top_inc.get("evidence") or {}).get("logs") or top_inc.get("logs") or []
        metrics = (top_inc.get("evidence") or {}).get("metrics") or top_inc.get("metrics") or {}
        log_lines = [str(l)[:120] for l in logs[:3]] if isinstance(logs, list) else []
        metric_items = [f"{k}={v}" for k, v in list(metrics.items())[:5]] if isinstance(metrics, dict) else []
        sec3 = (
            f"3. TOP INCIDENT: id={inc_id} | service={svc} | severity={sev} | detected_at={det}\n"
            f"   logs: {'; '.join(log_lines) if log_lines else 'no data'}\n"
            f"   metrics: {', '.join(metric_items) if metric_items else 'no data'}"
        )
    elif run_data.get("incident_id"):
        inc_id = str(run_data["incident_id"])
        inferred_svc = run_data.get("service") or (inc_id.split("_")[0] if "_" in inc_id else "no data")
        chaos_sc = run_data.get("chaos_scenario") or "no data"
        sec3 = f"3. TOP INCIDENT: id={inc_id} | service={inferred_svc} | chaos={chaos_sc} | severity=no data"
    else:
        sec3 = "3. TOP INCIDENT: no data"

    # 4. Debate summary (never raw transcripts)
    result = run_data.get("result") or {}
    phase3 = result.get("phase_3") or {}
    stream_events = run_data.get("stream_events") or []
    orch_ev = next(
        (ev for ev in reversed(stream_events) if (ev.get("payload") or ev).get("stream_type") == "orchestrator"),
        None,
    )
    orch_p = (orch_ev.get("payload") or orch_ev) if isinstance(orch_ev, dict) else {}
    rc = orch_p.get("consensus_rc") or result.get("root_cause") or "no data"
    comp = orch_p.get("primary_component") or (phase3.get("selected_intent") or {}).get("target_ref", {}).get("canonical_name") or "no data"
    conf = phase3.get("confidence_score") or (result.get("phase3_confidence") or {}).get("score") or "no data"
    tier = (result.get("phase3_confidence") or {}).get("band") or phase3.get("confidence_tier") or "no data"
    safety = result.get("safety_checks") or {}
    veto_cmd = safety.get("blocked_command") or phase3.get("blocked_command")
    veto_layer = safety.get("veto_layer") or phase3.get("veto_layer")
    veto_str = f"VETO: {veto_cmd} ({veto_layer})" if veto_cmd else ("none" if safety else "no data")

    agent_lines: List[str] = []
    seen_agents: set[str] = set()
    for ev in reversed(stream_events):
        p = ev.get("payload") or ev
        if p.get("stream_type") == "agent_turn":
            agent = str(p.get("agent_name") or p.get("agent") or "agent")
            if agent not in seen_agents:
                seen_agents.add(agent)
                a_rc = str(p.get("root_cause") or p.get("summary") or p.get("stance") or "no data")[:100]
                a_conf = p.get("confidence", "no data")
                agent_lines.append(f"   - {agent}: {a_rc} (conf={a_conf})")
    sec4_base = f"4. DEBATE SUMMARY: root_cause={rc} | component={comp} | confidence={conf} | tier={tier} | safety_veto={veto_str}"
    sec4 = sec4_base + ("\n" + "\n".join(agent_lines) if agent_lines else "")

    # 5. Shadow verdict & policy decision
    phase4_stages = run_data.get("phase4_stages") or {}
    stage_summary = (
        ", ".join(f"{k}={v.get('status') if isinstance(v, dict) else v}" for k, v in phase4_stages.items())
        if isinstance(phase4_stages, dict) and phase4_stages
        else "no data"
    )
    action = run_data.get("latest_action") or {}
    decision_obj = action.get("decision") or {}
    dec_str = decision_obj.get("decision") or "no data"
    app_str = decision_obj.get("approval_status") or "no data"
    reasons = decision_obj.get("reasons") or []
    rec_obj = action.get("recovery") or {}
    rec_str = rec_obj.get("status") or "no data"
    mttr_str = f"{rec_obj['mttr_seconds']}s" if rec_obj.get("mttr_seconds") is not None else "no data"
    sec5 = (
        f"5. SHADOW & POLICY: shadow_stages=[{stage_summary}] | policy={dec_str} ({app_str}) | "
        f"reasons={'; '.join(str(r) for r in reasons[:4]) if reasons else 'no data'} | "
        f"recovery={rec_str} | mttr={mttr_str}"
    )

    # 6. Live health table
    containers = (snapshot or {}).get("containers") or []
    health_lines: List[str] = []
    bucket_health: List[Tuple[str, Any, Any, Any]] = []
    for c in containers[:12]:
        name = c.get("name", "unknown")
        h = c.get("health") or c.get("status") or "unknown"
        cpu = c.get("cpu_pct", "no data")
        mem = c.get("mem_pct", "no data")
        restarts = c.get("restarts", "no data")
        p95 = c.get("p95_ms", "no data")
        err = c.get("err_rate", "no data")
        health_lines.append(f"   {name} | {h} | {cpu}% | {mem}% | {restarts} | {p95}ms | {err}")
        bucket_health.append((str(name), str(h), _bucket_5pt(cpu), _bucket_5pt(mem)))
    sec6 = "6. LIVE HEALTH (name|health|cpu|mem|restarts|p95|err):\n" + (
        "\n".join(health_lines) if health_lines else "   no data"
    )

    # 7. Last 10 important events
    raw_events = run_data.get("events") or []
    ev_lines: List[str] = []
    for ev in raw_events[-10:]:
        et = ev.get("event_type") or ev.get("type") or "event"
        ts = ev.get("timestamp") or ev.get("received_at") or ""
        summ = str(ev.get("summary") or (ev.get("payload") or {}).get("status") or "")[:90]
        ev_lines.append(f"   - {et} @ {ts}: {summ}")
    sec7 = "7. RECENT EVENTS:\n" + ("\n".join(ev_lines) if ev_lines else "   none")

    # 8. Last 3 completed runs
    audit_store = getattr(controller, "audit_store", None)
    recent_runs = _load_recent_completed_runs(audit_store, limit=3)
    run_lines = [
        f"   - {r['run_id']}: scenario={r.get('scenario') or 'unknown'}, outcome={r.get('outcome')}, mttr={r.get('mttr') or 'no data'}"
        for r in recent_runs
    ]
    sec8 = "8. LAST 3 COMPLETED RUNS:\n" + ("\n".join(run_lines) if run_lines else "   none")

    sections = [sec1, sec2, sec3, sec4, sec5, sec6, sec7, sec8]
    context_text = "\n".join(sections)

    # Trim oldest / lower-priority sections first if > max_tokens
    if estimate_tokens(context_text) > max_tokens:
        sections[7] = "8. LAST 3 COMPLETED RUNS: trimmed for token budget"
        context_text = "\n".join(sections)
    if estimate_tokens(context_text) > max_tokens and len(ev_lines) > 3:
        sec7 = "7. RECENT EVENTS:\n" + "\n".join(ev_lines[-3:])
        sections[6] = sec7
        context_text = "\n".join(sections)
    if estimate_tokens(context_text) > max_tokens:
        sections[6] = "7. RECENT EVENTS: trimmed for token budget"
        context_text = "\n".join(sections)
    if estimate_tokens(context_text) > max_tokens:
        sections[3] = sec4_base
        context_text = "\n".join(sections)
    if estimate_tokens(context_text) > max_tokens:
        # Hard character cap as final safeguard
        char_cap = max_tokens * 4
        context_text = context_text[:char_cap]

    # Material context_version (ignores pure timestamp/sub-5pt jitter)
    latest_ev_id = raw_events[-1].get("event_id") if raw_events else None
    ver_payload = {
        "mode": mode_str,
        "run_id": run_id,
        "state": state,
        "dec": dec_str,
        "app": app_str,
        "rec": rec_str,
        "rc": rc,
        "inc": top_inc.get("id") if top_inc else run_data.get("incident_id"),
        "latest_ev": latest_ev_id,
        "health": bucket_health,
    }
    context_version = hashlib.sha256(
        json.dumps(ver_payload, sort_keys=True, default=str).encode("utf-8")
    ).hexdigest()[:16]

    return {
        "context_text": context_text,
        "context_as_of": as_of,
        "context_version": context_version,
        "estimated_tokens": estimate_tokens(context_text),
    }
