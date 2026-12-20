"""Unit tests for Laptop 1 Event-Driven Pipeline Architecture & Shared Contracts."""
from __future__ import annotations

import json
import pytest
from shared.event_envelope import EventEnvelope, build_event_envelope
from shared.event_publisher import EventPublisher
from shared.subjects import (
    ALL_SUBJECTS,
    AUTOSRE_INCIDENT_READY,
    AUTOSRE_PHASE1_COMPLETED,
    AUTOSRE_PHASE1_STARTED,
    AUTOSRE_PHASE2_ANALYSIS,
    AUTOSRE_PHASE2_COMPLETED,
    AUTOSRE_PHASE2_STARTED,
    AUTOSRE_PHASE34_COMPLETED,
    AUTOSRE_PIPELINE_FAILED,
    AUTOSRE_RL_ADVISORY,
    AUTOSRE_TELEMETRY_LOGS,
    AUTOSRE_TELEMETRY_METRICS,
)
from shared.telemetry import TelemetryLogger, sanitize_value
from laptop1.rl_advisor import (
    FEATURE_SCHEMA_VERSION,
    KNOWN_ACTION_VOCABULARY,
    OPERATING_MODE,
    POLICY_VERSION,
    REWARD_SCHEMA_VERSION,
    ROLE,
    Laptop1RLAdvisor,
    build_rl_advisory_event,
)


def test_subject_definitions():
    """Verify all subjects are defined and unique."""
    assert len(ALL_SUBJECTS) == 30
    assert len(set(ALL_SUBJECTS)) == 30
    assert AUTOSRE_PIPELINE_FAILED == "autosre.pipeline.failed.v1"
    assert AUTOSRE_RL_ADVISORY == "autosre.rl.laptop1.advisory.v1"
    assert AUTOSRE_INCIDENT_READY == "autosre.incident.ready.v1"
    assert AUTOSRE_PHASE34_COMPLETED == "autosre.phase34.completed.v1"


def test_secret_sanitization():
    """Verify secret sanitizer strips tokens, passwords, keys, and authorization headers."""
    raw_data = {
        "password": "super_secret_password_123",
        "api_key": "sk_live_abcdef123456",
        "message": "User login failed with pwd='my_secret_pwd'",
        "safe_field": "order-service_51",
    }
    sanitized = sanitize_value(raw_data)
    assert sanitized["password"] == "[REDACTED]"
    assert sanitized["api_key"] == "[REDACTED]"
    assert sanitized["safe_field"] == "order-service_51"
    assert "super_secret_password_123" not in json.dumps(sanitized)


def test_event_envelope_construction():
    """Verify build_event_envelope constructs valid dataclasses with integrity hashes."""
    payload = {"detected_service": "order-service", "anomaly": "high_error_rate"}
    env = build_event_envelope(
        event_type=AUTOSRE_PHASE1_COMPLETED,
        incident_id="order-service_51",
        phase="phase1",
        component="phase1_processor",
        payload=payload,
        correlation_id="corr_test_123",
    )
    assert isinstance(env, EventEnvelope)
    assert env.incident_id == "order-service_51"
    assert env.event_type == AUTOSRE_PHASE1_COMPLETED
    assert env.correlation_id == "corr_test_123"
    assert env.integrity["payload_sha256"] != ""
    assert env.integrity["sanitized"] is True


def test_rl_advisor_constants_and_evaluation():
    """Verify RL Pre-Advisor locks required constants and outputs shadow-mode advisory."""
    advisor = Laptop1RLAdvisor()
    p1 = {"severity": "HIGH", "detected_service": "order-service"}
    p2 = {"risk_class": "HIGH", "selected_diagnosis": "Database thread exhaustion", "recommended_action_class": "RESTART_POD"}

    adv = advisor.evaluate(p1, p2)
    assert adv["role"] == ROLE == "PRE_DECISION"
    assert adv["operating_mode"] == OPERATING_MODE == "SHADOW"
    assert adv["feature_schema_version"] == FEATURE_SCHEMA_VERSION == "features-v3"
    assert adv["policy_version"] == POLICY_VERSION == "policy-v1"
    assert adv["reward_schema_version"] == REWARD_SCHEMA_VERSION == "reward-v1"
    assert adv["advisory_decision"] == "RESTART_POD"
    assert adv["advisory_decision"] in KNOWN_ACTION_VOCABULARY


