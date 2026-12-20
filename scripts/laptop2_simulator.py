#!/usr/bin/env python3
"""Laptop 2 Pipeline Executor & Result Publisher CLI.

Processes canonical Laptop 1 handoff events (autosre.incident.ready.v1) and executes
the complete Laptop 2 lifecycle event sequence:
  1. autosre.phase3.started.v1
  2. autosre.phase3.completed.v1
  3. autosre.rl.laptop2.decision.v1
  4. autosre.phase4.started.v1
  5. autosre.phase4.execution.v1
  6. autosre.phase4.completed.v1
  7. autosre.rl.laptop2.feedback.v1
  8. autosre.phase34.completed.v1

Preserves single immutable root_event_id, correlation_id, and parent-chain lineage across both laptops.
"""
from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import subprocess
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from laptop2.rl_decision import Laptop2RLDecisionAgent
from shared.event_envelope import EventEnvelope, build_event_envelope
from shared.event_publisher import EventPublisher
from shared.subjects import (
    AUTOSRE_INCIDENT_READY,
    AUTOSRE_PHASE34_COMPLETED,
    AUTOSRE_PHASE3_COMPLETED,
    AUTOSRE_PHASE3_DEBATE,
    AUTOSRE_PHASE3_STARTED,
    AUTOSRE_PHASE4_ATTESTATION,
    AUTOSRE_PHASE4_COMPLETED,
    AUTOSRE_PHASE4_EXECUTION,
    AUTOSRE_PHASE4_STARTED,
    AUTOSRE_PHASE4_VERIFICATION,
    AUTOSRE_PIPELINE_COMPLETED,
    AUTOSRE_PIPELINE_FAILED,
    AUTOSRE_RL_DECISION,
    AUTOSRE_RL_FEEDBACK,
    AUTOSRE_TRANSPORT_RECEIVED,
)
from shared.telemetry import TelemetryLogger, sanitize_value
from transport.canonical_json import canonicalize_json, compute_payload_hash
from transport.nats_client import DEFAULT_NATS_URL
from transport.result_validation import validate_phase34_result_schema
from transport.validation import CANONICAL_BLOCKS


def get_git_sha(repo_dir: Path) -> str:
    try:
        res = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=str(repo_dir),
            capture_output=True,
            text=True,
            check=False,
        )
        if res.returncode == 0:
            return res.stdout.strip()
    except Exception:
        pass
    return "0000000000000000000000000000000000000000"


def _build_sim_event(*args: Any, **kwargs: Any) -> EventEnvelope:
    """Wrap build_event_envelope to mark every simulated payload."""
    payload = dict(kwargs.get("payload") or {})
    payload["simulated"] = True
    kwargs["payload"] = payload
    return build_event_envelope(*args, **kwargs)


