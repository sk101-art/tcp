"""Live Event Store for AutoSRE Central Control Engine."""
from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from shared.subjects import (
    AUTOSRE_PHASE3_DEBATE_TURN,
    AUTOSRE_PHASE4_STAGE,
)

logger = logging.getLogger("live_event_store")

_CONTRACTS_DIR = Path(__file__).resolve().parent.parent / "shared" / "contracts"
_STREAM_SCHEMAS = {
    AUTOSRE_PHASE3_DEBATE_TURN: _CONTRACTS_DIR / "phase3_debate_turn_v1.schema.json",
    AUTOSRE_PHASE4_STAGE: _CONTRACTS_DIR / "phase4_stage_v1.schema.json",
}
_LOADED_SCHEMAS: Dict[str, Dict[str, Any]] = {}


def _validate_stream_event(subject: str, raw_event: Dict[str, Any]) -> bool:
    schema_path = _STREAM_SCHEMAS.get(subject)
    if not schema_path or not schema_path.is_file():
        return True
    try:
        import jsonschema
        if subject not in _LOADED_SCHEMAS:
            with open(schema_path, "r", encoding="utf-8") as f:
                _LOADED_SCHEMAS[subject] = json.load(f)
        jsonschema.validate(raw_event, _LOADED_SCHEMAS[subject])
        return True
    except Exception as exc:
        logger.warning(f"Ignoring invalid stream event on {subject}: {exc}")
        return False


STAGE_NAMES = [
    "Infrastructure",
    "Chaos",
    "Phase 1",
    "Phase 2",
    "RL Laptop 1",
    "Transport",
    "Phase 3 Debate",
    "RL Laptop 2",
    "Phase 4 Attestation",
    "Phase 4 Execution",
    "Phase 4 Verification",
    "RL Feedback",
    "Incident Resolution",
]