def test_ordered_lineage_chaining():
    """Verify exact parent-chain lineage across 7 ordered lifecycle events."""
    incident_id = "order-service_51"
    corr_id = "corr_chain_test"

    # Step 1: phase1.started
    e1 = build_event_envelope(
        event_type=AUTOSRE_PHASE1_STARTED,
        incident_id=incident_id,
        phase="phase1",
        component="phase1_processor",
        payload={"status": "STARTED"},
        correlation_id=corr_id,
    )
    root_id = e1.root_event_id
    assert e1.parent_event_id is None
    assert e1.root_event_id == e1.event_id

    # Step 2: phase1.completed
    e2 = build_event_envelope(
        event_type=AUTOSRE_PHASE1_COMPLETED,
        incident_id=incident_id,
        phase="phase1",
        component="phase1_processor",
        payload={"detected_service": "order-service"},
        correlation_id=corr_id,
        root_event_id=root_id,
        parent_event_id=e1.event_id,
    )
    assert e2.root_event_id == root_id
    assert e2.parent_event_id == e1.event_id

    # Step 3: phase2.started
    e3 = build_event_envelope(
        event_type=AUTOSRE_PHASE2_STARTED,
        incident_id=incident_id,
        phase="phase2",
        component="phase2_lifecycle",
        payload={"status": "STARTED"},
        correlation_id=corr_id,
        root_event_id=root_id,
        parent_event_id=e2.event_id,
    )
    assert e3.root_event_id == root_id
    assert e3.parent_event_id == e2.event_id

    # Step 4: phase2.analysis
    e4 = build_event_envelope(
        event_type=AUTOSRE_PHASE2_ANALYSIS,
        incident_id=incident_id,
        phase="phase2",
        component="phase2_lifecycle",
        payload={"candidates": ["db_starvation"]},
        correlation_id=corr_id,
        root_event_id=root_id,
        parent_event_id=e3.event_id,
    )
    assert e4.root_event_id == root_id
    assert e4.parent_event_id == e3.event_id

    # Step 5: phase2.completed
    e5 = build_event_envelope(
        event_type=AUTOSRE_PHASE2_COMPLETED,
        incident_id=incident_id,
        phase="phase2",
        component="phase2_lifecycle",
        payload={"selected_diagnosis": "db_starvation"},
        correlation_id=corr_id,
        root_event_id=root_id,
        parent_event_id=e4.event_id,
    )
    assert e5.root_event_id == root_id
    assert e5.parent_event_id == e4.event_id

    # Step 6: rl.laptop1.advisory
    e6 = build_event_envelope(
        event_type=AUTOSRE_RL_ADVISORY,
        incident_id=incident_id,
        phase="phase2_rl_advisory",
        component="rl_advisor",
        payload={"advisory_decision": "RESTART_POD"},
        correlation_id=corr_id,
        root_event_id=root_id,
        parent_event_id=e5.event_id,
    )
    assert e6.root_event_id == root_id
    assert e6.parent_event_id == e5.event_id

    # Step 7: incident.ready
    e7 = build_event_envelope(
        event_type=AUTOSRE_INCIDENT_READY,
        incident_id=incident_id,
        phase="laptop1_handoff",
        component="laptop1_publisher",
        payload={"phase1": e2.payload, "phase2": e5.payload, "rl": e6.payload},
        correlation_id=corr_id,
        root_event_id=root_id,
        parent_event_id=e6.event_id,
    )
    assert e7.root_event_id == root_id
    assert e7.parent_event_id == e6.event_id
    assert e7.correlation_id == corr_id
    assert e7.incident_id == incident_id


def test_failure_event_construction():
    """Verify pipeline failure event adopts AUTOSRE_PIPELINE_FAILED subject and status='FAILED'."""
    fail_env = build_event_envelope(
        event_type=AUTOSRE_PIPELINE_FAILED,
        incident_id="order-service_51",
        phase="phase1",
        component="phase1_processor",
        payload={"error_code": "DB_CONNECT_TIMEOUT", "sanitized_message": "Connection to host timed out"},
        status="FAILED",
    )
    assert fail_env.event_type == AUTOSRE_PIPELINE_FAILED
    assert fail_env.status == "FAILED"
    assert fail_env.payload["error_code"] == "DB_CONNECT_TIMEOUT"
