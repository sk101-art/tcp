"""Laptop 2 Unified RL Decision & Feedback Agent (Shadow/Execution Mode)."""
from __future__ import annotations

import hashlib
import json
from typing import Any

from shared.event_envelope import EventEnvelope, build_event_envelope
from shared.subjects import AUTOSRE_RL_DECISION, AUTOSRE_RL_FEEDBACK

FEATURE_SCHEMA_VERSION = "features-v3"
POLICY_VERSION = "policy-v1"
REWARD_SCHEMA_VERSION = "reward-v1"
ROLE = "DECISION_EXECUTOR"
OPERATING_MODE = "SHADOW"

KNOWN_ACTION_VOCABULARY = [
    "RESTART_POD",
    "SCALE_UP_REPLICAS",
    "FLUSH_CACHE",
    "FLUSH_THREAD_POOL",
    "FAILOVER_DB_REPLICA",
    "DATABASE_TUNE",
    "NO_ACTION",
]

CAPABILITY_MAPPING = {
    "RESTART_POD": "kubernetes.pod.restart",
    "SCALE_UP_REPLICAS": "kubernetes.scale",
    "FLUSH_CACHE": "redis.flush.cache",
    "FLUSH_THREAD_POOL": "service.threadpool.flush",
    "FAILOVER_DB_REPLICA": "postgres.failover",
    "DATABASE_TUNE": "postgres.setting.update",
    "NO_ACTION": None,
}


class Laptop2RLDecisionAgent:
    """Unified Laptop 2 RL Agent for decision generation and reward feedback calculation."""

    def __init__(self, policy_version: str = POLICY_VERSION):
        self.policy_version = policy_version

    def evaluate_decision(
        self,
        incident_ready_payload: dict[str, Any],
        phase3_summary: dict[str, Any],
    ) -> dict[str, Any]:
        p1 = incident_ready_payload.get("phase1_summary", {})
        p2 = incident_ready_payload.get("phase2_summary", {})
        l1_advisory = incident_ready_payload.get("laptop1_rl_advisory", {})

        features = {
            "anomaly_severity": p1.get("severity", "UNKNOWN"),
            "detection_confidence": p1.get("detection_confidence", 0.0),
            "target_service": p1.get("detected_service", "unknown"),
            "risk_class": p2.get("risk_class", "UNKNOWN"),
            "phase2_confidence": p2.get("confidence", 0.0),
            "phase3_confidence": phase3_summary.get("confidence_score", 0.90),
            "safety_status": phase3_summary.get("safety_status", "SAFE"),
        }
        feature_hash = hashlib.sha256(json.dumps(features, sort_keys=True).encode("utf-8")).hexdigest()

        # Policy decision aligns with Laptop 1 advisory or Phase 3 decision
        policy_action = l1_advisory.get("policy_action") or l1_advisory.get("advisory_decision") or "DATABASE_TUNE"
        if policy_action not in KNOWN_ACTION_VOCABULARY:
            policy_action = "DATABASE_TUNE"

        execution_capability = CAPABILITY_MAPPING.get(policy_action, "postgres.setting.update")

        return {
            "role": ROLE,
            "operating_mode": OPERATING_MODE,
            "feature_schema_version": FEATURE_SCHEMA_VERSION,
            "policy_version": self.policy_version,
            "reward_schema_version": REWARD_SCHEMA_VERSION,
            "policy_action": policy_action,
            "execution_capability": execution_capability,
            "decision_confidence": float(phase3_summary.get("confidence_score", 0.94)),
            "feature_hash": feature_hash,
            "feature_vector": features,
            "action_vocabulary": KNOWN_ACTION_VOCABULARY,
        }

    def calculate_feedback(
        self,
        decision_payload: dict[str, Any],
        phase4_summary: dict[str, Any],
    ) -> dict[str, Any]:
        """Compute RL reward signal based on Phase 4 attestation, execution, and verification."""
        exec_status = phase4_summary.get("execution_status", "SUCCESS")
        verif_status = phase4_summary.get("verification_status", "VERIFIED")
        rollback = phase4_summary.get("rollback_status", "NOT_REQUIRED")

        if exec_status == "SUCCESS" and verif_status == "VERIFIED":
            reward = 1.0
            outcome_status = "OPTIMAL_RECOVERY"
        elif exec_status == "SUCCESS" and verif_status != "VERIFIED":
            reward = 0.2
            outcome_status = "PARTIAL_RECOVERY"
        else:
            reward = -1.0
            outcome_status = "EXECUTION_FAILED"

        return {
            "reward_schema_version": REWARD_SCHEMA_VERSION,
            "policy_version": self.policy_version,
            "reward": reward,
            "outcome_status": outcome_status,
            "execution_status": exec_status,
            "verification_status": verif_status,
            "rollback_status": rollback,
            "feedback_hash": hashlib.sha256(json.dumps(phase4_summary, sort_keys=True).encode("utf-8")).hexdigest(),
        }
