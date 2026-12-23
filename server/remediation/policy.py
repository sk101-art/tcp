"""WP4 policy gate: classifies remediations as AUTO, NEEDS_APPROVAL, or BLOCKED."""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional

import yaml

from server.remediation.audit import RemediationAuditStore, publish_envelope
from server.remediation.live_executor import plan_from_result
from shared.subjects import AUTOSRE_POLICY_DECISION

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_POLICY_PATH = PROJECT_ROOT / "config" / "policy.yaml"

DECISION_AUTO = "AUTO"
DECISION_NEEDS_APPROVAL = "NEEDS_APPROVAL"
DECISION_BLOCKED = "BLOCKED"

VERIFIED_SHADOW_STATUSES = {"VERIFIED", "PASSED", "SUCCESS"}


def load_policy_config(path: Optional[Path] = None) -> Dict[str, Any]:
    """Load policy YAML configuration with safe defaults."""
    cfg_path = Path(path) if path else DEFAULT_POLICY_PATH
    if not cfg_path.is_file():
        return {}
    with cfg_path.open("r", encoding="utf-8") as fh:
        data = yaml.safe_load(fh) or {}
    return data if isinstance(data, dict) else {}


def _normalize_confidence(raw_conf: Any) -> float:
    """Normalize confidence to a 0-100 scale."""
    if raw_conf is None:
        return 0.0
    try:
        val = float(raw_conf)
    except (TypeError, ValueError):
        return 0.0
    if 0.0 <= val <= 1.0:
        return val * 100.0
    return val


@dataclass
class PolicyDecision:
    decision: str
    reasons: List[str]
    action_id: str
    incident_id: str = ""
    correlation_id: str = ""
    tier: str = ""
    confidence: float = 0.0
    shadow_status: str = ""
    veto: bool = False
    allowlisted: bool = False
    plan: List[Dict[str, Any]] = field(default_factory=list)
    rl_advisory: Optional[Dict[str, Any]] = None
    approval_status: str = "PENDING"

    def to_dict(self) -> Dict[str, Any]:
        return {
            "decision": self.decision,
            "reasons": list(self.reasons),
            "action_id": self.action_id,
            "incident_id": self.incident_id,
            "correlation_id": self.correlation_id,
            "tier": self.tier,
            "confidence": self.confidence,
            "shadow_status": self.shadow_status,
            "veto": self.veto,
            "allowlisted": self.allowlisted,
            "plan": list(self.plan),
            "rl_advisory": self.rl_advisory,
            "approval_status": self.approval_status,
        }


def _extract_policy_inputs(result: Dict[str, Any]) -> Dict[str, Any]:
    phase3 = result.get("phase_3") or result.get("phase3") or result.get("phase3_decision") or {}
    if not isinstance(phase3, dict):
        phase3 = {}
    phase4 = result.get("phase_4") or result.get("phase4") or {}
    if not isinstance(phase4, dict):
        phase4 = {}
    final_summary = result.get("final_summary") or {}
    if not isinstance(final_summary, dict):
        final_summary = {}

    veto = bool(
        result.get("veto")
        or result.get("safety_violation")
        or phase3.get("veto")
        or phase3.get("safety_violation")
        or str(phase3.get("safety_status") or "").upper() == "SAFETY_VIOLATION"
        or (phase3.get("safety") or {}).get("veto_applied")
        or final_summary.get("safety_violation")
    )
    blocked_command = (
        result.get("blocked_command")
        or phase3.get("blocked_command")
        or (phase3.get("safety") or {}).get("blocked_command")
    )
    veto_layer = (
        result.get("veto_layer")
        or phase3.get("veto_layer")
        or (phase3.get("safety") or {}).get("veto_layer")
        or "defensive_shell"
    )

    shadow_status = str(
        result.get("shadow_status")
        or phase4.get("attestation_status")
        or (phase4.get("attestation") or {}).get("status")
        or (phase4.get("verification") or {}).get("status")
        or (result.get("verification") or {}).get("status")
        or phase4.get("status")
        or ""
    ).upper()

    tier = str(
        result.get("tier")
        or result.get("execution_tier")
        or phase3.get("execution_tier")
        or phase3.get("tier")
        or final_summary.get("execution_tier")
        or ""
    ).upper()

    raw_conf = (
        result.get("confidence")
        if result.get("confidence") is not None
        else (
            phase3.get("confidence_score")
            if phase3.get("confidence_score") is not None
            else (phase3.get("winning_proposal") or {}).get("confidence")
        )
    )
    if isinstance(raw_conf, dict):
        raw_conf = raw_conf.get("final_confidence") or raw_conf.get("score")

    verification_status = str(
        result.get("verification_status")
        or phase4.get("verification_status")
        or (phase4.get("verification") or {}).get("status")
        or (result.get("verification") or {}).get("status")
        or ""
    ).upper()

    return {
        "veto": veto,
        "blocked_command": blocked_command,
        "veto_layer": veto_layer,
        "shadow_status": shadow_status,
        "verification_status": verification_status,
        "tier": tier,
        "confidence": _normalize_confidence(raw_conf),
        "rl_advisory": result.get("rl_advisory") or result.get("rl2_advisory"),
    }


