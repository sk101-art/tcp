"""Engine Controller for AutoSRE Laptop 1 Central Control Plane."""
from __future__ import annotations

import asyncio
import json
import logging
import os
import subprocess
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional

# Ensure project root is in sys.path
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from shared.subjects import (
    AUTOSRE_INCIDENT_READY,
    AUTOSRE_LAPTOP2_HEARTBEAT,
    AUTOSRE_PIPELINE_COMPLETED,
    AUTOSRE_PIPELINE_FAILED,
    AUTOSRE_TELEMETRY_LOGS,
    AUTOSRE_TELEMETRY_METRICS,
)
from server.live_event_store import LiveEventStore
from server.remediation.audit import RemediationAuditStore
from server.remediation.live_executor import LiveExecutor
from server.remediation.policy import DECISION_AUTO, DECISION_BLOCKED, evaluate_policy, publish_policy_decision
from server.remediation.recovery import verify_infrastructure, verify_recovery
from transport.nats_client import NatsTransportClient
from transport.state_store import TransportStateStore

logger = logging.getLogger("engine_controller")
NATS_SERVER_URL = os.environ.get("AUTOSRE_NATS_URL", "nats://127.0.0.1:4222")


class EngineState:
    STOPPED = "STOPPED"
    STARTING = "STARTING"
    READY = "READY"
    RUNNING = "RUNNING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    STOPPING = "STOPPING"


