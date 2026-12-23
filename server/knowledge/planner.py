"""Deterministic intent, tense, entity, and depth planner for Auto-SRE Copilot."""
from __future__ import annotations

import re
from typing import Any, Dict, List, Optional

SERVICES = (
    "order-service",
    "payment-service",
    "api-gateway",
    "auth-service",
    "postgres-db",
    "redis",
    "rabbitmq",
)

_PAST_CUES = ("did", "was", "were", "last run", "previous", "approved", "why did", "what happened", "earlier", "before", "that run", "this run")
_PRESENT_CUES = ("right now", "currently", "at the moment", "live")
_FOLLOWUP_PRONOUNS = ("if thats the case", "if that's the case", "that", "it", "this run", "that run")


def normalize_message(text: str) -> str:
    s = re.sub(r"\s+", " ", (text or "").strip().lower())
    s = s.replace("order service", "order-service").replace("payment service", "payment-service")
    s = s.replace("api gateway", "api-gateway").replace("auth service", "auth-service")
    return s


def detect_tense(norm: str) -> str:
    if any(c in norm for c in _PRESENT_CUES):
        return "present"
    if any(re.search(rf"\b{re.escape(c)}\b", norm) for c in _PAST_CUES):
        return "past"
    return "unknown"


def classify_intent(norm: str, last_intent: Optional[str] = None) -> str:
    stripped = norm.strip("?!. ")
    if stripped in ("hi", "hey", "hello", "yo", "sup", "who are you", "what is your name", "whats your name", "what's your name"):
        return "identity_smalltalk"
    if any(p in norm for p in ("what's your name", "whats your name", "who are you")) and len(norm) <= 45:
        return "identity_smalltalk"
    if re.match(r"^(hi|hello|hey)\b", norm) and len(norm) <= 20:
        return "identity_smalltalk"

    tense = detect_tense(norm)

    if any(k in norm for k in ("low confidence", "high confidence", "given low confidence", "why confidence", "confidence score", "why only")) or (
        "confidence" in norm and any(w in norm for w in ("why", "low", "pull", "score", "given"))
    ):
        return "explain_confidence"

    if any(k in norm for k in ("show me the logs", "show logs", "show proof", "prove it", "give me a report", "show evidence", "evidence", "raw log", "exact log", "show the logs")):
        return "evidence_request"

    if any(k in norm for k in ("safe to approve", "is it safe", "should i approve", "veto", "dangerous", "blocked")):
        return "safety_check"

    if any(k in norm for k in ("why did", "did the agent approve", "did it approve", "choose this fix", "why this fix", "explain decision")) or (
        "approve" in norm and tense == "past"
    ):
        return "explain_decision"

    if any(k in norm for k in ("did it cost", "incident cost", "cost of", "how much did", "business impact", "burn rate", "money lost", "savings")):
        return "impact_cost"

    if any(k in norm for k in ("summarize", "summary", "last run", "what happened", "walk me through", "walkthrough")):
        return "run_summary"
    if any(k in norm for k in ("compare", "vs ")):
        return "compare_runs"
    if any(k in norm for k in ("before", "previous", "history", "ever happened", "past runs")):
        return "history_lookup"
    if any(k in norm for k in ("skill", "learned", "reuse")):
        return "skill_query"
    if any(k in norm for k in ("how does", "what is auto-sre", "how do you work")):
        return "howto_explain_system"
    if any(k in norm for k in ("failing", "right now", "status", "health", "cpu", "memory", "up", "down", "going on")):
        return "status_now"
    if any(k in norm for k in ("weather", "recipe", "joke", "movie", "cricket", "football")):
        return "out_of_scope"

    # Short follow-up "why" without explicit subject
    if stripped in ("why", "why?", "how come", "explain"):
        return last_intent or "explain_decision"

    return "status_now"


def extract_entities(
    norm: str,
    explicit_run_id: Optional[str] = None,
    focus_run_id: Optional[str] = None,
) -> Dict[str, Any]:
    run_match = re.search(r"\b(run-[a-z0-9-]+|golden-s[123])\b", norm)
    has_pronoun = any(p in norm for p in _FOLLOWUP_PRONOUNS) or norm.strip("?!. ") in ("why", "explain")
    run_id = explicit_run_id or (run_match.group(1) if run_match else (focus_run_id if has_pronoun else None))

    sc_match = re.search(r"\b(s[123])\b", norm)
    scenario_id = sc_match.group(1) if sc_match else None

    services = [svc for svc in SERVICES if svc in norm]
    unknown_svc_match = re.search(r"\b([a-z]+-[a-z]+-\d+)\b", norm)
    unknown_service = unknown_svc_match.group(1) if unknown_svc_match and unknown_svc_match.group(1) not in SERVICES else None

    wants_last_run = any(k in norm for k in ("last run", "latest run", "previous run", "last incident"))
    wants_proof = any(k in norm for k in ("prove it", "show proof", "show evidence", "give me a report", "evidence", "raw log", "exact log"))
    wants_walkthrough = any(k in norm for k in ("walk me through", "walkthrough", "step by step", "steps"))
    return {
        "run_id": run_id,
        "scenario_id": scenario_id,
        "services": services,
        "unknown_service": unknown_service,
        "wants_last_run": wants_last_run,
        "wants_proof": wants_proof,
        "wants_walkthrough": wants_walkthrough,
    }


def select_depth(norm: str, intent: str, forced_depth: Any = "auto") -> int:
    if forced_depth in (1, 2, 3, "1", "2", "3"):
        return int(forced_depth)
    if intent == "evidence_request" or any(k in norm for k in ("log", "proof", "evidence", "exact", "command")):
        return 3
    if intent in ("explain_decision", "explain_confidence", "safety_check") or any(k in norm for k in ("why", "which", "what exactly", "detail")):
        return 2
    return 1


def plan_query(
    message: str,
    depth: Any = "auto",
    run_id: Optional[str] = None,
    session: Optional[Any] = None,
) -> Dict[str, Any]:
    norm = normalize_message(message)
    last_intent = getattr(session, "last_intent", None) if session else None
    focus_run_id = getattr(session, "focus_run_id", None) if session else None
    intent = classify_intent(norm, last_intent=last_intent)
    entities = extract_entities(norm, explicit_run_id=run_id, focus_run_id=focus_run_id)
    chosen_depth = select_depth(norm, intent, forced_depth=depth)
    return {
        "normalized": norm,
        "intent": intent,
        "tense": detect_tense(norm),
        "entities": entities,
        "depth": chosen_depth,
    }
