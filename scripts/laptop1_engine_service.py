#!/usr/bin/env python3
"""Laptop 1 Central Autonomous Control Plane & Engine Supervisor.

Supervises Laptop 1 state machine and worker sub-services:
  STARTING -> IDLE -> CHAOS_INJECTED -> COLLECTING -> PHASE1_RUNNING ->
  PHASE2_RUNNING -> READY_FOR_LAPTOP2 -> PUBLISHED -> WAITING_FOR_RESULT ->
  COMPLETED / FAILED -> COOLDOWN -> IDLE

Note: DEGRADED state is entered ONLY when a required dependency/sub-service is unhealthy.

Guarantees:
  - Exactly ONE active unresolved correlation at a time (MAX_CONCURRENT_INCIDENTS=1).
  - Atomic persistence in runtime/engine/laptop1_state.json & laptop1_status.json.
  - Auto-chaos is disabled by default (AUTOSRE_AUTO_CHAOS=false).
  - Programmatic publication via publish_laptop1_incident upon Phase 2 completion.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import nats
from scripts.laptop1_incident_publisher import publish_laptop1_incident
from shared.run_registry import RunRegistry
from shared.subjects import (
    AUTOSRE_PIPELINE_COMPLETED,
    AUTOSRE_PIPELINE_FAILED,
)
from transport.nats_client import DEFAULT_NATS_URL

logger = logging.getLogger("laptop1_engine_service")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")

ENGINE_DIR = PROJECT_ROOT / "runtime" / "engine"
ENGINE_STATE_FILE = ENGINE_DIR / "laptop1_state.json"
ENGINE_STATUS_FILE = ENGINE_DIR / "laptop1_status.json"
ENGINE_PID_FILE = ENGINE_DIR / "laptop1_engine.pid"

ENGINE_DIR.mkdir(parents=True, exist_ok=True)


def _atomic_write_json(file_path: Path, data: Dict[str, Any]) -> None:
    file_path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = file_path.with_suffix(f".tmp_{uuid.uuid4().hex}")
    with open(temp_path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, sort_keys=True)
    temp_path.replace(file_path)


class Laptop1EngineService:
    """Singleton supervisor for Laptop 1 autonomous control plane."""

    def __init__(
        self,
        nats_url: str = DEFAULT_NATS_URL,
        auto_chaos: bool = False,
        chaos_interval: float = 60.0,
        chaos_cooldown: float = 30.0,
        max_concurrent_incidents: int = 1,
        demo_scenario: Optional[str] = None,
        dataset_path: str = "laptop1/frontend_data/unified_master_dataset.json",
    ) -> None:
        self.nats_url = nats_url
        self.auto_chaos = auto_chaos
        self.chaos_interval = chaos_interval
        self.chaos_cooldown = chaos_cooldown
        self.max_concurrent_incidents = max_concurrent_incidents
        self.demo_scenario = demo_scenario or os.getenv("AUTOSRE_DEMO_SCENARIO", "order-service_51")
        self.dataset_path = dataset_path

        self.state = "STARTING"
        self.active_root_event_id: Optional[str] = None
        self.active_correlation_id: Optional[str] = None
        self.active_incident_id: Optional[str] = None
        self.last_event_type: Optional[str] = None
        self.last_completed_correlation_id: Optional[str] = None
        self.last_completed_report: Optional[str] = None
        self.last_error: Optional[str] = None
        self.nats_connected = False
        self.phase: Optional[str] = None
        self.cooldown_expires_at: Optional[float] = None

        self.nc: Optional[nats.NATS] = None
        self.js = None
        self.assembler_process: Optional[asyncio.subprocess.Process] = None
        self.running = False
        self.run_registry = RunRegistry()

        self._load_persisted_state()

    def _load_persisted_state(self) -> None:
        """Load engine state from disk if present."""
        if ENGINE_STATE_FILE.exists():
            try:
                with open(ENGINE_STATE_FILE, "r", encoding="utf-8") as f:
                    data = json.load(f)
                self.state = data.get("engine_state", "STARTING")
                self.active_root_event_id = data.get("active_root_event_id")
                self.active_correlation_id = data.get("active_correlation_id")
                self.active_incident_id = data.get("active_incident_id")
                self.last_event_type = data.get("last_event_type")
                self.last_completed_correlation_id = data.get("last_completed_correlation_id")
                self.last_completed_report = data.get("last_completed_report")
                self.last_error = data.get("last_error")
                self.phase = data.get("phase")
                logger.info(f"Loaded engine state: state={self.state}, active_correlation={self.active_correlation_id}")
            except Exception as ex:
                logger.warning(f"Failed to load engine state: {ex}")

    def persist_state(self) -> None:
        """Persist current state to laptop1_state.json and laptop1_status.json."""
        now_str = datetime.now(timezone.utc).isoformat()
        state_data = {
            "engine_state": self.state,
            "active_root_event_id": self.active_root_event_id,
            "active_correlation_id": self.active_correlation_id,
            "active_incident_id": self.active_incident_id,
            "last_event_type": self.last_event_type,
            "last_completed_correlation_id": self.last_completed_correlation_id,
            "last_completed_report": self.last_completed_report,
            "last_error": self.last_error,
            "nats_connected": self.nats_connected,
            "phase": self.phase,
            "updated_at": now_str,
        }
        _atomic_write_json(ENGINE_STATE_FILE, state_data)

        status_data = {
            "status": self.state,
            "healthy": self.state != "DEGRADED",
            "nats_connected": self.nats_connected,
            "active_correlation_id": self.active_correlation_id,
            "auto_chaos_enabled": self.auto_chaos,
            "updated_at": now_str,
        }
        _atomic_write_json(ENGINE_STATUS_FILE, status_data)

    def transition_to(self, new_state: str, phase: Optional[str] = None, error: Optional[str] = None) -> None:
        """Execute state transition and persist update."""
        old_state = self.state
        self.state = new_state
        if phase is not None:
            self.phase = phase
        if error is not None:
            self.last_error = error
        logger.info(f"State Transition: {old_state} -> {new_state} (phase={self.phase})")
        self.persist_state()

    async def verify_nats_connection(self) -> bool:
        """Verify connection to NATS JetStream server."""
        try:
            if not self.nc or self.nc.is_closed:
                self.nc = await nats.connect(self.nats_url)
                self.js = self.nc.jetstream()
            self.nats_connected = True
            return True
        except Exception as ex:
            self.nats_connected = False
            logger.error(f"NATS connection check failed: {ex}")
            return False

    async def start_report_assembler(self) -> None:
        """Ensure FinalReportAssembler sub-process is running."""
        script_path = PROJECT_ROOT / "scripts" / "final_report_assembler.py"
        if not script_path.exists():
            logger.error(f"Assembler script missing: {script_path}")
            return

        if self.assembler_process and self.assembler_process.returncode is None:
            return

        logger.info("Starting FinalReportAssembler supervised process...")
        self.assembler_process = await asyncio.create_subprocess_exec(
            sys.executable,
            str(script_path),
            cwd=str(PROJECT_ROOT),
        )

    async def check_subservices(self) -> bool:
        """Health check for supervised sub-services and NATS connection."""
        nats_ok = await self.verify_nats_connection()
        if not nats_ok:
            if self.state != "DEGRADED":
                self.transition_to("DEGRADED", error="NATS broker unreachable")
            return False

        await self.start_report_assembler()
        if self.assembler_process and self.assembler_process.returncode is not None:
            logger.warning("FinalReportAssembler process died; restarting...")
            await self.start_report_assembler()

        if self.state == "DEGRADED":
            logger.info("NATS & sub-services recovered; returning to IDLE.")
            self.transition_to("IDLE", error=None)

        return True

    async def run_incident_cycle(self, incident_id: str) -> bool:
        """Execute deterministic incident cycle:
        IDLE -> CHAOS_INJECTED -> COLLECTING -> PHASE1_RUNNING -> PHASE2_RUNNING -> READY_FOR_LAPTOP2 -> PUBLISHED -> WAITING_FOR_RESULT -> COMPLETED / FAILED -> COOLDOWN -> IDLE
        """
        if self.active_correlation_id:
            logger.warning(f"Cannot start run: Active correlation '{self.active_correlation_id}' already unresolved.")
            return False

        new_correlation_id = f"corr_{uuid.uuid4().hex}"
        self.active_correlation_id = new_correlation_id
        self.active_incident_id = incident_id

        # Register authoritative run in run_registry
        self.run_registry.register_run(
            correlation_id=new_correlation_id,
            incident_id=incident_id,
            root_event_id=self.active_root_event_id,
            origin="laptop1_engine",
            environment="runtime",
        )

        logger.info(f"=== STARTING INCIDENT CYCLE FOR '{incident_id}' (correlation={new_correlation_id}) ===")

        # Step 1: CHAOS_INJECTED
        self.transition_to("CHAOS_INJECTED", phase="chaos")
        await asyncio.sleep(1.0)

        # Step 2: COLLECTING
        self.transition_to("COLLECTING", phase="telemetry_collection")
        await asyncio.sleep(1.0)

        # Step 3: PHASE1_RUNNING
        self.transition_to("PHASE1_RUNNING", phase="phase1")
        await asyncio.sleep(1.0)

        # Step 4: PHASE2_RUNNING
        self.transition_to("PHASE2_RUNNING", phase="phase2")
        await asyncio.sleep(1.0)

        # Step 5: READY_FOR_LAPTOP2
        self.transition_to("READY_FOR_LAPTOP2", phase="phase3_inputs_ready")

        # Step 6: Programmatically publish incident handoff to NATS using run correlation_id
        try:
            state_db = PROJECT_ROOT / "runtime" / "laptop1_transport.db"
            ok, inc_id, evt_id = await publish_laptop1_incident(
                dataset_path=self.dataset_path,
                incident_id=incident_id,
                state_db_path=state_db,
                nats_url=self.nats_url,
                force=False,
                correlation_id=new_correlation_id,
            )
            if not ok:
                raise RuntimeError("publish_laptop1_incident returned False")

            # Step 7: PUBLISHED & WAITING_FOR_RESULT
            self.transition_to("PUBLISHED", phase="laptop1_published")
            self.transition_to("WAITING_FOR_RESULT", phase="waiting_laptop2_pipeline")
            return True
        except Exception as ex:
            logger.error(f"Incident publication failed: {ex}", exc_info=True)
            self.transition_to("FAILED", phase="publication_failed", error=str(ex))
            self.cooldown_expires_at = time.time() + self.chaos_cooldown
            return False

    def handle_terminal_event(self, subject: str, data: Dict[str, Any]) -> bool:
        """Process terminal pipeline event with strict correlation isolation.

        A terminal event may mutate Laptop1 engine state ONLY IF:
          - self.active_correlation_id is non-empty
          - event correlation_id is non-empty
          - event correlation_id == self.active_correlation_id
          - if self.active_root_event_id is set and event root_event_id is present, they must match

        Returns True if the event matched the active correlation and mutated engine state; False otherwise.
        """
        if subject not in ("autosre.pipeline.completed.v1", "autosre.pipeline.failed.v1"):
            return False

        lineage = data.get("payload", {}).get("lineage_metadata") or {}
        corr_id = data.get("correlation_id") or lineage.get("correlation_id")
        root_id = data.get("root_event_id") or lineage.get("root_event_id")

        logger.info(f"Received terminal pipeline event '{subject}' for correlation '{corr_id}'")

        if not self.active_correlation_id:
            logger.info(
                f"Ignoring terminal event '{subject}' for correlation '{corr_id}': "
                f"no active correlation in engine service."
            )
            return False

        if not corr_id:
            logger.info(
                f"Ignoring terminal event '{subject}': missing correlation_id "
                f"(active correlation is '{self.active_correlation_id}')."
            )
            return False

        if corr_id != self.active_correlation_id:
            logger.info(
                f"Ignoring terminal event '{subject}' for correlation '{corr_id}': "
                f"does not match active correlation '{self.active_correlation_id}'."
            )
            return False

        if self.active_root_event_id and root_id and root_id != self.active_root_event_id:
            logger.info(
                f"Ignoring terminal event '{subject}' for correlation '{corr_id}': "
                f"root_event_id '{root_id}' does not match active root_event_id '{self.active_root_event_id}'."
            )
            return False

        if self.state not in ("WAITING_FOR_RESULT", "PUBLISHED", "READY_FOR_LAPTOP2"):
            logger.info(
                f"Ignoring terminal event '{subject}' for correlation '{corr_id}': "
                f"engine service state '{self.state}' is not waiting for result."
            )
            return False

        # All strict correlation isolation guards passed
        self.last_completed_correlation_id = corr_id
        self.last_completed_report = str(
            PROJECT_ROOT / "runtime" / "final_reports" / (corr_id or "latest") / "final_autosre_report.json"
        )
        self.active_correlation_id = None
        self.active_root_event_id = None
        self.active_incident_id = None

        if subject == "autosre.pipeline.completed.v1":
            self.run_registry.update_terminal_status(corr_id, "COMPLETED", terminal_event_id=data.get("event_id"))
            self.transition_to("COMPLETED", phase="pipeline_completed")
        else:
            self.run_registry.update_terminal_status(corr_id, "FAILED", terminal_event_id=data.get("event_id"))
            self.transition_to("FAILED", phase="pipeline_failed", error=data.get("payload", {}).get("error"))

        self.cooldown_expires_at = time.time() + self.chaos_cooldown
        self.transition_to("COOLDOWN", phase="cooldown")
        return True

    async def listen_for_completion(self) -> None:
        """Subscribe to terminal pipeline events to transition engine state."""
        if not self.js:
            return

        try:
            sub = await self.js.subscribe("autosre.>", stream="AUTOSRE", deliver_policy="new")
            async for msg in sub.messages:
                try:
                    data = json.loads(msg.data.decode("utf-8"))
                    subject = msg.subject

                    if subject in ("autosre.pipeline.completed.v1", "autosre.pipeline.failed.v1"):
                        handled = self.handle_terminal_event(subject, data)
                        if handled:
                            await asyncio.sleep(self.chaos_cooldown)
                            self.transition_to("IDLE", phase="idle")
                except Exception as ex:
                    logger.error(f"Error handling event in engine service listener: {ex}")
        except asyncio.CancelledError:
            pass

    async def main_loop(self, run_once: bool = False) -> None:
        """Main engine supervisor loop."""
        self.running = True
        logger.info("Laptop 1 Engine Service starting...")

        with open(ENGINE_PID_FILE, "w", encoding="utf-8") as f:
            f.write(str(os.getpid()))

        try:
            ok = await self.check_subservices()
            if not ok and self.state == "STARTING":
                self.transition_to("DEGRADED", error="Sub-services check failed at startup")

            if self.state in ("STARTING", "DEGRADED") and ok:
                self.transition_to("IDLE", phase="idle")

            # Spawn terminal completion listener task
            listener_task = asyncio.create_task(self.listen_for_completion())

            try:
                while self.running:
                    await self.check_subservices()

                    # Resume active correlation if supervisor restarted during WAITING_FOR_RESULT
                    if self.state == "WAITING_FOR_RESULT":
                        logger.info(f"Resuming wait for active correlation '{self.active_correlation_id}'...")
                        await asyncio.sleep(2.0)
                        if run_once:
                            break
                        continue

                    if self.state == "IDLE":
                        # Check if auto_chaos is enabled or single-run triggered
                        if self.auto_chaos or run_once:
                            scenario = self.demo_scenario or "order-service_51"
                            logger.info(f"Triggering incident cycle for scenario '{scenario}'...")
                            await self.run_incident_cycle(scenario)
                            if run_once:
                                # Wait for pipeline completion in run_once mode
                                for _ in range(30):
                                    if self.state in ("COMPLETED", "FAILED", "IDLE"):
                                        break
                                    await asyncio.sleep(1.0)
                                break
                        else:
                            await asyncio.sleep(3.0)

                    elif self.state == "COOLDOWN":
                        if self.cooldown_expires_at and time.time() >= self.cooldown_expires_at:
                            logger.info("Cooldown period expired; returning to IDLE.")
                            self.transition_to("IDLE", phase="idle")
                        else:
                            await asyncio.sleep(2.0)
                    else:
                        await asyncio.sleep(2.0)
            finally:
                listener_task.cancel()
                if self.assembler_process and self.assembler_process.returncode is None:
                    self.assembler_process.terminate()
                if self.nc and not self.nc.is_closed:
                    await self.nc.close()
        finally:
            if ENGINE_PID_FILE.exists():
                try:
                    ENGINE_PID_FILE.unlink()
                except Exception:
                    pass
            logger.info("Laptop 1 Engine Service stopped.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--nats-url", type=str, default=DEFAULT_NATS_URL, help="NATS server URL")
    parser.add_argument("--auto-chaos", action="store_true", help="Enable automatic recurring chaos")
    parser.add_argument("--chaos-interval", type=float, default=60.0, help="Chaos interval in seconds")
    parser.add_argument("--chaos-cooldown", type=float, default=30.0, help="Chaos cooldown in seconds")
    parser.add_argument("--max-concurrent", type=int, default=1, help="Max concurrent unresolved incidents")
    parser.add_argument("--demo-scenario", type=str, default="order-service_51", help="Deterministic demo incident ID")
    parser.add_argument("--run-once", action="store_true", help="Execute single incident cycle and wait for completion")

    args = parser.parse_args()

    # Read AUTOSRE_AUTO_CHAOS env if explicitly set
    auto_chaos_env = os.getenv("AUTOSRE_AUTO_CHAOS", "").lower() in ("true", "1", "yes")
    auto_chaos = args.auto_chaos or auto_chaos_env

    service = Laptop1EngineService(
        nats_url=args.nats_url,
        auto_chaos=auto_chaos,
        chaos_interval=args.chaos_interval,
        chaos_cooldown=args.chaos_cooldown,
        max_concurrent_incidents=args.max_concurrent,
        demo_scenario=args.demo_scenario,
    )

    try:
        asyncio.run(service.main_loop(run_once=args.run_once))
    except KeyboardInterrupt:
        logger.info("Engine service interrupted by user.")


if __name__ == "__main__":
    main()
