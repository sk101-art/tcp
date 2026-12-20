"""NATS Subject definitions for Auto-SRE Laptop 1 and Laptop 2 cross-laptop transport."""
from __future__ import annotations

# Laptop 1 subjects
AUTOSRE_PHASE1_STARTED = "autosre.phase1.started.v1"
AUTOSRE_PHASE1_COMPLETED = "autosre.phase1.completed.v1"
AUTOSRE_PHASE2_STARTED = "autosre.phase2.started.v1"
AUTOSRE_PHASE2_ANALYSIS = "autosre.phase2.analysis.v1"
AUTOSRE_PHASE2_COMPLETED = "autosre.phase2.completed.v1"
AUTOSRE_RL_ADVISORY = "autosre.rl.laptop1.advisory.v1"
AUTOSRE_INCIDENT_READY = "autosre.incident.ready.v1"

# Laptop 2 subjects & system heartbeat
AUTOSRE_LAPTOP2_HEARTBEAT = "autosre.system.laptop2.heartbeat.v1"
AUTOSRE_TRANSPORT_RECEIVED = "autosre.transport.received.v1"
AUTOSRE_PHASE3_STARTED = "autosre.phase3.started.v1"
AUTOSRE_PHASE3_DEBATE = "autosre.phase3.debate.v1"
AUTOSRE_PHASE3_DEBATE_TURN = "autosre.phase3.debate.turn.v1"
AUTOSRE_PHASE3_COMPLETED = "autosre.phase3.completed.v1"
AUTOSRE_RL_DECISION = "autosre.rl.laptop2.decision.v1"
AUTOSRE_PHASE4_STARTED = "autosre.phase4.started.v1"
AUTOSRE_PHASE4_ATTESTATION = "autosre.phase4.attestation.v1"
AUTOSRE_PHASE4_EXECUTION = "autosre.phase4.execution.v1"
AUTOSRE_PHASE4_VERIFICATION = "autosre.phase4.verification.v1"
AUTOSRE_PHASE4_STAGE = "autosre.phase4.stage.v1"
AUTOSRE_PHASE4_COMPLETED = "autosre.phase4.completed.v1"
AUTOSRE_RL_FEEDBACK = "autosre.rl.laptop2.feedback.v1"
AUTOSRE_PHASE34_COMPLETED = "autosre.phase34.completed.v1"
AUTOSRE_PIPELINE_COMPLETED = "autosre.pipeline.completed.v1"

# Laptop 1 Policy, Live Execution, & Measured Recovery (WP4)
AUTOSRE_POLICY_DECISION = "autosre.policy.decision.v1"
AUTOSRE_EXECUTION_LIVE = "autosre.execution.live.v1"
AUTOSRE_RECOVERY_VERIFIED = "autosre.recovery.verified.v1"
AUTOSRE_RECOVERY_FAILED = "autosre.recovery.failed.v1"

# Pipeline failure & telemetry
AUTOSRE_PIPELINE_FAILED = "autosre.pipeline.failed.v1"
AUTOSRE_TELEMETRY_LOGS = "autosre.telemetry.logs.v1"
AUTOSRE_TELEMETRY_METRICS = "autosre.telemetry.metrics.v1"

ALL_SUBJECTS = (
    AUTOSRE_PHASE1_STARTED,
    AUTOSRE_PHASE1_COMPLETED,
    AUTOSRE_PHASE2_STARTED,
    AUTOSRE_PHASE2_ANALYSIS,
    AUTOSRE_PHASE2_COMPLETED,
    AUTOSRE_RL_ADVISORY,
    AUTOSRE_INCIDENT_READY,
    AUTOSRE_LAPTOP2_HEARTBEAT,
    AUTOSRE_TRANSPORT_RECEIVED,
    AUTOSRE_PHASE3_STARTED,
    AUTOSRE_PHASE3_DEBATE,
    AUTOSRE_PHASE3_DEBATE_TURN,
    AUTOSRE_PHASE3_COMPLETED,
    AUTOSRE_RL_DECISION,
    AUTOSRE_PHASE4_STARTED,
    AUTOSRE_PHASE4_ATTESTATION,
    AUTOSRE_PHASE4_EXECUTION,
    AUTOSRE_PHASE4_VERIFICATION,
    AUTOSRE_PHASE4_STAGE,
    AUTOSRE_PHASE4_COMPLETED,
    AUTOSRE_RL_FEEDBACK,
    AUTOSRE_PHASE34_COMPLETED,
    AUTOSRE_PIPELINE_COMPLETED,
    AUTOSRE_POLICY_DECISION,
    AUTOSRE_EXECUTION_LIVE,
    AUTOSRE_RECOVERY_VERIFIED,
    AUTOSRE_RECOVERY_FAILED,
    AUTOSRE_PIPELINE_FAILED,
    AUTOSRE_TELEMETRY_LOGS,
    AUTOSRE_TELEMETRY_METRICS,
)