def evaluate_policy(
    result: Dict[str, Any],
    *,
    chaos_context: Optional[Dict[str, Any]] = None,
    config: Optional[Dict[str, Any]] = None,
    action_id: Optional[str] = None,
) -> PolicyDecision:
    """
    Evaluate WP4 execution policy from a Phase 3/4 result.

    Rules:
    - Veto or Shadow attestation/verification failure -> BLOCKED.
    - TIER_1 with confidence >= 85, no veto, Shadow VERIFIED, and fully allowlist-mapped -> AUTO.
    - Otherwise -> NEEDS_APPROVAL.
    - RL advisory is recorded for auditability only and NEVER changes `decision`.
    """
    cfg = config if config is not None else load_policy_config()
    auto_cfg = cfg.get("auto_execute", {})
    min_confidence = float(auto_cfg.get("min_confidence", 85.0))

    inputs = _extract_policy_inputs(result)
    plan = plan_from_result(result, chaos_context=chaos_context, config=cfg)
    has_manual = any(step.get("type") == "manual_step" for step in plan)
    has_executable = any(step.get("type") != "manual_step" for step in plan)
    allowlisted = bool(has_executable and not has_manual)

    reasons: List[str] = []
    shadow_not_applicable = (
        inputs["shadow_status"] in ("NOT_APPLICABLE", "NOT_RUN", "UNAVAILABLE")
        or inputs.get("verification_status") in ("NOT_APPLICABLE", "NOT_RUN", "UNAVAILABLE")
    )
    shadow_failed = (
        inputs["shadow_status"] in ("FAILED", "ATTESTATION_FAILED", "VERIFICATION_FAILED", "ERROR")
        or inputs.get("verification_status") in ("FAILED", "ERROR")
    )
    shadow_ok = (inputs["shadow_status"] in VERIFIED_SHADOW_STATUSES) and not shadow_not_applicable and not shadow_failed
    is_tier_1 = inputs["tier"] in ("TIER_1", "TIER_1_AUTONOMOUS_EXECUTION")

    # Build provenance summary ("AI-proposed: X; fault rollback: Y") and check diagnosis mismatch
    ai_steps = [s for s in plan if not (chaos_context and s.get("type") == "recover_chaos")]
    chaos_steps = [s for s in plan if chaos_context and s.get("type") == "recover_chaos"]
    ai_desc = ", ".join(
        f"{s.get('type')}({s.get('target', 'unknown')})" for s in ai_steps
    ) or "none"
    chaos_desc = ", ".join(
        f"{s.get('fault_name')}({s.get('target', 'unknown')})" for s in chaos_steps
    ) or "none"
    reasons.append(f"AI-proposed: {ai_desc}; fault rollback: {chaos_desc}")

    diagnosis_mismatch = False
    if chaos_context and chaos_context.get("target") and ai_steps:
        aliases = {str(k).lower(): str(v).lower() for k, v in (cfg.get("target_aliases") or {}).items()}
        raw_chaos_t = str(chaos_context["target"]).strip().lower()
        chaos_target = aliases.get(raw_chaos_t, raw_chaos_t)
        ai_targets = {str(s.get("target")).strip().lower() for s in ai_steps if s.get("target")}
        if ai_targets and chaos_target not in ai_targets:
            diagnosis_mismatch = True
            reasons.append(
                f"AI diagnosis mismatch: fault on {chaos_target}, AI proposed {', '.join(sorted(ai_targets))}"
            )

    if inputs["veto"]:
        decision = DECISION_BLOCKED
        approval_status = "BLOCKED"
        if inputs.get("blocked_command"):
            reasons.append(f"VETO: {inputs['blocked_command']} ({inputs.get('veto_layer') or 'defensive_shell'})")
        else:
            reasons.append("Safety veto active")
    elif shadow_failed or (not shadow_ok and not shadow_not_applicable):
        decision = DECISION_BLOCKED
        approval_status = "BLOCKED"
        reasons.append(
            f"Shadow verification not verified (status={inputs['shadow_status'] or 'MISSING'})"
        )
    elif shadow_not_applicable:
        decision = DECISION_NEEDS_APPROVAL
        approval_status = "PENDING_APPROVAL"
        if inputs["shadow_status"] == "NOT_RUN":
            reasons.append("Shadow verification NOT_RUN; requires operator approval")
        else:
            reasons.append("Shadow verification NOT_APPLICABLE (fault not reproduced in shadow)")
    elif diagnosis_mismatch:
        decision = DECISION_NEEDS_APPROVAL
        approval_status = "PENDING_APPROVAL"
    elif is_tier_1 and inputs["confidence"] >= min_confidence and allowlisted:
        decision = DECISION_AUTO
        approval_status = "AUTO_APPROVED"
        reasons.append(
            f"TIER_1 confidence {inputs['confidence']:.1f} >= {min_confidence:.1f}, "
            "no veto, Shadow VERIFIED, plan allowlisted"
        )
    else:
        decision = DECISION_NEEDS_APPROVAL
        approval_status = "PENDING_APPROVAL"
        if not is_tier_1:
            reasons.append(f"Execution tier '{inputs['tier'] or 'UNKNOWN'}' requires operator approval")
        if inputs["confidence"] < min_confidence:
            reasons.append(
                f"Confidence {inputs['confidence']:.1f} below auto-execute threshold {min_confidence:.1f}"
            )
        if not allowlisted:
            reasons.append("Plan contains unmapped/manual steps or no allowlisted action")

    return PolicyDecision(
        decision=decision,
        reasons=reasons,
        action_id=action_id or f"act_{uuid.uuid4().hex[:12]}",
        incident_id=str(result.get("incident_id") or ""),
        correlation_id=str(result.get("correlation_id") or ""),
        tier=inputs["tier"],
        confidence=round(inputs["confidence"], 2),
        shadow_status=inputs["shadow_status"],
        veto=inputs["veto"],
        allowlisted=allowlisted,
        plan=plan,
        rl_advisory=inputs["rl_advisory"],
        approval_status=approval_status,
    )


