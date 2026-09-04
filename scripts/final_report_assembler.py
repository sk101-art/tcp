#!/usr/bin/env python3
"""Final Report Assembler for AutoSRE Laptop 1.

Consumes JetStream lifecycle events from AUTOSRE stream and groups them by strict tuple:
  (root_event_id, correlation_id, incident_id)

Maintains intermediate run state in:
  runtime/run_state/<correlation_id>.json

Finalizes report ONLY when receiving terminal events:
  - autosre.pipeline.completed.v1
  - autosre.pipeline.failed.v1

On finalization:
  1. Writes immutable historical report:
     runtime/final_reports/<correlation_id>/final_autosre_report.json
  2. Conditionally updates latest report iff candidate run is chronologically NEWER than current latest:
     runtime/final_reports/latest.json
     runtime/final_reports/latest_meta.json (atomic update)

ACK Ordering:
  Receive -> Validate -> Dedup -> Persist Run State -> Finalize Historical Report -> Conditionally Update Latest -> ACK
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional, Set, Tuple

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import nats
from shared.run_registry import RunRegistry
from transport.nats_client import DEFAULT_NATS_URL

logger = logging.getLogger("final_report_assembler")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")

RUN_STATE_DIR = PROJECT_ROOT / "runtime" / "run_state"
FINAL_REPORTS_DIR = PROJECT_ROOT / "runtime" / "final_reports"

RUN_STATE_DIR.mkdir(parents=True, exist_ok=True)
FINAL_REPORTS_DIR.mkdir(parents=True, exist_ok=True)


def _atomic_write_json(file_path: Path, data: Dict[str, Any]) -> None:
    """Atomically write JSON data using a temporary file with retry on Windows file lock."""
    file_path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = file_path.with_suffix(f".tmp_{uuid.uuid4().hex}")
    import time
    try:
        with open(temp_path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, sort_keys=True)
        for attempt in range(20):
            try:
                temp_path.replace(file_path)
                return
            except (PermissionError, OSError):
                if attempt == 19:
                    raise
                time.sleep(0.05)
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


def parse_iso_datetime(dt_str: Optional[str]) -> Optional[datetime]:
    """Parse ISO 8601 timestamp string into timezone-aware datetime."""
    if not dt_str or not isinstance(dt_str, str):
        return None
    try:
        dt = datetime.fromisoformat(dt_str.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


class FinalReportAssembler:
    """Assembles canonical AutoSRE final reports from JetStream event streams."""

    def __init__(self, nats_url: str = DEFAULT_NATS_URL, registry_file: Optional[Path | str] = None) -> None:
        self.nats_url = nats_url
        self.nc: Optional[nats.NATS] = None
        self.js = None
        self.seen_event_ids: Set[str] = set()
        self.finalized_correlations: Set[str] = set()
        self.run_registry = RunRegistry(registry_file) if registry_file else RunRegistry()

        # Load existing seen event IDs and finalized correlations from disk
        self._load_existing_state()

    def _load_existing_state(self) -> None:
        """Hydrate seen event IDs and finalized correlations from runtime directory."""
        if RUN_STATE_DIR.exists():
            for p in RUN_STATE_DIR.glob("*.json"):
                try:
                    with open(p, "r", encoding="utf-8") as f:
                        st = json.load(f)
                    for eid in st.get("seen_event_ids", []):
                        self.seen_event_ids.add(eid)
                    if st.get("is_finalized"):
                        corr = st.get("identity", {}).get("correlation_id")
                        if corr:
                            self.finalized_correlations.add(corr)
                except Exception as ex:
                    logger.warning(f"Could not load state from {p}: {ex}")

        if FINAL_REPORTS_DIR.exists():
            for p in FINAL_REPORTS_DIR.glob("*/final_autosre_report.json"):
                corr = p.parent.name
                self.finalized_correlations.add(corr)

    def _should_update_latest(
        self, candidate_meta: Dict[str, Any], current_meta: Optional[Dict[str, Any]]
    ) -> bool:
        """Determine if candidate terminal run is chronologically NEWER than current latest run.

        Ordering Rules:
          1. JetStream stream sequence if available in both.
          2. Parsed authoritative terminal created_at timestamp.
          3. Never filesystem mtime.
        """
        if not current_meta:
            return True

        cand_seq = candidate_meta.get("jetstream_seq")
        curr_seq = current_meta.get("jetstream_seq")

        if isinstance(cand_seq, int) and isinstance(curr_seq, int):
            return cand_seq > curr_seq

        cand_dt = parse_iso_datetime(candidate_meta.get("created_at"))
        curr_dt = parse_iso_datetime(current_meta.get("created_at"))

        if cand_dt and curr_dt:
            return cand_dt > curr_dt

        # Fallback if timestamps cannot be parsed
        return True

    def process_event(
        self, subject: str, raw_event: Dict[str, Any], jetstream_seq: Optional[int] = None
    ) -> Tuple[str, Optional[Dict[str, Any]]]:
        """Process an incoming JetStream event and update run state.

        Returns (status, optional_final_report).
        Status values: 'SKIPPED_DUPLICATE', 'SKIPPED_FINALIZED', 'UPDATED', 'FINALIZED'
        """
        event_id = raw_event.get("event_id")
        if event_id and event_id in self.seen_event_ids:
            return "SKIPPED_DUPLICATE", None

        # Extract lineage identifiers
        lineage = raw_event.get("payload", {}).get("lineage_metadata") or {}
        root_event_id = (
            raw_event.get("root_event_id")
            or lineage.get("root_event_id")
            or raw_event.get("event_id")
            or "UNKNOWN"
        )
        correlation_id = (
            raw_event.get("correlation_id")
            or lineage.get("correlation_id")
            or None
        )
        if not correlation_id or correlation_id == "UNKNOWN":
            return "SKIPPED_UNREGISTERED", None
        incident_id = (
            raw_event.get("incident_id")
            or lineage.get("incident_id")
            or "UNKNOWN"
        )

        if correlation_id in self.finalized_correlations and subject not in (
            "autosre.pipeline.completed.v1",
            "autosre.pipeline.failed.v1",
        ):
            if event_id:
                self.seen_event_ids.add(event_id)
            return "SKIPPED_FINALIZED", None

        # Load or initialize intermediate run state
        state_file = RUN_STATE_DIR / f"{correlation_id}.json"
        state: Dict[str, Any] = {}
        if state_file.exists():
            import time
            for attempt in range(20):
                try:
                    with open(state_file, "r", encoding="utf-8") as f:
                        state = json.load(f)
                    break
                except (PermissionError, OSError) as ex:
                    if attempt == 19:
                        logger.warning(f"Error reading state for {correlation_id}: {ex}")
                    time.sleep(0.05)
                except Exception as ex:
                    logger.warning(f"Error reading state for {correlation_id}: {ex}")
                    break

        if not state:
            state = {
                "identity": {
                    "root_event_id": root_event_id,
                    "correlation_id": correlation_id,
                    "incident_id": incident_id,
                },
                "phase_1": {"started": None, "completed": None, "evidence": None, "anomaly": None},
                "phase_2": {"started": None, "analysis": None, "completed": None, "diagnosis": None},
                "rl_laptop1": {"advisory": None, "operating_mode": None, "confidence": None},
                "transport": {"incident_ready": None, "transport_received": None},
                "phase_3": {
                    "started": None,
                    "debate": None,
                    "completed": None,
                    "orchestrator_decision": None,
                    "selected_intent": None,
                    "confidence": None,
                    "safety_status": None,
                },
                "rl_laptop2": {"advisory": None, "operating_mode": None, "confidence": None},
                "phase_4": {
                    "started": None,
                    "attestation": None,
                    "execution": None,
                    "verification": None,
                    "completed": None,
                    "rollback": None,
                    "logical_target": None,
                    "physical_execution_target": None,
                },
                "remediation": {
                    "capability": None,
                    "action": None,
                    "parameter": None,
                    "proposed_value": None,
                    "execution_result": None,
                    "verification_result": None,
                },
                "final_outcome": None,
                "integrity": {},
                "timestamps": {},
                "latency": {},
                "terminal_status": None,
                "seen_event_ids": [],
                "events_log": [],
                "is_finalized": False,
            }

        # Record event in log
        ts = (
            raw_event.get("timestamp")
            or raw_event.get("created_at")
            or datetime.now(timezone.utc).isoformat()
        )
        state["timestamps"][subject] = ts
        state["events_log"].append({
            "subject": subject,
            "event_id": event_id,
            "timestamp": ts,
            "jetstream_seq": jetstream_seq,
        })
        if event_id:
            state["seen_event_ids"].append(event_id)
            self.seen_event_ids.add(event_id)

        payload = raw_event.get("payload") or {}

        # Event specific mapping
        if subject == "autosre.phase1.started.v1":
            state["phase_1"]["started"] = ts
        elif subject == "autosre.phase1.completed.v1":
            state["phase_1"]["completed"] = ts
            state["phase_1"]["evidence"] = payload.get("evidence") or payload.get("summary")
            state["phase_1"]["anomaly"] = payload.get("anomaly_type") or payload.get("detected_issue")
        elif subject == "autosre.phase2.started.v1":
            state["phase_2"]["started"] = ts
        elif subject == "autosre.phase2.analysis.v1":
            state["phase_2"]["analysis"] = payload
        elif subject == "autosre.phase2.completed.v1":
            state["phase_2"]["completed"] = ts
            state["phase_2"]["diagnosis"] = payload.get("root_cause") or payload.get("analysis_summary")
            if "confidence" in payload:
                state["phase_2"]["confidence"] = payload["confidence"]
        elif subject == "autosre.rl.laptop1.advisory.v1":
            state["rl_laptop1"]["advisory"] = payload.get("policy_action") or payload.get("advisory_decision")
            state["rl_laptop1"]["operating_mode"] = payload.get("operating_mode")
            state["rl_laptop1"]["confidence"] = payload.get("advisory_confidence")
        elif subject == "autosre.incident.ready.v1":
            state["transport"]["incident_ready"] = ts
        elif subject == "autosre.transport.received.v1":
            state["transport"]["transport_received"] = ts
        elif subject == "autosre.phase3.started.v1":
            state["phase_3"]["started"] = ts
        elif subject == "autosre.phase3.debate.v1":
            state["phase_3"]["debate"] = payload
        elif subject == "autosre.phase3.completed.v1":
            state["phase_3"]["completed"] = ts
            state["phase_3"]["orchestrator_decision"] = payload.get("orchestrator_decision")
            state["phase_3"]["selected_intent"] = payload.get("selected_intent")
            state["phase_3"]["confidence"] = payload.get("confidence_score")
            state["phase_3"]["safety_status"] = payload.get("safety_status")
            if payload.get("selected_intent"):
                intent = payload["selected_intent"]
                state["remediation"]["capability"] = intent.get("action")
                state["remediation"]["action"] = intent.get("action")
                state["remediation"]["parameter"] = intent.get("parameter")
                state["remediation"]["proposed_value"] = intent.get("proposed_value")
                state["phase_4"]["logical_target"] = intent.get("target")
        elif subject in ("autosre.rl.laptop2.decision.v1", "autosre.rl.laptop2.advisory.v1"):
            state["rl_laptop2"]["advisory"] = payload.get("policy_action") or payload.get("decision_action")
            state["rl_laptop2"]["operating_mode"] = payload.get("operating_mode")
            state["rl_laptop2"]["confidence"] = payload.get("decision_confidence")
        elif subject == "autosre.phase4.started.v1":
            state["phase_4"]["started"] = ts
        elif subject == "autosre.phase4.attestation.v1":
            state["phase_4"]["attestation"] = payload
        elif subject == "autosre.phase4.execution.v1":
            state["phase_4"]["execution"] = payload
            state["remediation"]["execution_result"] = payload.get("execution_status")
            phys_target = (
                payload.get("physical_execution_target")
                or payload.get("physical_container")
                or payload.get("shadow_container")
            )
            if not phys_target and isinstance(payload.get("target"), dict):
                target_dict = payload["target"]
                container_val = target_dict.get("container")
                if target_dict.get("is_physical") or target_dict.get("is_shadow") or container_val == "shadow-postgres-db":
                    phys_target = container_val

            if phys_target is not None:
                state["phase_4"]["physical_execution_target"] = phys_target

            if payload.get("logical_target") is not None:
                state["phase_4"]["logical_target"] = payload["logical_target"]

        elif subject == "autosre.phase4.verification.v1":
            state["phase_4"]["verification"] = payload
            state["remediation"]["verification_result"] = payload.get("status") or payload.get("health_check")
        elif subject == "autosre.phase4.completed.v1":
            state["phase_4"]["completed"] = ts
            state["phase_4"]["rollback"] = payload.get("rollback_status")
            if payload.get("logical_target") is not None:
                state["phase_4"]["logical_target"] = payload["logical_target"]
            if payload.get("physical_execution_target") is not None:
                state["phase_4"]["physical_execution_target"] = payload["physical_execution_target"]
        elif subject == "autosre.rl.laptop2.feedback.v1":
            state["rl_laptop2"]["feedback"] = payload
        elif subject == "autosre.phase34.completed.v1":
            state["phase34_result"] = payload
            if payload.get("final_outcome"):
                state["final_outcome"] = payload["final_outcome"]
            if payload.get("integrity"):
                state["integrity"].update(payload["integrity"])
            if payload.get("logical_target") is not None:
                state["phase_4"]["logical_target"] = payload["logical_target"]
            if payload.get("physical_execution_target") is not None:
                state["phase_4"]["physical_execution_target"] = payload["physical_execution_target"]

        # Check for TERMINAL events
        is_terminal = subject in ("autosre.pipeline.completed.v1", "autosre.pipeline.failed.v1")

        if is_terminal:
            if payload.get("logical_target") is not None:
                state["phase_4"]["logical_target"] = payload["logical_target"]
            if payload.get("physical_execution_target") is not None:
                state["phase_4"]["physical_execution_target"] = payload["physical_execution_target"]

        if is_terminal:
            state["is_finalized"] = True
            state["terminal_status"] = {
                "status": "COMPLETED" if subject == "autosre.pipeline.completed.v1" else "FAILED",
                "terminal_event_type": subject,
                "failure_reason": payload.get("error") or payload.get("reason") if subject == "autosre.pipeline.failed.v1" else None,
            }
            if payload.get("final_outcome"):
                state["final_outcome"] = payload["final_outcome"]

            # Calculate event lifecycle latency
            first_ts_str = state["phase_1"].get("started") or (state["events_log"][0]["timestamp"] if state["events_log"] else None)
            last_ts_str = ts
            if first_ts_str and last_ts_str:
                try:
                    dt_start = parse_iso_datetime(first_ts_str)
                    dt_end = parse_iso_datetime(last_ts_str)
                    if dt_start and dt_end:
                        state["latency"] = {
                            "event_lifecycle_latency_seconds": round((dt_end - dt_start).total_seconds(), 3),
                            "note": "Event lifecycle and orchestration latency",
                        }
                except Exception:
                    state["latency"] = {"event_lifecycle_latency_seconds": "UNKNOWN"}

            # Build canonical final report
            final_report = self._build_canonical_report(state)

            # Persist run state
            _atomic_write_json(state_file, state)

            # 1. Write immutable historical report for this correlation
            corr_report_dir = FINAL_REPORTS_DIR / correlation_id
            corr_report_dir.mkdir(parents=True, exist_ok=True)
            _atomic_write_json(corr_report_dir / "final_autosre_report.json", final_report)

            # 2. Defect 1 Fix: Conditionally update latest.json iff candidate terminal run is NEWER
            candidate_meta = {
                "jetstream_seq": jetstream_seq,
                "created_at": ts,
                "event_id": event_id,
                "root_event_id": root_event_id,
                "correlation_id": correlation_id,
                "incident_id": incident_id,
            }

            latest_meta_file = FINAL_REPORTS_DIR / "latest_meta.json"
            current_latest_meta: Optional[Dict[str, Any]] = None
            if latest_meta_file.exists():
                try:
                    with open(latest_meta_file, "r", encoding="utf-8") as f:
                        current_latest_meta = json.load(f)
                except Exception:
                    pass

            if self.run_registry.is_registered_run(correlation_id):
                if self._should_update_latest(candidate_meta, current_latest_meta):
                    _atomic_write_json(FINAL_REPORTS_DIR / "latest.json", final_report)
                    _atomic_write_json(latest_meta_file, candidate_meta)
                    logger.info(f"Updated latest.json to registered correlation '{correlation_id}' (seq={jetstream_seq}, ts={ts})")
                else:
                    logger.info(f"Preserved latest.json; registered candidate correlation '{correlation_id}' (seq={jetstream_seq}) is older than current latest.")
            else:
                logger.info(f"Skipped updating latest.json; correlation '{correlation_id}' is NOT admitted by Laptop 1 run registry.")

            self.finalized_correlations.add(correlation_id)
            logger.info(f"Finalized report written for correlation '{correlation_id}' -> {corr_report_dir / 'final_autosre_report.json'}")
            return "FINALIZED", final_report
        else:
            # Persist intermediate state atomically
            _atomic_write_json(state_file, state)
            return "UPDATED", None

    def _build_canonical_report(self, state: Dict[str, Any]) -> Dict[str, Any]:
        """Construct the canonical judge-facing report dictionary."""
        identity = state.get("identity", {})
        return {
            "incident_id": identity.get("incident_id") or "UNKNOWN",
            "correlation_id": identity.get("correlation_id") or "UNKNOWN",
            "root_event_id": identity.get("root_event_id") or "UNKNOWN",
            "phase_1": state.get("phase_1"),
            "phase_2": state.get("phase_2"),
            "rl_laptop1": state.get("rl_laptop1"),
            "transport": state.get("transport"),
            "phase_3": state.get("phase_3"),
            "rl_laptop2": state.get("rl_laptop2"),
            "phase_4": state.get("phase_4"),
            "remediation": state.get("remediation"),
            "final_outcome": state.get("final_outcome") or "UNKNOWN",
            "integrity": state.get("integrity", {}),
            "timestamps": state.get("timestamps", {}),
            "latency": state.get("latency", {}),
            "terminal_status": state.get("terminal_status", {}),
        }

    async def start(self) -> None:
        """Start continuous JetStream consumer loop for FinalReportAssembler."""
        logger.info(f"Connecting to NATS at {self.nats_url} for FinalReportAssembler...")
        self.nc = await nats.connect(self.nats_url)
        self.js = self.nc.jetstream()

        # Subscribe to AUTOSRE stream events with durable consumer
        sub = await self.js.subscribe(
            "autosre.>",
            stream="AUTOSRE",
            manual_ack=True,
        )
        logger.info("FinalReportAssembler active and listening to 'autosre.>'...")

        try:
            async for msg in sub.messages:
                try:
                    data = json.loads(msg.data.decode("utf-8"))
                    subject = msg.subject

                    # Extract stream sequence metadata if available
                    seq = None
                    try:
                        if hasattr(msg, "metadata") and msg.metadata:
                            seq = msg.metadata.sequence.stream
                    except Exception:
                        pass

                    # ACK ORDER: receive -> validate -> dedup -> persist run state -> finalize historical report -> conditionally update latest -> ACK
                    status, _ = self.process_event(subject, data, jetstream_seq=seq)

                    # Durable ACK ordering: ACK only AFTER state and reports are atomically persisted
                    await msg.ack()
                except Exception as ex:
                    logger.error(f"Error processing message on {msg.subject}: {ex}", exc_info=True)
                    # Don't ACK on failure to allow JetStream redelivery
        except asyncio.CancelledError:
            logger.info("FinalReportAssembler consumer loop cancelled.")
        finally:
            if self.nc and not self.nc.is_closed:
                await self.nc.close()


async def main():
    assembler = FinalReportAssembler()
    await assembler.start()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        logger.info("FinalReportAssembler stopped by user.")
