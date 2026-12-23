"""Mechanical sufficiency gate for Auto-SRE Copilot (no unnecessary INSUFFICIENT walls)."""
from __future__ import annotations

from typing import Any, Dict, List, Optional


def check_sufficiency(
    plan: Dict[str, Any],
    run_record: Optional[Dict[str, Any]],
    timeline: List[Dict[str, Any]],
    evidence: List[Dict[str, Any]],
    snapshot: Optional[Dict[str, Any]],
    active_run: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    """Return SUFFICIENT | PARTIAL | INSUFFICIENT with exact missing slots."""
    intent = plan["intent"]
    entities = plan["entities"]

    if intent in ("identity_smalltalk", "out_of_scope", "howto_explain_system"):
        return {"status": "SUFFICIENT", "missing": [], "fresh": True}

    if entities.get("unknown_service"):
        return {
            "status": "INSUFFICIENT",
            "missing": [f"telemetry for {entities['unknown_service']}"],
            "fresh": True,
        }

    if intent == "safety_check":
        target = active_run if (active_run and active_run.get("run_id") and active_run.get("state") not in (None, "IDLE", "STOPPED")) else None
        if not target and run_record:
            # Answer about the focused/latest run if no live run is at the gate (plan §3.2/§3.3)
            target = run_record
        if not target:
            return {
                "status": "INSUFFICIENT",
                "missing": ["active run at policy/approval gate", "policy decision", "shadow verdict"],
                "fresh": True,
            }
        missing: List[str] = []
        action = (target.get("latest_action") or {}) if isinstance(target, dict) else {}
        dec = action.get("decision") or {}
        if not dec and not (run_record or {}).get("policy_decision"):
            missing.append("policy decision")
        if missing:
            return {"status": "PARTIAL", "missing": missing, "fresh": True}
        return {"status": "SUFFICIENT", "missing": [], "fresh": True}

    if intent == "explain_confidence":
        if not run_record:
            return {
                "status": "INSUFFICIENT",
                "missing": ["stored run record"],
                "fresh": True,
            }
        has_breakdown = bool(run_record.get("score_breakdown_json"))
        if not has_breakdown:
            return {
                "status": "PARTIAL",
                "missing": ["per-component debate score breakdown"],
                "fresh": True,
            }
        return {"status": "SUFFICIENT", "missing": [], "fresh": True}

    if intent == "impact_cost":
        target = run_record
        if not target:
            return {
                "status": "INSUFFICIENT",
                "missing": ["stored run record"],
                "fresh": True,
            }
        return {"status": "SUFFICIENT", "missing": [], "fresh": True}

    if intent in ("run_summary", "explain_decision", "history_lookup"):
        if not run_record:
            return {
                "status": "INSUFFICIENT",
                "missing": ["stored run record", "timeline steps"],
                "fresh": True,
            }
        missing = []
        if not timeline:
            missing.append("timeline steps")
        if not evidence:
            missing.append("evidence records")
        return {
            "status": "PARTIAL" if missing else "SUFFICIENT",
            "missing": missing,
            "fresh": True,
        }

    if intent == "evidence_request":
        if not evidence:
            return {
                "status": "INSUFFICIENT",
                "missing": ["L3 evidence records"],
                "fresh": True,
            }
        return {"status": "SUFFICIENT", "missing": [], "fresh": True}

    if intent == "status_now":
        containers = (snapshot or {}).get("containers") or []
        if not containers:
            return {
                "status": "INSUFFICIENT",
                "missing": ["live container health snapshot"],
                "fresh": False,
            }
        stale = bool((((snapshot or {}).get("sources") or {}).get("docker_stats") or {}).get("stale"))
        return {
            "status": "PARTIAL" if stale else "SUFFICIENT",
            "missing": ["fresh docker_stats (<15s)"] if stale else [],
            "fresh": not stale,
        }

    return {"status": "SUFFICIENT", "missing": [], "fresh": True}