async def publish_policy_decision(
    decision: PolicyDecision,
    *,
    publisher: Any = None,
    audit_store: Optional[RemediationAuditStore] = None,
    run_id: Optional[str] = None,
    root_event_id: Optional[str] = None,
    parent_event_id: Optional[str] = None,
) -> None:
    """Record policy decision to audit store and publish autosre.policy.decision.v1."""
    payload = decision.to_dict()
    if audit_store is not None:
        audit_store.record(
            event_type=AUTOSRE_POLICY_DECISION,
            correlation_id=decision.correlation_id or None,
            action_id=decision.action_id,
            payload=payload,
            run_id=run_id,
        )
    if publisher is not None:
        from shared.event_envelope import build_event_envelope

        envelope = build_event_envelope(
            event_type=AUTOSRE_POLICY_DECISION,
            root_event_id=root_event_id or f"evt_{uuid.uuid4().hex}",
            parent_event_id=parent_event_id,
            correlation_id=decision.correlation_id or f"corr_{uuid.uuid4().hex}",
            incident_id=decision.incident_id or "unknown",
            phase="REMEDIATION",
            component="policy_gate",
            status=decision.decision,
            payload=payload,
            engine="laptop1",
        )
        await publish_envelope(publisher, AUTOSRE_POLICY_DECISION, envelope)
