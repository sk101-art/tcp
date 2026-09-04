"""Unit tests for Laptop 2 Event-Driven Pipeline Architecture & Unified RL Decision Agent."""
from __future__ import annotations

import json
import pytest
from laptop2.rl_decision import (
    FEATURE_SCHEMA_VERSION,
    KNOWN_ACTION_VOCABULARY,
    OPERATING_MODE,
    POLICY_VERSION,
    REWARD_SCHEMA_VERSION,
    ROLE,
    Laptop2RLDecisionAgent,
)
from shared.subjects import (
    AUTOSRE_PHASE34_COMPLETED,
    AUTOSRE_PHASE3_COMPLETED,
    AUTOSRE_PHASE3_STARTED,
    AUTOSRE_PHASE4_COMPLETED,
    AUTOSRE_PHASE4_EXECUTION,
    AUTOSRE_PHASE4_STARTED,
    AUTOSRE_RL_DECISION,
    AUTOSRE_RL_FEEDBACK,
)


def test_laptop2_rl_decision_constants_and_evaluation():
    agent = Laptop2RLDecisionAgent()
    p1_p2_handoff = {
        "phase1_summary": {"detected_service": "order-service", "severity": "LOW"},
        "phase2_summary": {"selected_diagnosis": "Database connection pool starvation"},
        "laptop1_rl_advisory": {
            "policy_action": "DATABASE_TUNE",
            "execution_capability": "postgres.setting.update",
        },
    }
    p3_summary = {
        "status": "COMPLETED",
        "confidence_score": 0.94,
        "safety_status": "PASSED_ALL_GUARDRAILS",
    }

    decision = agent.evaluate_decision(p1_p2_handoff, p3_summary)
    assert decision["role"] == ROLE == "DECISION_EXECUTOR"
    assert decision["operating_mode"] == OPERATING_MODE == "SHADOW"
    assert decision["feature_schema_version"] == FEATURE_SCHEMA_VERSION == "features-v3"
    assert decision["policy_version"] == POLICY_VERSION == "policy-v1"
    assert decision["reward_schema_version"] == REWARD_SCHEMA_VERSION == "reward-v1"
    assert decision["policy_action"] == "DATABASE_TUNE"
    assert decision["execution_capability"] == "postgres.setting.update"
    assert decision["policy_action"] in KNOWN_ACTION_VOCABULARY


def test_laptop2_rl_feedback_reward_calculation():
    agent = Laptop2RLDecisionAgent()
    decision_payload = {"policy_action": "DATABASE_TUNE", "operating_mode": "SHADOW"}
    p4_summary = {
        "execution_status": "SUCCESS",
        "verification_status": "VERIFIED",
        "rollback_status": "NOT_REQUIRED",
    }

    fb = agent.calculate_feedback(decision_payload, p4_summary)
    assert fb["reward"] == 1.0
    assert fb["outcome_status"] == "OPTIMAL_RECOVERY"
    assert fb["reward_schema_version"] == REWARD_SCHEMA_VERSION == "reward-v1"
