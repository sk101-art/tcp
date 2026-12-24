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
from server.remediation.policy import DECISION_AUTO, DECISION_BLOCKED, PolicyDecision, evaluate_policy, publish_policy_decision
from server.remediation.recovery import verify_infrastructure, verify_recovery
from server.replay_manager import (
    list_recordings,
    load_recording_frames,
    resolve_recording_path,
    save_run_recording,
)
from server.scenario_runner import (
    build_test_case_envelope,
    get_scenario,
    load_scenarios,
    resolve_phase1_python,
    run_fresh_phase1_detection,
)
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
        self.knowledge_store: Optional[Any] = None
        self._skill_choice_events: Dict[str, asyncio.Event] = {}
        self._skill_choices: Dict[str, str] = {}
        self._active_skill_match: Dict[str, Dict[str, Any]] = {}
        self._skill_applied_runs: Dict[str, str] = {}
        self.force_skill_failure: bool = False
        self.replay_mode: bool = os.environ.get("DEMO_MODE", "live").strip().lower() == "replay"
        self.event_store.set_replay_mode(self.replay_mode)

    def get_knowledge_store(self) -> Any:
        if self.knowledge_store is None:
            from server.knowledge.store import KnowledgeStore

            self.knowledge_store = KnowledgeStore()
        return self.knowledge_store

    def record_skill_choice(self, run_id: str, choice: str) -> None:
        self._skill_choices[run_id] = choice
        ev = self._skill_choice_events.get(run_id)
        if ev is not None:
            ev.set()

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
            "replayed": bool(self.replay_mode or self.event_store.replayed),
            "demo_mode": "replay" if self.replay_mode else "live",
        }

    def _leave_replay_mode(self) -> None:
        """A live run after a replay must be recorded as live, not as a replay."""
        if self.replay_mode and os.environ.get("DEMO_MODE", "live").strip().lower() != "replay":
            self.replay_mode = False
            self.event_store.set_replay_mode(False)

    async def start_engine(
        self,
        incident_id: str = "order-service_51",
        chaos_scenario: str = "postgres_connection_pressure",
    ) -> Dict[str, Any]:
        """Start a new AutoSRE run."""
        # 1. Reject if already RUNNING or STARTING
        if self.state in (EngineState.RUNNING, EngineState.STARTING):
            raise ValueError(f"Cannot start engine while in state '{self.state}'")

        self._leave_replay_mode()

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

    async def start_replay(self, scenario_id: str = "s1", speed: float = 2.0) -> Dict[str, Any]:
        """Replay a golden recording through SSE without Docker, NATS, or Ollama."""
        if self.state in (EngineState.RUNNING, EngineState.STARTING, EngineState.STOPPING):
            raise ValueError(f"Cannot start replay while engine is in state '{self.state}'")

        rec_path = resolve_recording_path(scenario_id)
        frames = load_recording_frames(rec_path)

        run_id = f"replay-{scenario_id}-{uuid.uuid4().hex[:8]}"
        corr_id = f"corr_{uuid.uuid4().hex}"
        self.replay_mode = True
        self.event_store.set_replay_mode(True)
        self.current_run_id = run_id
        self.current_incident_id = f"{scenario_id}_replay"
        self.current_correlation_id = corr_id
        self.started_at = datetime.now(timezone.utc).isoformat()
        self.completed_at = None

        run_dir = PROJECT_ROOT / "runtime" / "runs" / run_id
        run_dir.mkdir(parents=True, exist_ok=True)
        self.event_store.set_active_run(run_id, self.current_incident_id, run_dir, corr_id)
        self.state = EngineState.RUNNING
        self.event_store.update_run_status("RUNNING")

        self._pipeline_task = asyncio.create_task(
            self._execute_replay(run_id, scenario_id, corr_id, frames, speed)
        )
        return {
            "run_id": run_id,
            "scenario_id": scenario_id,
            "status": EngineState.STARTING,
            "replayed": True,
            "speed": speed,
        }

    async def _execute_replay(
        self,
        run_id: str,
        scenario_id: str,
        corr_id: str,
        frames: list[Dict[str, Any]],
        speed: float,
    ) -> None:
        """Stream recorded frames into LiveEventStore at relative speed."""
        try:
            eff_speed = max(0.25, float(speed or 1.0))
            prev_offset = 0
            saved_result: Optional[Dict[str, Any]] = None

            for frame in frames:
                ftype = frame.get("type")
                offset_ms = int(frame.get("offset_ms") or 0)
                delta_s = min(1.5, max(0.0, (offset_ms - prev_offset) / 1000.0 / eff_speed))
                prev_offset = offset_ms
                if delta_s > 0.02:
                    await asyncio.sleep(delta_s)

                if ftype == "event":
                    subj = str(frame.get("subject") or "autosre.replay.event.v1")
                    ev_data = dict(frame.get("data") or {})
                    ev_data.setdefault("schema_version", "1.0")
                    ev_data.setdefault("event_type", subj)
                    ev_data["correlation_id"] = corr_id
                    ev_data["replayed"] = True
                    if isinstance(ev_data.get("payload"), dict):
                        ev_data["payload"]["replayed"] = True
                    await self.event_store.add_event(subj, ev_data)
                elif ftype == "result":
                    saved_result = dict(frame.get("data") or {})

            self.completed_at = datetime.now(timezone.utc).isoformat()
            self.state = EngineState.COMPLETED
            self.event_store.update_run_status("COMPLETED", completed_at=self.completed_at)

            if saved_result is None:
                saved_result = self.event_store.build_and_save_result(run_id)
            else:
                saved_result["run_id"] = run_id
                saved_result["correlation_id"] = corr_id
                saved_result["replayed"] = True
                self.event_store._runs_results[run_id] = saved_result

            if saved_result:
                chaos_ctx = None
                try:
                    scen = get_scenario(scenario_id)
                    if scen.get("mode") == "live":
                        chaos_ctx = {"fault_name": scen.get("fault"), "target": scen.get("target")}
                except Exception:
                    pass
                decision = evaluate_policy(saved_result, chaos_context=chaos_ctx)
                decision.reasons.append("REPLAY: replayed from golden recording")
                self._actions[decision.action_id] = {
                    "decision": decision,
                    "run_id": run_id,
                    "detected_at": self.started_at,
                    "execution": None,
                    "recovery": None,
                    "replayed": True,
                }
                self.audit_store.record(
                    event_type="autosre.policy.decision.v1",
                    correlation_id=corr_id,
                    action_id=decision.action_id,
                    payload=decision.to_dict(),
                    run_id=run_id,
                    replayed=True,
                )
        except Exception as exc:
            logger.error("Replay '%s' (%s) failed: %s", scenario_id, run_id, exc)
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
        is_replayed = bool(rec.get("replayed"))
        self.audit_store.record(
            event_type="autosre.action.approved.v1",
            correlation_id=decision.correlation_id or None,
            action_id=action_id,
            payload={"action_id": action_id, "operator": operator, "approval_status": "APPROVED"},
            run_id=rec.get("run_id"),
            replayed=is_replayed,
        )
        if is_replayed:
            rec["execution"] = {
                "action_id": action_id,
                "status": "EXECUTED",
                "replayed": True,
                "steps": [
                    {**step, "status": "SUCCEEDED", "replayed": True}
                    for step in decision.plan
                ],
            }
            rec["recovery"] = {
                "action_id": action_id,
                "target": next((s.get("target") for s in decision.plan if s.get("target")), "order-service"),
                "status": "VERIFIED",
                "mttr_seconds": 12.0,
                "replayed": True,
            }
            self.audit_store.record(
                event_type="autosre.recovery.verified.v1",
                correlation_id=decision.correlation_id or None,
                action_id=action_id,
                payload=rec["recovery"],
                run_id=rec.get("run_id"),
                replayed=True,
            )
            return {"status": "APPROVED_AND_EXECUTED", "action_id": action_id, "action": self.get_action(action_id)}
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
        is_test_hook = bool(self.force_skill_failure or os.environ.get("AUTOSRE_FORCE_SKILL_FAILURE") == "1")
        if is_test_hook:
            rec_res["status"] = "FAILED"
            rec_res["forced_failure_hook"] = True
            rec_res["mode"] = "test"
        run_id_str = str(rec.get("run_id") or "")
        try:
            from server.knowledge.ingest import ingest_single_run
            from server.knowledge.skills import extract_skill_candidate, record_skill_outcome

            ks = self.get_knowledge_store()
            if run_id_str in self._skill_applied_runs and not is_test_hook:
                sk_info = self._skill_applied_runs[run_id_str]
                record_skill_outcome(
                    ks,
                    sk_info["skill_id"],
                    run_id=run_id_str,
                    match_score=float(sk_info.get("match_score") or 0.9),
                    user_choice=str(sk_info.get("choice") or "apply_known_fix"),
                    succeeded=(rec_res.get("status") == "VERIFIED"),
                    mttr_seconds=rec_res.get("mttr_seconds"),
                )
            if (
                rec_res.get("status") == "VERIFIED"
                and not rec.get("replayed")
                and run_id_str
                and not str(decision.incident_id or "").startswith("case_02")
            ):
                sc_id = run_id_str.split("-")[1] if run_id_str.startswith("run-") and len(run_id_str.split("-")) >= 2 else ""
                synth_rec_rows = [
                    {
                        "type": "meta",
                        "source_run_id": run_id_str,
                        "scenario_id": sc_id,
                        "correlation_id": decision.correlation_id or "",
                        "result": {
                            "target_service": primary_target,
                            "incident_id": decision.incident_id,
                            "status": "COMPLETED",
                            "phase3_confidence": {"score": decision.confidence},
                        },
                        "action": self.get_action(action_id),
                    }
                ]
                for ev in self.event_store.get_events(run_id_str):
                    synth_rec_rows.append({"type": "event", **ev})
                audit_rows = (
                    self.audit_store.get_by_correlation(decision.correlation_id)
                    if decision.correlation_id and hasattr(self.audit_store, "get_by_correlation")
                    else []
                )
                ingest_single_run(ks, run_id_str, synth_rec_rows, audit_rows)
                extract_skill_candidate(ks, run_id_str)
        except Exception as exc:
            logger.warning("Skill extraction/outcome hook warning for %s: %s", run_id_str, exc)
        return rec

    async def recover_all_chaos(self) -> Dict[str, Any]:
        """Panic button: reconcile all chaos faults and reset Postgres settings."""
        self._rollback_chaos()
        pg_res = self.live_executor.rollback_postgres_settings()
        return {"status": "RECOVERED", "postgres_reset": pg_res}

    async def start_scenario(self, scenario_id: str) -> Dict[str, Any]:
        """Start a named WP6 demo scenario (s1, s2, s3)."""
        if self.state in (EngineState.RUNNING, EngineState.STARTING, EngineState.STOPPING):
            raise ValueError(f"Cannot start scenario while engine is in state '{self.state}'")

        scenario = get_scenario(scenario_id)
        if not self._nats_client or not self._nats_client.nc or not self._nats_client.nc.is_connected:
            raise ConnectionError("NATS server is unreachable. Start NATS before running scenarios.")

        if scenario.get("mode") == "live" and not self.event_store.is_heartbeat_fresh(15.0):
            logger.warning("Starting live scenario '%s' with stale/absent Laptop 2 heartbeat", scenario_id)

        self._leave_replay_mode()
        run_id = f"run-{scenario_id}-{uuid.uuid4().hex[:8]}"
        incident_id = f"{scenario.get('target', scenario_id)}_live"
        self.current_run_id = run_id
        self.current_incident_id = incident_id
        self.started_at = datetime.now(timezone.utc).isoformat()
        self.completed_at = None

        run_dir = PROJECT_ROOT / "runtime" / "runs" / run_id
        run_dir.mkdir(parents=True, exist_ok=True)
        self.event_store.set_active_run(run_id, incident_id, run_dir, self.started_at)
        self.state = EngineState.RUNNING
        self.event_store.update_run_status("RUNNING")

        self._pipeline_task = asyncio.create_task(
            self._execute_scenario_pipeline(run_id, scenario, run_dir)
        )
        return {"run_id": run_id, "scenario_id": scenario_id, "status": EngineState.STARTING}

    async def _execute_scenario_pipeline(
        self,
        run_id: str,
        scenario: Dict[str, Any],
        run_dir: Path,
    ) -> None:
        """Execute a WP6 scenario (live fault+detection+debate or curated test case)."""
        scenario_id = str(scenario.get("id"))
        mode = str(scenario.get("mode") or "live")
        target = str(scenario.get("target") or "order-service")
        fault = str(scenario.get("fault") or "")
        params = scenario.get("params") or {}

        try:
            if mode == "test_case":
                input_rel = str(scenario.get("input_file") or "demo/case_02_safety_veto.json")
                input_path = PROJECT_ROOT / input_rel
                case_data = json.loads(input_path.read_text(encoding="utf-8"))
                corr_id = f"corr_{uuid.uuid4().hex}"
                self.current_correlation_id = corr_id
                self.event_store.set_active_correlation(corr_id)
                env = build_test_case_envelope(scenario, case_data, corr_id, run_id)
                await self._nats_client.publish_event(
                    event_id=env.event_id,
                    payload_bytes=env.to_canonical_json(),
                    subject=AUTOSRE_INCIDENT_READY,
                )
                chaos_ctx: Optional[Dict[str, Any]] = None
            else:
                chaos_cmd = [
                    resolve_phase1_python(),
                    "laptop1/chaos_orchestrator.py",
                    "--fault",
                    fault,
                    "--target",
                    target,
                    "--params",
                    json.dumps(params),
                ]
                chaos_res = await asyncio.to_thread(
                    subprocess.run,
                    chaos_cmd,
                    cwd=str(PROJECT_ROOT),
                    capture_output=True,
                    text=True,
                    timeout=20,
                )
                if chaos_res.returncode != 0:
                    raise RuntimeError(f"Chaos injection failed: {chaos_res.stderr or chaos_res.stdout}")

                await asyncio.to_thread(run_fresh_phase1_detection)

                # Phase K7: Check for matching approved skill before running Laptop 2 debate
                chosen_skill_action: Optional[str] = None
                matched_skill_info: Optional[Dict[str, Any]] = None
                try:
                    from server.knowledge.embed import EmbeddingEngine
                    from server.knowledge.skills import load_skills_config, match_incident

                    ks = self.get_knowledge_store()
                    ev_texts = [f"{target} {fault} {scenario_id}"]
                    live_snap = await asyncio.to_thread(verify_infrastructure, target)
                    self._infra_snapshot = live_snap
                    if live_snap:
                        ev_texts.append(json.dumps(live_snap, default=str)[:1000])
                        snap_inner = live_snap.get("snapshot") or {}
                        if float(snap_inner.get("probe_latency_s") or 0.0) >= 1.0:
                            ev_texts.append("probe_slow high_latency")
                        if str(snap_inner.get("actuator_health") or "").upper() == "DOWN":
                            ev_texts.append("health_down")
                    umd_path = PROJECT_ROOT / "laptop1" / "frontend_data" / "unified_master_dataset.json"
                    if umd_path.is_file():
                        try:
                            umd = json.loads(umd_path.read_text(encoding="utf-8"))
                            for inc in (umd.get("incidents") or []):
                                if (
                                    target in str(inc.get("incident_id") or "")
                                    or target in str(inc.get("service") or "")
                                    or target in str(inc.get("target_service") or "")
                                ):
                                    ev_texts.append(
                                        f"{inc.get('title', '')} {inc.get('summary', '')} {inc.get('fault_type', '')}"
                                    )
                                    break
                        except Exception:
                            pass
                    if not hasattr(self, "_skill_embedder") or self._skill_embedder is None:
                        self._skill_embedder = EmbeddingEngine()
                        self._skill_embedder.ensure_loaded()
                    matched_skill_info = match_incident(
                        ks,
                        target,
                        fault_type=fault,
                        evidence_texts=ev_texts,
                        embedder=self._skill_embedder,
                    )
                    if (
                        matched_skill_info
                        and matched_skill_info.get("tier") in ("STRONG", "POSSIBLE")
                        and matched_skill_info.get("match")
                    ):
                        sk_match = matched_skill_info["match"]
                        self._active_skill_match[run_id] = matched_skill_info
                        ev = asyncio.Event()
                        self._skill_choice_events[run_id] = ev
                        await self.event_store.add_event(
                            "autosre.skill.matched.v1",
                            {
                                "run_id": run_id,
                                "tier": matched_skill_info["tier"],
                                "score": sk_match["match_score"],
                                "skill": sk_match,
                            },
                        )
                        self.state = "SKILL_MATCH_PENDING"
                        self.event_store.update_run_status("SKILL_MATCH_PENDING")
                        timeout_s = float(
                            os.environ.get("AUTOSRE_SKILL_CHOICE_TIMEOUT_SECONDS")
                            or load_skills_config().get("user_choice_timeout_seconds", 300)
                        )
                        try:
                            await asyncio.wait_for(ev.wait(), timeout=timeout_s)
                            chosen_skill_action = self._skill_choices.pop(run_id, "run_full_analysis")
                        except asyncio.TimeoutError:
                            chosen_skill_action = "timeout_no_auto_apply"
                            await self.event_store.add_event(
                                "autosre.skill.choice_timeout.v1",
                                {
                                    "run_id": run_id,
                                    "skill_id": sk_match["skill_id"],
                                    "timed_out": True,
                                    "auto_applied": False,
                                },
                            )
                        self.state = EngineState.RUNNING
                        self.event_store.update_run_status("RUNNING")
                except Exception as sk_exc:
                    logger.warning("Skill match check warning for %s: %s", run_id, sk_exc)

                if chosen_skill_action in ("apply_known_fix", "quick_sandbox_check") and matched_skill_info and matched_skill_info.get("match"):
                    sk = matched_skill_info["match"]
                    self._skill_applied_runs[run_id] = {
                        "skill_id": sk["skill_id"],
                        "match_score": sk["match_score"],
                        "choice": chosen_skill_action,
                    }
                    proc_steps = sk.get("procedure") or [{"action": "restart_service", "target": target}]
                    typed_actions = [
                        {"type": s.get("action", "restart_service"), "target": s.get("target", target)}
                        for s in proc_steps
                        if s.get("action") != "recover_chaos"
                    ] or [{"type": "restart_service", "target": target}]
                    synth_result = {
                        "incident_id": f"{target}_live",
                        "status": "COMPLETED",
                        "confidence": 75.0,
                        "shadow_status": "PASSED",
                        "verification_status": "PASSED",
                        "tier": "TIER_2_HUMAN_APPROVAL",
                        "phase_3": {
                            "confidence_score": 75.0,
                            "winning_proposal": {"typed_actions": typed_actions},
                        },
                        "phase_4": {
                            "status": "PASSED",
                            "verification": {"status": "PASSED"},
                        },
                        "skill_used": {
                            "skill_id": sk["skill_id"],
                            "title": sk.get("title"),
                            "tier": matched_skill_info["tier"],
                            "score": sk.get("match_score"),
                            "choice": chosen_skill_action,
                            "cross_service": bool(sk.get("cross_service")),
                            "retargeted_from": sk.get("retargeted_from"),
                        },
                    }
                    self.completed_at = datetime.now(timezone.utc).isoformat()
                    self.state = EngineState.COMPLETED
                    self.event_store.update_run_status("COMPLETED", completed_at=self.completed_at)
                    await self.process_remediation_result(
                        synth_result,
                        run_id=run_id,
                        chaos_context={"fault_name": fault, "target": target},
                    )
                    return

                state_db = run_dir / "transport_state.db"
                pub_cmd = [
                    resolve_phase1_python(),
                    "scripts/laptop1_incident_publisher.py",
                    "--dataset",
                    "laptop1/frontend_data/unified_master_dataset.json",
                    "--target-service",
                    target,
                    "--state-db",
                    str(state_db),
                    "--nats-url",
                    self.nats_url,
                    "--fault",
                    fault,
                    "--fault-params",
                    json.dumps(params),
                ]
                pub_res = await asyncio.to_thread(
                    subprocess.run,
                    pub_cmd,
                    cwd=str(PROJECT_ROOT),
                    capture_output=True,
                    text=True,
                )
                if pub_res.returncode != 0:
                    self._rollback_chaos()
                    err_txt = (pub_res.stderr or pub_res.stdout or "").strip()
                    if "injected fault not detected" in err_txt.lower():
                        raise RuntimeError("injected fault not detected")
                    raise RuntimeError(f"Incident publisher failed: {err_txt}")
                chaos_ctx = {"fault_name": fault, "target": target}

            start_wait = datetime.now(timezone.utc)
            pipeline_finished = False
            pipeline_completed_at: Optional[datetime] = None
            while (datetime.now(timezone.utc) - start_wait).total_seconds() < 180.0:
                events = self.event_store.get_events(run_id)
                subjects = [e.get("subject") for e in events]
                if "autosre.phase34.completed.v1" in subjects:
                    pipeline_finished = True
                    break
                if AUTOSRE_PIPELINE_COMPLETED in subjects:
                    if pipeline_completed_at is None:
                        pipeline_completed_at = datetime.now(timezone.utc)
                    elif (datetime.now(timezone.utc) - pipeline_completed_at).total_seconds() >= 6.0:
                        pipeline_finished = True
                        break
                if AUTOSRE_PIPELINE_FAILED in subjects:
                    raise RuntimeError("Pipeline failed on Laptop 2 execution.")
                await asyncio.sleep(0.5)

            if not pipeline_finished:
                pipeline_finished = await self._verify_jetstream_completion(run_id)
            if not pipeline_finished:
                raise TimeoutError(f"Timed out waiting for Laptop 2 completion on scenario '{scenario_id}'.")

            self.completed_at = datetime.now(timezone.utc).isoformat()
            self.state = EngineState.COMPLETED
            self.event_store.update_run_status("COMPLETED", completed_at=self.completed_at)
            saved_result = self.event_store.build_and_save_result(run_id)
            if saved_result:
                await self.process_remediation_result(
                    saved_result,
                    run_id=run_id,
                    chaos_context=chaos_ctx,
                )
            try:
                save_run_recording(
                    events=self.event_store.get_events(run_id),
                    scenario_id=scenario_id,
                    run_id=run_id,
                    correlation_id=self.current_correlation_id,
                    result=saved_result,
                    action=self.get_latest_action(run_id),
                )
            except Exception as rec_exc:
                logger.warning("Failed saving recording for %s: %s", run_id, rec_exc)
        except Exception as exc:
            logger.error("Scenario '%s' (%s) failed: %s", scenario_id, run_id, exc)
            if mode == "live":
                self._rollback_chaos()
            self.completed_at = datetime.now(timezone.utc).isoformat()
            self.state = EngineState.FAILED
            self.event_store.update_run_status("FAILED", completed_at=self.completed_at)

    async def start_replay(self, scenario_id: str = "s1", speed: float = 2.0) -> Dict[str, Any]:
        """Replay a golden recording through SSE without Docker, NATS, or Ollama."""
        if self.state in (EngineState.RUNNING, EngineState.STARTING, EngineState.STOPPING):
            raise ValueError(f"Cannot start replay while engine is in state '{self.state}'")

        rec_path = resolve_recording_path(scenario_id)
        frames = load_recording_frames(rec_path)

        run_id = f"replay-{scenario_id}-{uuid.uuid4().hex[:8]}"
        corr_id = f"corr_{uuid.uuid4().hex}"
        self.replay_mode = True
        self.event_store.set_replay_mode(True)
        self.current_run_id = run_id
        self.current_incident_id = f"{scenario_id}_replay"
        self.current_correlation_id = corr_id
        self.started_at = datetime.now(timezone.utc).isoformat()
        self.completed_at = None

        run_dir = PROJECT_ROOT / "runtime" / "runs" / run_id
        run_dir.mkdir(parents=True, exist_ok=True)
        self.event_store.set_active_run(run_id, self.current_incident_id, run_dir, corr_id)
        self.state = EngineState.RUNNING
        self.event_store.update_run_status("RUNNING")

        self._pipeline_task = asyncio.create_task(
            self._execute_replay(run_id, scenario_id, corr_id, frames, speed)
        )
        return {
            "run_id": run_id,
            "scenario_id": scenario_id,
            "status": EngineState.STARTING,
            "replayed": True,
            "speed": speed,
        }

    async def _execute_replay(
        self,
        run_id: str,
        scenario_id: str,
        corr_id: str,
        frames: list[Dict[str, Any]],
        speed: float,
    ) -> None:
        """Stream recorded frames into LiveEventStore at relative speed."""
        try:
            eff_speed = max(0.25, float(speed or 1.0))
            prev_offset = 0
            saved_result: Optional[Dict[str, Any]] = None

            for frame in frames:
                ftype = frame.get("type")
                offset_ms = int(frame.get("offset_ms") or 0)
                delta_s = min(1.5, max(0.0, (offset_ms - prev_offset) / 1000.0 / eff_speed))
                prev_offset = offset_ms
                if delta_s > 0.02:
                    await asyncio.sleep(delta_s)

                if ftype == "event":
                    subj = str(frame.get("subject") or "autosre.replay.event.v1")
                    ev_data = dict(frame.get("data") or {})
                    ev_data.setdefault("schema_version", "1.0")
                    ev_data.setdefault("event_type", subj)
                    ev_data["correlation_id"] = corr_id
                    ev_data["replayed"] = True
                    if isinstance(ev_data.get("payload"), dict):
                        ev_data["payload"]["replayed"] = True
                    await self.event_store.add_event(subj, ev_data)
                elif ftype == "result":
                    saved_result = dict(frame.get("data") or {})

            self.completed_at = datetime.now(timezone.utc).isoformat()
            self.state = EngineState.COMPLETED
            self.event_store.update_run_status("COMPLETED", completed_at=self.completed_at)

            if saved_result is None:
                saved_result = self.event_store.build_and_save_result(run_id)
            else:
                saved_result["run_id"] = run_id
                saved_result["correlation_id"] = corr_id
                saved_result["replayed"] = True
                self.event_store._runs_results[run_id] = saved_result

            if saved_result:
                chaos_ctx = None
                try:
                    scen = get_scenario(scenario_id)
                    if scen.get("mode") == "live":
                        chaos_ctx = {"fault_name": scen.get("fault"), "target": scen.get("target")}
                except Exception:
                    pass
                decision = evaluate_policy(saved_result, chaos_context=chaos_ctx)
                decision.reasons.append("REPLAY: replayed from golden recording")
                self._actions[decision.action_id] = {
                    "decision": decision,
                    "run_id": run_id,
                    "detected_at": self.started_at,
                    "execution": None,
                    "recovery": None,
                    "replayed": True,
                }
                self.audit_store.record(
                    event_type="autosre.policy.decision.v1",
                    correlation_id=corr_id,
                    action_id=decision.action_id,
                    payload=decision.to_dict(),
                    run_id=run_id,
                    replayed=True,
                )
        except Exception as exc:
            logger.error("Replay '%s' (%s) failed: %s", scenario_id, run_id, exc)
            self.completed_at = datetime.now(timezone.utc).isoformat()
            self.state = EngineState.FAILED
            self.event_store.update_run_status("FAILED", completed_at=self.completed_at)