async def execute_laptop2_pipeline(
    incident_ready_event: dict[str, Any] | EventEnvelope,
    publisher: EventPublisher,
    repo_dir: Path,
    dry_run: bool = False,
) -> tuple[dict[str, Any], str]:
    """Execute Laptop 2 pipeline steps 8 to 20 for a given incident.ready event."""
    if isinstance(incident_ready_event, EventEnvelope):
        incident_ready_dict = incident_ready_event.to_dict()
    else:
        incident_ready_dict = incident_ready_event

    logger = TelemetryLogger()

    lineage = incident_ready_dict.get("payload", {}).get("lineage_metadata") or {}
    root_event_id = (
        incident_ready_dict.get("root_event_id")
        or lineage.get("root_event_id")
        or incident_ready_dict.get("event_id")
        or f"evt_{uuid.uuid4().hex}"
    )
    correlation_id = (
        incident_ready_dict.get("correlation_id")
        or lineage.get("correlation_id")
        or f"corr_{uuid.uuid4().hex}"
    )
    incident_id = (
        incident_ready_dict.get("incident_id")
        or lineage.get("incident_id")
        or "order-service_51"
    )
    parent_event_id = incident_ready_dict.get("event_id") or root_event_id
    git_sha = get_git_sha(repo_dir)

    payload = incident_ready_dict.get("payload") or {}
    canonical_payload = {b: payload[b] for b in CANONICAL_BLOCKS if b in payload}
    input_payload_hash = compute_payload_hash(canonical_payload) if canonical_payload else "0" * 64

    logger.log(
        "INFO",
        f"Starting Laptop 2 pipeline for incident '{incident_id}' (root_id={root_event_id}, corr_id={correlation_id})",
        correlation_id=correlation_id,
        incident_id=incident_id,
    )

    try:
        # Step 8: transport.received
        e7_recv = _build_sim_event(
            event_type=AUTOSRE_TRANSPORT_RECEIVED,
            incident_id=incident_id,
            phase="laptop2_transport",
            component="laptop2_consumer",
            payload={"status": "RECEIVED", "received_at": datetime.now(timezone.utc).isoformat()},
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=parent_event_id,
            git_sha=git_sha,
            engine="laptop2",
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_TRANSPORT_RECEIVED, e7_recv)

        # Step 9: phase3.started
        e8 = _build_sim_event(
            event_type=AUTOSRE_PHASE3_STARTED,
            incident_id=incident_id,
            phase="phase3",
            component="phase3_orchestrator",
            payload={"status": "STARTED"},
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=e7_recv.event_id,
            git_sha=git_sha,
            engine="laptop2",
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_PHASE3_STARTED, e8)

        # Step 10: phase3.debate
        e_debate = _build_sim_event(
            event_type=AUTOSRE_PHASE3_DEBATE,
            incident_id=incident_id,
            phase="phase3",
            component="phase3_debate_agents",
            payload={
                "status": "DEBATE_IN_PROGRESS",
                "agents": ["PostgresDBA", "KubernetesEngineer", "SecurityAuditor"],
                "consensus_reached": True,
            },
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=e8.event_id,
            git_sha=git_sha,
            engine="laptop2",
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_PHASE3_DEBATE, e_debate)

        # Step 11: phase3.completed
        p3_summary = {
            "status": "COMPLETED",
            "confidence_score": 0.94,
            "orchestrator_decision": "REMEDIATE_POSTGRES_MAX_CONNECTIONS",
            "safety_status": "PASSED_ALL_GUARDRAILS",
            "selected_intent": {
                "action": "postgres.setting.update",
                "target": "postgres-db",
                "parameter": "max_connections",
                "proposed_value": 200,
            },
        }
        e9 = _build_sim_event(
            event_type=AUTOSRE_PHASE3_COMPLETED,
            incident_id=incident_id,
            phase="phase3",
            component="phase3_orchestrator",
            payload=p3_summary,
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=e_debate.event_id,
            git_sha=git_sha,
            engine="laptop2",
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_PHASE3_COMPLETED, e9)

        # Step 12: rl.laptop2.decision
        rl_agent = Laptop2RLDecisionAgent()
        rl_decision_payload = rl_agent.evaluate_decision(incident_ready_dict.get("payload", {}), p3_summary)
        e10 = _build_sim_event(
            event_type=AUTOSRE_RL_DECISION,
            incident_id=incident_id,
            phase="phase3_rl_decision",
            component="laptop2_rl_agent",
            payload=rl_decision_payload,
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=e9.event_id,
            git_sha=git_sha,
            engine="laptop2",
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_RL_DECISION, e10)

        # Step 13: phase4.started
        e11 = _build_sim_event(
            event_type=AUTOSRE_PHASE4_STARTED,
            incident_id=incident_id,
            phase="phase4",
            component="phase4_executor",
            payload={"status": "STARTED", "target": "postgres-db"},
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=e10.event_id,
            git_sha=git_sha,
            engine="laptop2",
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_PHASE4_STARTED, e11)

        # Step 14: phase4.attestation
        e_attest = _build_sim_event(
            event_type=AUTOSRE_PHASE4_ATTESTATION,
            incident_id=incident_id,
            phase="phase4",
            component="phase4_attestation",
            payload={
                "status": "ATTESTED",
                "attestation_policy": "STRICT_MUTATE_REVERSIBLE",
                "signature_verified": True,
            },
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=e11.event_id,
            git_sha=git_sha,
            engine="laptop2",
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_PHASE4_ATTESTATION, e_attest)

        # Step 15: phase4.execution
        p4_exec_payload = {
            "status": "EXECUTING",
            "target": {"container": "postgres-db", "action": "postgres.setting.update"},
            "attestation_status": "ATTESTED",
            "execution_status": "SUCCESS",
            "execution_capability": "postgres.setting.update",
            "logical_target": "postgres-db",
            "physical_execution_target": "shadow-postgres-db",
        }
        e12 = _build_sim_event(
            event_type=AUTOSRE_PHASE4_EXECUTION,
            incident_id=incident_id,
            phase="phase4",
            component="phase4_executor",
            payload=p4_exec_payload,
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=e_attest.event_id,
            git_sha=git_sha,
            engine="laptop2",
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_PHASE4_EXECUTION, e12)

        # Step 16: phase4.verification
        e_verify = _build_sim_event(
            event_type=AUTOSRE_PHASE4_VERIFICATION,
            incident_id=incident_id,
            phase="phase4",
            component="phase4_verifier",
            payload={
                "status": "VERIFIED",
                "health_check": "PASSED",
                "metrics_recovered": True,
            },
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=e12.event_id,
            git_sha=git_sha,
            engine="laptop2",
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_PHASE4_VERIFICATION, e_verify)

        # Step 17: phase4.completed
        p4_summary_schema = {
            "status": "COMPLETED",
            "target": {"container": "postgres-db", "action": "postgres.setting.update"},
            "attestation_status": "ATTESTED",
            "execution_status": "SUCCESS",
            "execution_capability": "postgres.setting.update",
            "verification_status": "VERIFIED",
            "rollback_status": "NOT_REQUIRED",
        }
        p4_completed_payload = dict(p4_summary_schema)
        p4_completed_payload["logical_target"] = "postgres-db"
        p4_completed_payload["physical_execution_target"] = "shadow-postgres-db"

        e13 = _build_sim_event(
            event_type=AUTOSRE_PHASE4_COMPLETED,
            incident_id=incident_id,
            phase="phase4",
            component="phase4_executor",
            payload=p4_completed_payload,
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=e_verify.event_id,
            git_sha=git_sha,
            engine="laptop2",
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_PHASE4_COMPLETED, e13)

        # Step 18: rl.laptop2.feedback
        rl_feedback_payload = rl_agent.calculate_feedback(rl_decision_payload, p4_summary_schema)
        e14 = _build_sim_event(
            event_type=AUTOSRE_RL_FEEDBACK,
            incident_id=incident_id,
            phase="phase4_rl_feedback",
            component="laptop2_rl_agent",
            payload=rl_feedback_payload,
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=e13.event_id,
            git_sha=git_sha,
            engine="laptop2",
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_RL_FEEDBACK, e14)

        # Step 19: phase34.completed
        result_event_id = f"evt_{uuid.uuid4().hex}"
        created_at = datetime.now(timezone.utc).isoformat()

        report_hash = hashlib.sha256(json.dumps(p4_summary_schema, sort_keys=True).encode("utf-8")).hexdigest()
        events_log_hash = hashlib.sha256(f"{root_event_id}:{e14.event_id}".encode("utf-8")).hexdigest()

        phase34_completed_event = {
            "schema_version": "v1",
            "event_id": result_event_id,
            "event_type": "autosre.phase34.completed",
            "simulated": True,
            "incident_id": incident_id,
            "root_event_id": root_event_id,
            "parent_event_id": e14.event_id,
            "correlation_id": correlation_id,
            "created_at": created_at,
            "source": {
                "engine": "laptop2",
                "git_sha": git_sha[:7] if len(git_sha) >= 7 else "0000000",
                "generated_at": created_at,
            },
            "final_outcome": "REMEDIATED_POSTGRES_MAX_CONNECTIONS",
            "phase_3": {
                "status": p3_summary["status"],
                "confidence_score": p3_summary["confidence_score"],
                "orchestrator_decision": p3_summary["orchestrator_decision"],
                "safety_status": p3_summary["safety_status"],
                "selected_intent": p3_summary["selected_intent"],
            },
            "rl_advisory": {
                "status": "COMPLETED",
                "operating_mode": rl_decision_payload["operating_mode"],
                "advisory_decision": rl_decision_payload["policy_action"],
                "advisory_confidence": rl_decision_payload["decision_confidence"],
                "feature_schema_version": rl_decision_payload["feature_schema_version"],
                "feature_hash": rl_decision_payload["feature_hash"],
            },
            "phase_4": p4_summary_schema,
            "integrity": {
                "input_payload_sha256": input_payload_hash,
                "report_hash": report_hash,
                "events_log_hash": events_log_hash,
            },
        }

        validation_errors = validate_phase34_result_schema(phase34_completed_event)
        if validation_errors:
            raise ValueError(f"Result validation failed for '{incident_id}': {validation_errors}")

        if not dry_run:
            await publisher.publish(AUTOSRE_PHASE34_COMPLETED, phase34_completed_event)

        # Step 20: pipeline.completed
        e_pipe_comp = _build_sim_event(
            event_type=AUTOSRE_PIPELINE_COMPLETED,
            incident_id=incident_id,
            phase="pipeline_completion",
            component="laptop2_executor",
            payload={
                "status": "COMPLETED",
                "final_outcome": "REMEDIATED_POSTGRES_MAX_CONNECTIONS",
                "logical_target": "postgres-db",
                "physical_execution_target": "shadow-postgres-db",
                "total_events": 20,
            },
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=result_event_id,
            git_sha=git_sha,
            engine="laptop2",
        )

        if dry_run:
            print(
                f"[laptop2_executor] DRY_RUN VALIDATED Laptop 2 events for incidentId={incident_id} "
                f"rootId={root_event_id} finalResultId={result_event_id} corrId={correlation_id}"
            )
        else:
            ack = await publisher.publish(AUTOSRE_PIPELINE_COMPLETED, e_pipe_comp)
            print(
                f"[laptop2_executor] PUBLISHED 13/13 Laptop 2 events (20/20 total chain) for incidentId={incident_id} "
                f"rootId={root_event_id} finalResultId={result_event_id} "
                f"stream={ack.stream} seq={ack.seq}"
            )

        return phase34_completed_event, result_event_id

    except Exception as exc:
        logger.log("ERROR", f"Laptop 2 execution failed for incident '{incident_id}': {exc}")
        fail_envelope = _build_sim_event(
            event_type=AUTOSRE_PIPELINE_FAILED,
            incident_id=incident_id,
            phase="laptop2_execution",
            component="laptop2_executor",
            payload={
                "error_code": "LAPTOP2_PIPELINE_EXECUTION_ERROR",
                "retryable": True,
                "sanitized_message": sanitize_value(str(exc)),
            },
            correlation_id=correlation_id,
            root_event_id=root_event_id,
            parent_event_id=getattr(locals().get("e8"), "event_id", parent_event_id),
            status="FAILED",
            engine="laptop2",
        )
        if not dry_run:
            await publisher.publish(AUTOSRE_PIPELINE_FAILED, fail_envelope)
        raise exc