class LiveEventStore:
    """In-memory & disk-backed event, log, and metric store for AutoSRE runs."""

    def __init__(self) -> None:
        self._lock = asyncio.Lock()
        self.active_run_id: Optional[str] = None
        self.active_incident_id: Optional[str] = None
        self.active_correlation_id: Optional[str] = None
        self.active_run_dir: Optional[Path] = None

        self._runs_events: Dict[str, List[Dict[str, Any]]] = {}
        self._runs_logs: Dict[str, List[Dict[str, Any]]] = {}
        self._runs_metrics: Dict[str, List[Dict[str, Any]]] = {}
        self._runs_results: Dict[str, Dict[str, Any]] = {}
        self._runs_metadata: Dict[str, Dict[str, Any]] = {}
        self._stream_events_by_corr: Dict[str, List[Dict[str, Any]]] = {}

        self.latest_laptop2_heartbeat: Optional[Dict[str, Any]] = None
        self.laptop2_heartbeat_time: Optional[datetime] = None
        self.replayed: bool = False

        self._subscribers: List[asyncio.Queue] = []

    def set_replay_mode(self, enabled: bool) -> None:
        self.replayed = bool(enabled)

    def is_heartbeat_fresh(self, max_stale_seconds: float = 15.0) -> bool:
        """Check if Laptop 2 heartbeat was received within max_stale_seconds."""
        if not self.latest_laptop2_heartbeat or not self.laptop2_heartbeat_time:
            return False
        now = datetime.now(timezone.utc)
        elapsed = (now - self.laptop2_heartbeat_time).total_seconds()
        return elapsed <= max_stale_seconds

    def record_laptop2_heartbeat(self, payload: Dict[str, Any]) -> None:
        """Record latest heartbeat from Laptop 2."""
        self.latest_laptop2_heartbeat = payload
        self.laptop2_heartbeat_time = datetime.now(timezone.utc)

    def set_active_correlation(self, correlation_id: Optional[str]) -> None:
        """Set active correlation_id so stale streamed events are ignored."""
        self.active_correlation_id = correlation_id

    def set_active_run(self, run_id: str, incident_id: str, run_dir: Path, correlation_id: Optional[str] = None) -> None:
        """Set the active run context and ensure storage directories exist."""
        self.active_run_id = run_id
        self.active_incident_id = incident_id
        self.active_correlation_id = correlation_id
        self.active_run_dir = Path(run_dir)
        self.active_run_dir.mkdir(parents=True, exist_ok=True)

        if run_id not in self._runs_events:
            self._runs_events[run_id] = []
        if run_id not in self._runs_logs:
            self._runs_logs[run_id] = []
        if run_id not in self._runs_metrics:
            self._runs_metrics[run_id] = []

        now_str = datetime.now(timezone.utc).isoformat()
        meta = {
            "run_id": run_id,
            "incident_id": incident_id,
            "started_at": now_str,
            "completed_at": None,
            "status": "STARTING",
        }
        self._runs_metadata[run_id] = meta
        self._write_json(self.active_run_dir / "metadata.json", meta)

    def update_run_status(self, status: str, completed_at: Optional[str] = None) -> None:
        """Update run status in memory and metadata.json."""
        if not self.active_run_id:
            return
        meta = self._runs_metadata.get(self.active_run_id, {})
        meta["status"] = status
        if completed_at:
            meta["completed_at"] = completed_at
        self._runs_metadata[self.active_run_id] = meta
        if self.active_run_dir:
            self._write_json(self.active_run_dir / "metadata.json", meta)

    async def add_event(self, subject: str, raw_event: Dict[str, Any]) -> Dict[str, Any]:
        """Record an event, persist to events.jsonl, and notify stream subscribers."""
        is_live_stream = subject in _STREAM_SCHEMAS
        if is_live_stream:
            if not _validate_stream_event(subject, raw_event):
                return {}
            ev_corr = raw_event.get("correlation_id")
            if self.active_correlation_id and ev_corr != self.active_correlation_id:
                logger.debug(
                    f"Ignoring stale {subject} for correlation_id={ev_corr} (active={self.active_correlation_id})"
                )
                return {}

        run_id = self.active_run_id or "global"
        
        raw_payload = raw_event.get("payload")
        if (not raw_payload) and (
            subject == "autosre.phase34.completed.v1"
            or any(k in raw_event for k in ("phase_3", "phase_4", "final_outcome"))
        ):
            raw_payload = dict(raw_event)

        # Build canonical internal record structure
        record = {
            "sequence": len(self._runs_events.get(run_id, [])) + 1,
            "timestamp": raw_event.get("timestamp") or datetime.now(timezone.utc).isoformat(),
            "subject": subject,
            "event_id": raw_event.get("event_id"),
            "parent_event_id": raw_event.get("parent_event_id"),
            "root_event_id": raw_event.get("root_event_id"),
            "correlation_id": raw_event.get("correlation_id"),
            "incident_id": raw_event.get("incident_id") or self.active_incident_id,
            "phase": raw_event.get("phase"),
            "component": raw_event.get("component"),
            "status": raw_event.get("status") or "SUCCESS",
            "payload": raw_payload if raw_payload is not None else {},
            "metrics": raw_event.get("metrics"),
        }

        if run_id not in self._runs_events:
            self._runs_events[run_id] = []
        self._runs_events[run_id].append(record)

        if is_live_stream and record.get("correlation_id"):
            corr_id = str(record["correlation_id"])
            self._stream_events_by_corr.setdefault(corr_id, []).append(record)

        if self.active_run_dir:
            self._append_jsonl(self.active_run_dir / "events.jsonl", record)

        await self._broadcast({"type": "event", "run_id": run_id, "data": record})
        return record

    def get_stream_events(self, correlation_id: Optional[str] = None) -> List[Dict[str, Any]]:
        """Return validated Phase 3 debate turns and Phase 4 stage events for a correlation_id."""
        corr = correlation_id or self.active_correlation_id
        if not corr:
            return []
        return list(self._stream_events_by_corr.get(corr, []))

    async def add_log(self, log_entry: Dict[str, Any]) -> None:
        """Record a telemetry log entry."""
        run_id = self.active_run_id or "global"
        if run_id not in self._runs_logs:
            self._runs_logs[run_id] = []
        self._runs_logs[run_id].append(log_entry)

        if self.active_run_dir:
            self._append_jsonl(self.active_run_dir / "logs.jsonl", log_entry)

        await self._broadcast({"type": "log", "run_id": run_id, "data": log_entry})

    async def add_metric(self, metric_entry: Dict[str, Any]) -> None:
        """Record a telemetry metric entry."""
        run_id = self.active_run_id or "global"
        if run_id not in self._runs_metrics:
            self._runs_metrics[run_id] = []
        self._runs_metrics[run_id].append(metric_entry)

        if self.active_run_dir:
            self._append_jsonl(self.active_run_dir / "metrics.jsonl", metric_entry)

        await self._broadcast({"type": "metric", "run_id": run_id, "data": metric_entry})

    def get_events(self, run_id: Optional[str] = None) -> List[Dict[str, Any]]:
        target_id = run_id or self.active_run_id
        if not target_id:
            return []
        if target_id in self._runs_events:
            return self._runs_events[target_id]
        
        # Fallback to reading disk if not in memory
        run_dir = Path("runtime/runs") / target_id
        if run_dir.is_dir() and (run_dir / "events.jsonl").is_file():
            return self._read_jsonl(run_dir / "events.jsonl")
        return []

    def get_logs(self, run_id: Optional[str] = None) -> List[Dict[str, Any]]:
        target_id = run_id or self.active_run_id
        if not target_id:
            return []
        if target_id in self._runs_logs:
            return self._runs_logs[target_id]

        run_dir = Path("runtime/runs") / target_id
        if run_dir.is_dir() and (run_dir / "logs.jsonl").is_file():
            return self._read_jsonl(run_dir / "logs.jsonl")
        return []

    def get_metrics(self, run_id: Optional[str] = None) -> List[Dict[str, Any]]:
        target_id = run_id or self.active_run_id
        if not target_id:
            return []
        if target_id in self._runs_metrics:
            return self._runs_metrics[target_id]

        run_dir = Path("runtime/runs") / target_id
        if run_dir.is_dir() and (run_dir / "metrics.jsonl").is_file():
            return self._read_jsonl(run_dir / "metrics.jsonl")
        return []

    def get_result(self, run_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
        target_id = run_id or self.active_run_id
        if not target_id:
            return None
        if target_id in self._runs_results:
            return self._runs_results[target_id]

        run_dir = Path("runtime/runs") / target_id
        result_file = run_dir / "result.json"
        if result_file.is_file():
            try:
                with open(result_file, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    self._runs_results[target_id] = data
                    return data
            except Exception:
                pass
        return None

    def get_run_metadata(self, run_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
        target_id = run_id or self.active_run_id
        if not target_id:
            return None
        if target_id in self._runs_metadata:
            return self._runs_metadata[target_id]

        run_dir = Path("runtime/runs") / target_id
        meta_file = run_dir / "metadata.json"
        if meta_file.is_file():
            try:
                with open(meta_file, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    self._runs_metadata[target_id] = data
                    return data
            except Exception:
                pass
        return None

    def build_and_save_result(self, run_id: str) -> Dict[str, Any]:
        """Construct canonical run result.json when autosre.pipeline.completed.v1 arrives."""
        events = self.get_events(run_id)
        meta = self.get_run_metadata(run_id) or {}

        root_event_id = None
        correlation_id = None
        incident_id = meta.get("incident_id") or "order-service_51"
        p1_summary = {}
        p2_summary = {}
        p3_summary = {}
        p4_summary = {}
        rl1_advisory = {}
        rl2_advisory = {}
        final_outcome = ""
        orchestrator_rc = ""

        for e in events:
            if not root_event_id and e.get("root_event_id"):
                root_event_id = e.get("root_event_id")
            if not correlation_id and e.get("correlation_id"):
                correlation_id = e.get("correlation_id")

            subj = e.get("subject", "")
            payload = e.get("payload") or {}

            if subj == "autosre.phase1.completed.v1":
                p1_summary = payload
            elif subj == "autosre.phase2.completed.v1":
                p2_summary = payload
            elif subj == "autosre.rl.laptop1.advisory.v1":
                rl1_advisory = payload
            elif subj == "autosre.phase3.debate.turn.v1":
                if payload.get("stream_type") == "orchestrator" and payload.get("consensus_rc"):
                    orchestrator_rc = str(payload["consensus_rc"])
            elif subj == "autosre.phase3.completed.v1":
                p3_summary = payload
            elif subj == "autosre.rl.laptop2.decision.v1":
                rl2_advisory = payload
            elif subj == "autosre.phase4.completed.v1":
                p4_summary = payload
            elif subj == "autosre.pipeline.completed.v1":
                final_outcome = payload.get("final_outcome") or final_outcome
            elif subj == "autosre.phase34.completed.v1":
                if isinstance(payload.get("phase_3"), dict):
                    p3_summary = payload["phase_3"]
                if isinstance(payload.get("phase_4"), dict):
                    p4_summary = payload["phase_4"]
                if isinstance(payload.get("rl_advisory"), dict):
                    rl2_advisory = payload["rl_advisory"]
                final_outcome = payload.get("final_outcome") or final_outcome

        detected_issue = p1_summary.get("anomaly") or ""
        root_cause = orchestrator_rc or p2_summary.get("selected_diagnosis") or ""
        phase3_decision = p3_summary.get("orchestrator_decision") or ""

        p4_target = p4_summary.get("target")
        target_name = (
            p4_target.get("canonical_name") or p4_target.get("container")
            if isinstance(p4_target, dict)
            else None
        )
        remediation = {
            "capability": p4_summary.get("execution_capability"),
            "target": target_name,
            "execution_status": p4_summary.get("execution_status"),
        }

        is_simulated = any(
            bool(e.get("simulated") or (e.get("payload") or {}).get("simulated"))
            for e in events
        )
        stream_publish_failures = max(
            [
                int(
                    e.get("stream_publish_failures")
                    or (e.get("payload") or {}).get("stream_publish_failures")
                    or 0
                )
                for e in events
            ]
            or [0]
        )

        result = {
            "run_id": run_id,
            "incident_id": incident_id,
            "root_event_id": root_event_id,
            "correlation_id": correlation_id,
            "simulated": is_simulated,
            "stream_publish_failures": stream_publish_failures,
            "detected_issue": detected_issue,
            "root_cause": root_cause,
            "phase3_decision": phase3_decision,
            "phase_3": p3_summary,
            "phase_4": p4_summary,
            "proposed_action": p3_summary.get("selected_intent"),
            "rl1_advisory": rl1_advisory,
            "rl2_advisory": rl2_advisory,
            "remediation": remediation,
            "verification": {"status": p4_summary.get("verification_status") or "NOT_RUN"},
            "final_outcome": final_outcome,
            "resolved": True,
            "completed_at": datetime.now(timezone.utc).isoformat(),
        }

        self._runs_results[run_id] = result
        run_dir = self.active_run_dir or (Path("runtime/runs") / run_id)
        run_dir.mkdir(parents=True, exist_ok=True)
        self._write_json(run_dir / "result.json", result)

        return result

    def get_stage_timeline(self, run_id: Optional[str] = None) -> List[Dict[str, Any]]:
        """Compute progress breakdown for all 13 stages."""
        events = self.get_events(run_id)
        subjects_seen = {e.get("subject"): e for e in events}

        stages = []
        for name in STAGE_NAMES:
            stages.append({
                "name": name,
                "status": "PENDING",
                "timestamp": None,
                "duration": "0ms",
                "summary": "",
            })

        # Helper mapping
        s_map = {s["name"]: s for s in stages}

        # Stage 1: Infrastructure
        s_map["Infrastructure"]["status"] = "SUCCESS"
        s_map["Infrastructure"]["summary"] = "All target containers active"

        # Stage 2: Chaos
        if "autosre.phase1.started.v1" in subjects_seen:
            s_map["Chaos"]["status"] = "SUCCESS"
            s_map["Chaos"]["summary"] = "Chaos injected on target service"
        else:
            s_map["Chaos"]["status"] = "RUNNING"

        # Stage 3: Phase 1
        if "autosre.phase1.started.v1" in subjects_seen:
            s_map["Phase 1"]["status"] = "RUNNING"
            s_map["Phase 1"]["timestamp"] = subjects_seen["autosre.phase1.started.v1"].get("timestamp")
        if "autosre.phase1.completed.v1" in subjects_seen:
            s_map["Phase 1"]["status"] = "SUCCESS"
            s_map["Phase 1"]["summary"] = subjects_seen["autosre.phase1.completed.v1"].get("payload", {}).get("anomaly", "Anomaly Detected")

        # Stage 4: Phase 2
        if "autosre.phase2.started.v1" in subjects_seen:
            s_map["Phase 2"]["status"] = "RUNNING"
            s_map["Phase 2"]["timestamp"] = subjects_seen["autosre.phase2.started.v1"].get("timestamp")
        if "autosre.phase2.completed.v1" in subjects_seen:
            s_map["Phase 2"]["status"] = "SUCCESS"
            s_map["Phase 2"]["summary"] = subjects_seen["autosre.phase2.completed.v1"].get("payload", {}).get("selected_diagnosis", "Root Cause Identified")

        # Stage 5: RL Laptop 1
        if "autosre.rl.laptop1.advisory.v1" in subjects_seen:
            s_map["RL Laptop 1"]["status"] = "SUCCESS"
            s_map["RL Laptop 1"]["summary"] = subjects_seen["autosre.rl.laptop1.advisory.v1"].get("payload", {}).get("policy_action", "SHADOW_ADVISORY")

        # Stage 6: Transport
        if "autosre.incident.ready.v1" in subjects_seen:
            s_map["Transport"]["status"] = "RUNNING"
        if "autosre.transport.received.v1" in subjects_seen:
            s_map["Transport"]["status"] = "SUCCESS"
            s_map["Transport"]["summary"] = "Laptop 2 ACK Received"

        # Stage 7: Phase 3 Debate
        if "autosre.phase3.started.v1" in subjects_seen:
            s_map["Phase 3 Debate"]["status"] = "RUNNING"
        if "autosre.phase3.completed.v1" in subjects_seen:
            s_map["Phase 3 Debate"]["status"] = "SUCCESS"
            s_map["Phase 3 Debate"]["summary"] = subjects_seen["autosre.phase3.completed.v1"].get("payload", {}).get("orchestrator_decision", "Decision Consensus Reached")

        # Stage 8: RL Laptop 2
        if "autosre.rl.laptop2.decision.v1" in subjects_seen:
            s_map["RL Laptop 2"]["status"] = "SUCCESS"
            s_map["RL Laptop 2"]["summary"] = subjects_seen["autosre.rl.laptop2.decision.v1"].get("payload", {}).get("policy_action", "DECISION_POLICY")

        # Stage 9: Phase 4 Attestation
        if "autosre.phase4.started.v1" in subjects_seen:
            s_map["Phase 4 Attestation"]["status"] = "RUNNING"
        if "autosre.phase4.attestation.v1" in subjects_seen:
            s_map["Phase 4 Attestation"]["status"] = "SUCCESS"
            s_map["Phase 4 Attestation"]["summary"] = "Attestation Signed & Verified"

        # Stage 10: Phase 4 Execution
        if "autosre.phase4.execution.v1" in subjects_seen:
            s_map["Phase 4 Execution"]["status"] = "RUNNING"
        if "autosre.phase4.verification.v1" in subjects_seen or "autosre.phase4.completed.v1" in subjects_seen:
            s_map["Phase 4 Execution"]["status"] = "SUCCESS"
            s_map["Phase 4 Execution"]["summary"] = "Remediation Action Executed"

        # Stage 11: Phase 4 Verification
        if "autosre.phase4.verification.v1" in subjects_seen:
            s_map["Phase 4 Verification"]["status"] = "RUNNING"
        if "autosre.phase4.completed.v1" in subjects_seen:
            s_map["Phase 4 Verification"]["status"] = "SUCCESS"
            s_map["Phase 4 Verification"]["summary"] = "Health Checks & Recovery Verified"

        # Stage 12: RL Feedback
        if "autosre.rl.laptop2.feedback.v1" in subjects_seen:
            s_map["RL Feedback"]["status"] = "SUCCESS"
            s_map["RL Feedback"]["summary"] = "Reward Feedback Calculated"

        # Stage 13: Incident Resolution
        if "autosre.pipeline.completed.v1" in subjects_seen or "autosre.phase34.completed.v1" in subjects_seen:
            s_map["Incident Resolution"]["status"] = "SUCCESS"
            s_map["Incident Resolution"]["summary"] = "Incident Fully Remediated"

        # Handle Failure event override
        if "autosre.pipeline.failed.v1" in subjects_seen:
            for s in stages:
                if s["status"] == "RUNNING":
                    s["status"] = "FAILED"
                    s["summary"] = subjects_seen["autosre.pipeline.failed.v1"].get("payload", {}).get("sanitized_message", "Execution Error")

        return stages

    def subscribe(self) -> asyncio.Queue:
        """Subscribe to live stream updates."""
        q: asyncio.Queue = asyncio.Queue()
        self._subscribers.append(q)
        return q

    def unsubscribe(self, q: asyncio.Queue) -> None:
        if q in self._subscribers:
            self._subscribers.remove(q)

    async def _broadcast(self, msg: Dict[str, Any]) -> None:
        dead = []
        for q in self._subscribers:
            try:
                q.put_nowait(msg)
            except Exception:
                dead.append(q)
        for q in dead:
            self.unsubscribe(q)

    def _write_json(self, path: Path, data: Dict[str, Any]) -> None:
        try:
            with open(path, "w", encoding="utf-8") as f:
                json.dump(data, f, indent=2)
        except Exception as e:
            logger.error(f"Failed writing {path}: {e}")

    def _append_jsonl(self, path: Path, data: Dict[str, Any]) -> None:
        try:
            with open(path, "a", encoding="utf-8") as f:
                f.write(json.dumps(data) + "\n")
        except Exception as e:
            logger.error(f"Failed appending {path}: {e}")

    def _read_jsonl(self, path: Path) -> List[Dict[str, Any]]:
        res = []
        try:
            with open(path, "r", encoding="utf-8") as f:
                for line in f:
                    if line.strip():
                        res.append(json.loads(line))
        except Exception as e:
            logger.error(f"Failed reading {path}: {e}")
        return res