class EngineController:
    """Central Control Plane Controller for starting, stopping, resetting, and observing AutoSRE runs."""

    def __init__(
        self,
        nats_url: str = NATS_SERVER_URL,
        event_store: Optional[LiveEventStore] = None,
    ) -> None:
        self.nats_url = nats_url
        self.event_store = event_store or LiveEventStore()
        self.state: str = EngineState.STOPPED
        self.current_run_id: Optional[str] = None
        self.current_incident_id: Optional[str] = None
        self.current_root_event_id: Optional[str] = None
        self.current_correlation_id: Optional[str] = None
        self.started_at: Optional[str] = None
        self.completed_at: Optional[str] = None

        self._nats_client: Optional[NatsTransportClient] = None
        self._pipeline_task: Optional[asyncio.Task] = None
        self._listener_task: Optional[asyncio.Task] = None
        self._publisher: Optional[EventPublisher] = None
        self._chaos_process: Optional[subprocess.Popen] = None
        self.audit_store = RemediationAuditStore()
        self.live_executor = LiveExecutor(audit_store=self.audit_store)
        self._actions: Dict[str, Dict[str, Any]] = {}
        self._infra_snapshot: Optional[Dict[str, Any]] = None

    async def initialize(self) -> None:
        """Initialize NATS client and start background system listener."""
        try:
            self._nats_client = NatsTransportClient(nats_url=self.nats_url)
            await self._nats_client.connect()
            self._listener_task = asyncio.create_task(self._system_nats_listener())
            logger.info("Engine Controller initialized and connected to NATS.")
            
            # Check Laptop 2 heartbeat readiness
            if self.event_store.is_heartbeat_fresh(15.0):
                self.state = EngineState.READY
            else:
                self.state = EngineState.STOPPED
        except Exception as exc:
            logger.warning(f"Failed connecting NATS on initialization: {exc}")
            self.state = EngineState.STOPPED

    async def get_engine_status(self) -> Dict[str, Any]:
        """Return current engine status, heartbeat, and active run metadata."""
        nats_connected = bool(self._nats_client and self._nats_client.nc and self._nats_client.nc.is_connected)
        hb_fresh = self.event_store.is_heartbeat_fresh(15.0)

        # Auto transition from STOPPED -> READY if NATS & Laptop 2 heartbeat are alive
        if self.state in (EngineState.STOPPED, EngineState.COMPLETED, EngineState.FAILED) and nats_connected and hb_fresh:
            # Keep completed/failed until explicitly reset or start, but indicate ready for next run
            pass

        return {
            "state": self.state,
            "run_id": self.current_run_id,
            "incident_id": self.current_incident_id,
            "started_at": self.started_at,
            "completed_at": self.completed_at,
            "nats_status": "CONNECTED" if nats_connected else "DISCONNECTED",
            "laptop2_healthy": hb_fresh,
            "laptop2_heartbeat": self.event_store.latest_laptop2_heartbeat,
            "current_run": self.event_store.get_run_metadata(self.current_run_id) if self.current_run_id else None,
        }

    async def start_engine(
        self,
        incident_id: str = "order-service_51",
        chaos_scenario: str = "postgres_connection_pressure",
    ) -> Dict[str, Any]:
        """Start a new AutoSRE run."""
        # 1. Reject if already RUNNING or STARTING
        if self.state in (EngineState.RUNNING, EngineState.STARTING):
            raise ValueError(f"Cannot start engine while in state '{self.state}'")

        # 2. Set STARTING state & generate run_id
        self.state = EngineState.STARTING
        run_id = f"run_{uuid.uuid4().hex}"
        self.current_run_id = run_id
        self.current_incident_id = incident_id
        self.started_at = datetime.now(timezone.utc).isoformat()
        self.completed_at = None

        # 3. Create isolated run directory
        run_dir = PROJECT_ROOT / "runtime" / "runs" / run_id
        run_dir.mkdir(parents=True, exist_ok=True)
        self.event_store.set_active_run(run_id, incident_id, run_dir)

        # 4. Check NATS connection
        if not self._nats_client or not self._nats_client.nc or not self._nats_client.nc.is_connected:
            try:
                self._nats_client = NatsTransportClient(nats_url=self.nats_url)
                await self._nats_client.connect()
            except Exception as exc:
                self.state = EngineState.FAILED
                self.event_store.update_run_status("FAILED")
                raise RuntimeError(f"NATS broker unreachable at '{self.nats_url}': {exc}") from exc

        # 5. Verify Laptop 2 heartbeat (must be fresh within 15s)
        if not self.event_store.is_heartbeat_fresh(15.0):
            self.state = EngineState.FAILED
            self.event_store.update_run_status("FAILED")
            raise RuntimeError("Laptop 2 heartbeat is stale or missing (>15s). Ensure Laptop 2 daemon is running.")

        # 6. Verify monitored infrastructure / target container availability
        self._verify_infrastructure(incident_id)

        # 7. Set state RUNNING and launch background pipeline execution task
        self.state = EngineState.RUNNING
        self.event_store.update_run_status("RUNNING")

        self._pipeline_task = asyncio.create_task(
            self._execute_run_pipeline(run_id, incident_id, chaos_scenario, run_dir)
        )

        return {"run_id": run_id, "status": EngineState.STARTING}

    async def stop_engine(self) -> Dict[str, Any]:
        """Stop active run and perform safe cleanup."""
        if self.state not in (EngineState.RUNNING, EngineState.STARTING):
            return {"status": self.state, "message": "Engine is not currently running."}

        self.state = EngineState.STOPPING
        self.event_store.update_run_status("STOPPING")

        # 1. Cancel active pipeline task
        if self._pipeline_task and not self._pipeline_task.done():
            self._pipeline_task.cancel()

        # 2. Stop chaos process / recover faults
        self._rollback_chaos()

        # 3. Preserve logs & set STOPPED
        self.completed_at = datetime.now(timezone.utc).isoformat()
        self.state = EngineState.STOPPED
        self.event_store.update_run_status("STOPPED", completed_at=self.completed_at)

        return {"status": EngineState.STOPPED, "run_id": self.current_run_id}

    async def reset_engine(self) -> Dict[str, Any]:
        """Reset engine to READY baseline state."""
        if self.state in (EngineState.RUNNING, EngineState.STARTING, EngineState.STOPPING):
            raise ValueError(f"Cannot reset engine while in state '{self.state}'")

        # 1. Clear temporary DB files in runtime/ (preserve runtime/runs/)
        runtime_dir = PROJECT_ROOT / "runtime"
        if runtime_dir.is_dir():
            for tmp_db in runtime_dir.glob("*.db"):
                try:
                    tmp_db.unlink(missing_ok=True)
                except Exception as e:
                    logger.warning(f"Could not remove temp DB {tmp_db}: {e}")

        # 2. Recover chaos target & Postgres settings to healthy baseline
        self._rollback_chaos()
        try:
            self.live_executor.rollback_postgres_settings()
        except Exception as exc:
            logger.warning(f"Postgres settings rollback warning: {exc}")

        # 3. Clear in-memory current run pointers
        self.current_run_id = None
        self.current_incident_id = None
        self.current_root_event_id = None
        self.current_correlation_id = None
        self.event_store.set_active_correlation(None)
        self.started_at = None
        self.completed_at = None

        # 4. Recheck NATS & Laptop 2 heartbeat
        nats_connected = bool(self._nats_client and self._nats_client.nc and self._nats_client.nc.is_connected)
        hb_fresh = self.event_store.is_heartbeat_fresh(15.0)

        if hb_fresh and (nats_connected or self._nats_client is None):
            self.state = EngineState.READY
        else:
            self.state = EngineState.STOPPED

        return {"status": EngineState.READY if self.state == EngineState.READY else EngineState.STOPPED}

    def _verify_infrastructure(self, incident_id: str) -> None:
        """Verify Docker target service, Actuator health, and Prometheus metrics."""
        target = incident_id.split("_")[0] if "_" in incident_id else incident_id
        if target == "user-service":
            target = "auth-service"
        self._infra_snapshot = verify_infrastructure(target)
        logger.info("Infrastructure check for %s: healthy=%s", target, self._infra_snapshot.get("healthy"))

    def _rollback_chaos(self) -> None:
        """Safely recover any active chaos faults."""
        try:
            cmd = [
                sys.executable,
                "laptop1/chaos_orchestrator.py",
                "--reconcile",
            ]
            subprocess.run(cmd, cwd=str(PROJECT_ROOT), capture_output=True, timeout=5)
        except Exception as exc:
            logger.warning(f"Chaos rollback reconciliation warning: {exc}")

    async def _system_nats_listener(self) -> None:
        """Continuous NATS JetStream listener for heartbeats and live run telemetry."""
        while True:
            try:
                nc = self._nats_client.nc if self._nats_client else None
                if not nc or not nc.is_connected:
                    await asyncio.sleep(1.0)
                    continue

                js = self._nats_client.js
                sub = await js.subscribe("autosre.>", stream="AUTOSRE", durable="engine-controller-listener-v1", manual_ack=True)
                
                while True:
                    try:
                        msg = await sub.next_msg(timeout=2.0)
                        subject = msg.subject
                        payload_data = json.loads(msg.data.decode("utf-8"))

                        # 1. Process Laptop 2 Heartbeat
                        if subject == AUTOSRE_LAPTOP2_HEARTBEAT:
                            self.event_store.record_laptop2_heartbeat(payload_data)

                        # 2. Process Telemetry Logs & Metrics
                        elif subject == AUTOSRE_TELEMETRY_LOGS:
                            await self.event_store.add_log(payload_data)
                        elif subject == AUTOSRE_TELEMETRY_METRICS:
                            await self.event_store.add_metric(payload_data)

                        # 3. Process Lifecycle Events
                        else:
                            if subject == "autosre.incident.ready.v1" and payload_data.get("correlation_id"):
                                self.current_correlation_id = payload_data.get("correlation_id")
                                self.event_store.set_active_correlation(self.current_correlation_id)
                            evt = await self.event_store.add_event(subject, payload_data)
                            if subject == AUTOSRE_PIPELINE_COMPLETED:
                                self.event_store.build_and_save_result(payload_data.get("run_id") or self.current_run_id)

                        await msg.ack()
                    except asyncio.TimeoutError:
                        await asyncio.sleep(0.1)
                    except Exception as err:
                        logger.warning(f"NATS msg processing warning: {err}")

            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.warning(f"System NATS listener reconnecting after error: {exc}")
                await asyncio.sleep(2.0)

    async def _execute_run_pipeline(
        self,
        run_id: str,
        incident_id: str,
        chaos_scenario: str,
        run_dir: Path,
    ) -> None:
        """Execute canonical Laptop 1 pipeline in background and await NATS completion."""
        try:
            # 1. Inject Chaos Scenario using existing chaos implementation
            logger.info(f"Injecting chaos scenario '{chaos_scenario}' for run '{run_id}'...")
            chaos_cmd = [
                sys.executable,
                "laptop1/chaos_orchestrator.py",
                "--fault", "http_slow",
                "--target", "order-service",
                "--params", json.dumps({"delayMs": 5000}),
            ]
            subprocess.run(chaos_cmd, cwd=str(PROJECT_ROOT), capture_output=True, timeout=10)

            # 2. Execute canonical Laptop 1 publisher script
            state_db = run_dir / "transport_state.db"
            pub_cmd = [
                sys.executable,
                "scripts/laptop1_incident_publisher.py",
                "--dataset", "laptop1/frontend_data/unified_master_dataset.json",
                "--incident-id", incident_id,
                "--state-db", str(state_db),
                "--nats-url", self.nats_url,
            ]
            
            pub_res = await asyncio.to_thread(
                subprocess.run,
                pub_cmd,
                cwd=str(PROJECT_ROOT),
                capture_output=True,
                text=True,
            )

            if pub_res.returncode != 0:
                raise RuntimeError(f"Laptop 1 incident publisher failed: {pub_res.stderr}")

            logger.info(f"Laptop 1 pipeline published 7 events for run '{run_id}'. Awaiting Laptop 2 completion on NATS...")

            # 3. Wait for autosre.pipeline.completed.v1 or autosre.pipeline.failed.v1 on NATS
            start_wait = datetime.now(timezone.utc)
            pipeline_finished = False

            while (datetime.now(timezone.utc) - start_wait).total_seconds() < 60.0:
                events = self.event_store.get_events(run_id)
                subjects = [e.get("subject") for e in events]

                if AUTOSRE_PIPELINE_COMPLETED in subjects or "autosre.phase34.completed.v1" in subjects:
                    pipeline_finished = True
                    break
                if AUTOSRE_PIPELINE_FAILED in subjects:
                    raise RuntimeError("Pipeline failed on Laptop 2 execution.")
                await asyncio.sleep(0.5)

            if not pipeline_finished:
                # Check JetStream directly in case subscriber missed it
                pipeline_finished = await self._verify_jetstream_completion(run_id)

            if not pipeline_finished:
                raise TimeoutError("Timed out waiting for Laptop 2 completion on NATS.")

            # 4. Mark run COMPLETED and generate result.json
            self.completed_at = datetime.now(timezone.utc).isoformat()
            self.state = EngineState.COMPLETED
            self.event_store.update_run_status("COMPLETED", completed_at=self.completed_at)
            saved_result = self.event_store.build_and_save_result(run_id)
            if saved_result:
                await self.process_remediation_result(
                    saved_result,
                    run_id=run_id,
                    chaos_context={"fault_name": "http_slow", "target": "order-service"},
                )
            logger.info(f"Run '{run_id}' completed successfully.")

        except Exception as exc:
            logger.error(f"Run '{run_id}' failed: {exc}")
            self.completed_at = datetime.now(timezone.utc).isoformat()
            self.state = EngineState.FAILED
            self.event_store.update_run_status("FAILED", completed_at=self.completed_at)

    async def _verify_jetstream_completion(self, run_id: str) -> bool:
        """Fallback check directly on NATS JetStream stream 'AUTOSRE'."""
        try:
            if not self._nats_client or not self._nats_client.js:
                return False
            js = self._nats_client.js
            sub = await js.subscribe("autosre.>", stream="AUTOSRE", durable=f"check-completion-{uuid.uuid4().hex[:8]}")
            try:
                for _ in range(30):
                    msg = await sub.next_msg(timeout=0.2)
                    data = json.loads(msg.data.decode("utf-8"))
                    if msg.subject in (AUTOSRE_PIPELINE_COMPLETED, "autosre.phase34.completed.v1"):
                        await self.event_store.add_event(msg.subject, data)
                        return True
            finally:
                await sub.unsubscribe()
        except Exception:
            pass
        return False

    def get_latest_action(self, run_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
        for action_id in reversed(list(self._actions.keys())):
            rec = self._actions[action_id]
            if run_id is None or rec.get("run_id") == run_id:
                return self.get_action(action_id)
        return None

    def get_action(self, action_id: str) -> Optional[Dict[str, Any]]:
        rec = self._actions.get(action_id)
        if not rec:
            return None
        return {
            "decision": rec["decision"].to_dict(),
            "run_id": rec.get("run_id"),
            "execution": rec.get("execution"),
            "recovery": rec.get("recovery"),
        }

    async def process_remediation_result(
        self,
        result: Dict[str, Any],
        *,
        run_id: Optional[str] = None,
        chaos_context: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Evaluate policy gate, publish decision, and auto-execute if AUTO."""
        decision = evaluate_policy(result, chaos_context=chaos_context)
        self._actions[decision.action_id] = {
            "decision": decision,
            "run_id": run_id,
            "detected_at": self.started_at,
            "execution": None,
            "recovery": None,
        }
        await publish_policy_decision(
            decision,
            publisher=self._nats_client,
            audit_store=self.audit_store,
            run_id=run_id,
            root_event_id=self.current_root_event_id,
        )
        if decision.decision == DECISION_AUTO:
            await self._execute_and_verify(decision.action_id)
        return self.get_action(decision.action_id) or decision.to_dict()

    async def approve_action(self, action_id: str, *, operator: str = "operator") -> Dict[str, Any]:
        """Approve a NEEDS_APPROVAL action and execute it; BLOCKED can never become executable."""
        rec = self._actions.get(action_id)
        if not rec:
            raise KeyError(f"Unknown action_id '{action_id}'")
        decision = rec["decision"]
        if decision.decision == DECISION_BLOCKED:
            raise PermissionError(f"Action '{action_id}' is BLOCKED and cannot be approved or executed")
        if self.live_executor.has_executed(action_id):
            return {
                "status": "ALREADY_EXECUTED",
                "action_id": action_id,
                "action": self.get_action(action_id),
            }
        decision.approval_status = "APPROVED"
        self.audit_store.record(
            event_type="autosre.action.approved.v1",
            correlation_id=decision.correlation_id or None,
            action_id=action_id,
            payload={"action_id": action_id, "operator": operator, "approval_status": "APPROVED"},
            run_id=rec.get("run_id"),
        )
        await self._execute_and_verify(action_id)
        return {"status": "APPROVED_AND_EXECUTED", "action_id": action_id, "action": self.get_action(action_id)}

    async def reject_action(
        self,
        action_id: str,
        *,
        reason: str = "",
        operator: str = "operator",
    ) -> Dict[str, Any]:
        """Reject a pending remediation action and record it in the audit store."""
        rec = self._actions.get(action_id)
        if not rec:
            raise KeyError(f"Unknown action_id '{action_id}'")
        decision = rec["decision"]
        if decision.decision != DECISION_BLOCKED:
            decision.approval_status = "REJECTED"
        self.audit_store.record(
            event_type="autosre.action.rejected.v1",
            correlation_id=decision.correlation_id or None,
            action_id=action_id,
            payload={
                "action_id": action_id,
                "operator": operator,
                "reason": reason,
                "approval_status": decision.approval_status,
            },
            run_id=rec.get("run_id"),
        )
        return {"status": decision.approval_status, "action_id": action_id, "action": self.get_action(action_id)}

    async def _execute_and_verify(self, action_id: str) -> Dict[str, Any]:
        rec = self._actions[action_id]
        decision = rec["decision"]
        primary_target = next(
            (s.get("target") for s in decision.plan if s.get("type") != "manual_step" and s.get("target")),
            decision.incident_id.split("_")[0] if decision.incident_id else "postgres-db",
        )
        before_check = self._infra_snapshot or verify_infrastructure(primary_target)
        exec_res = await self.live_executor.execute_plan(
            action_id=action_id,
            plan=decision.plan,
            incident_id=decision.incident_id,
            correlation_id=decision.correlation_id,
            run_id=rec.get("run_id"),
            publisher=self._nats_client,
            root_event_id=self.current_root_event_id,
        )
        rec["execution"] = exec_res
        if exec_res.get("status") == "ALREADY_EXECUTED":
            return rec

        def _rollback_all() -> Dict[str, Any]:
            pg_res = self.live_executor.rollback_postgres_settings()
            self._rollback_chaos()
            return {"postgres_reset": pg_res, "chaos_reconciled": True}

        rec_res = await verify_recovery(
            action_id=action_id,
            target=primary_target,
            incident_id=decision.incident_id,
            correlation_id=decision.correlation_id,
            run_id=rec.get("run_id"),
            detected_at=rec.get("detected_at"),
            before_check=before_check,
            before_snapshot=before_check.get("snapshot"),
            rollback_fn=_rollback_all,
            publisher=self._nats_client,
            audit_store=self.audit_store,
            root_event_id=self.current_root_event_id,
        )
        rec["recovery"] = rec_res
        return rec