async def heartbeat_publisher(publisher: EventPublisher, repo_dir: Path) -> None:
    git_sha = get_git_sha(repo_dir)
    while True:
        try:
            hb_payload = {
                "event_id": f"evt_{uuid.uuid4().hex}",
                "simulated": True,
                "receiver_status": "READY",
                "worker_status": "READY",
                "state": "LISTENING",
                "git_sha": git_sha[:7] if len(git_sha) >= 7 else "0000000",
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
            await publisher.publish(AUTOSRE_LAPTOP2_HEARTBEAT, hb_payload)
        except Exception:
            pass
        await asyncio.sleep(3.0)


async def listen_loop(args: argparse.Namespace) -> None:
    publisher = EventPublisher(nats_url=args.nats_url)
    await publisher.connect()
    nc = publisher.client.nc
    js = publisher.client.js

    print(f"[laptop2_executor] Listening for '{AUTOSRE_INCIDENT_READY}' on stream 'AUTOSRE' at {args.nats_url}...")
    hb_task = asyncio.create_task(heartbeat_publisher(publisher, PROJECT_ROOT))
    sub = await js.subscribe(
        AUTOSRE_INCIDENT_READY,
        stream="AUTOSRE",
        manual_ack=True,
    )
    try:
        while True:
            try:
                msg = await sub.next_msg(timeout=2.0)
                event_data = json.loads(msg.data.decode("utf-8"))
                inc_id = event_data.get("incident_id")
                evt_id = event_data.get("event_id")
                print(f"[laptop2_executor] Autonomous trigger received for incident '{inc_id}' (event_id={evt_id})")
                await execute_laptop2_pipeline(event_data, publisher, PROJECT_ROOT, dry_run=args.dry_run)
                await msg.ack()
            except asyncio.TimeoutError:
                await asyncio.sleep(0.1)
    except Exception as exc:
        print(f"[laptop2_executor] Listener error: {exc}")
    finally:
        hb_task.cancel()
        await sub.unsubscribe()
        await publisher.close()


async def run_executor(args: argparse.Namespace) -> int:
    publisher = EventPublisher(nats_url=args.nats_url)
    repo_dir = PROJECT_ROOT

    # Attempt to read the latest published autosre.incident.ready.v1 event from local audit log
    incident_ready_event = None
    audit_file = Path("runtime/laptop1_audit.jsonl")
    if audit_file.is_file():
        try:
            with open(audit_file, "r", encoding="utf-8") as f:
                for line in f:
                    if line.strip():
                        data = json.loads(line)
                        if data.get("subject") == AUTOSRE_INCIDENT_READY:
                            incident_ready_event = data.get("event")
        except Exception:
            pass

    if not incident_ready_event:
        incident_ready_event = {
            "event_id": "evt_39924cfbec66463b9ccc7fa372764cc0",
            "parent_event_id": "evt_c50c6c4db0a64215aee1eed1a3375e57",
            "root_event_id": "evt_fa9a8be1dcb34aa89a9a0a1eb3bdd000",
            "correlation_id": "corr_df7a08086bf54bbcaa739cf2793ffec8",
            "incident_id": args.incident_id,
            "payload": {
                "phase1_summary": {"detected_service": "order-service", "severity": "LOW"},
                "phase2_summary": {"selected_diagnosis": "Database connection pool starvation"},
                "laptop1_rl_advisory": {
                    "policy_action": "RESTART_POD",
                    "execution_capability": "kubernetes.pod.restart",
                    "operating_mode": "SHADOW",
                },
                "lineage_metadata": {
                    "root_event_id": "evt_fa9a8be1dcb34aa89a9a0a1eb3bdd000",
                    "correlation_id": "corr_df7a08086bf54bbcaa739cf2793ffec8",
                },
            },
        }

    try:
        if not args.dry_run:
            await publisher.connect()
        await execute_laptop2_pipeline(incident_ready_event, publisher, repo_dir, dry_run=args.dry_run)
        return 0
    finally:
        await publisher.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--incident-id", type=str, default="order-service_51")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--listen", action="store_true", help="Run continuous listener on NATS for autosre.incident.ready.v1")
    parser.add_argument("--nats-url", type=str, default=DEFAULT_NATS_URL)
    parser.add_argument(
        "--simulate",
        action="store_true",
        help="Required flag to confirm running the simulated Laptop 2 pipeline",
    )

    args = parser.parse_args()
    if not args.simulate:
        print(
            "[laptop2_simulator] Refusing to run without --simulate. "
            "This script publishes simulated Phase 3/4 results.",
            file=sys.stderr,
        )
        sys.exit(2)

    if args.listen:
        asyncio.run(listen_loop(args))
    else:
        exit_code = asyncio.run(run_executor(args))
        sys.exit(exit_code)


if __name__ == "__main__":
    main()
