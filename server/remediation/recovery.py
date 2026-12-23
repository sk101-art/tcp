"""WP4 measured recovery verification, MTTR calculation, rollback, and RL feedback."""
from __future__ import annotations

import asyncio
import json
import subprocess
import time
import urllib.request
import uuid
from datetime import datetime, timezone
from typing import Any, Callable, Dict, Optional

from server.remediation.audit import RemediationAuditStore, publish_envelope
from server.remediation.promql import PromQLClient, SERVICE_ACTUATOR_PORTS
from shared.subjects import (
    AUTOSRE_RECOVERY_FAILED,
    AUTOSRE_RECOVERY_VERIFIED,
    AUTOSRE_RL_FEEDBACK,
)


def _parse_iso_ts(ts_str: Optional[str]) -> Optional[float]:
    if not ts_str:
        return None
    try:
        dt = datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
        return dt.timestamp()
    except Exception:
        return None


def verify_infrastructure(
    target: str,
    *,
    prom_client: Optional[PromQLClient] = None,
    runner: Any = subprocess.run,
) -> Dict[str, Any]:
    """
    Verify infrastructure health for a target:
    - Docker container running/healthy (if present locally)
    - Spring Boot /actuator/health == UP (for Java services)
    - Prometheus /api/v1/label/__name__/values & Micrometer metrics
    """
    client = prom_client or PromQLClient()
    snap = client.collect_health_snapshot(service=target)

    docker_status = "UNKNOWN"
    docker_ok = False
    try:
        proc = runner(
            ["docker", "inspect", "-f", "{{.State.Running}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}", target],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        if proc.returncode == 0:
            raw = (proc.stdout or "").strip()
            parts = raw.split("|", 1)
            running = parts[0].lower() == "true"
            health = parts[1].lower() if len(parts) > 1 else "none"
            docker_status = f"running={running},health={health}"
            docker_ok = running and health in ("healthy", "none")
    except Exception:
        pass

    actuator_ok = True
    if target in SERVICE_ACTUATOR_PORTS:
        actuator_ok = snap.get("actuator_health") == "UP"
        if prom_client is None and snap.get("probe_latency_s") is None:
            port = SERVICE_ACTUATOR_PORTS[target]
            t_probe = time.perf_counter()
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/actuator/health", timeout=6):
                    pass
                snap["probe_latency_s"] = round(time.perf_counter() - t_probe, 4)
            except Exception:
                snap["probe_latency_s"] = round(time.perf_counter() - t_probe, 4)

    prom_5xx = snap.get("http_5xx_rate_1m")
    prom_lat = snap.get("http_avg_latency_s")
    probe_lat = snap.get("probe_latency_s")
    metrics_breached = bool(
        (prom_5xx is not None and prom_5xx > 0.05)
        or (prom_lat is not None and prom_lat > 1.0)
        or (probe_lat is not None and probe_lat > 0.8)
    )

    if target in SERVICE_ACTUATOR_PORTS:
        healthy = actuator_ok and docker_ok and not metrics_breached
    else:
        healthy = (docker_ok or bool(snap.get("prometheus_reachable") and (snap.get("up") or 0) > 0)) and not metrics_breached

    return {
        "target": target,
        "healthy": healthy,
        "degraded": not healthy,
        "docker_status": docker_status,
        "snapshot": snap,
    }


def _is_before_degraded(
    before_check: Optional[Dict[str, Any]],
    before_snapshot: Optional[Dict[str, Any]],
) -> bool:
    """Return True only when pre-remediation check or metrics show degradation/threshold breach."""
    if before_check is not None:
        if "healthy" in before_check:
            return not bool(before_check["healthy"])
        if "degraded" in before_check:
            return bool(before_check["degraded"])
    if before_snapshot is not None:
        if before_snapshot.get("degraded") is True or before_snapshot.get("healthy") is False:
            return True
        if before_snapshot.get("actuator_health") == "DOWN":
            return True
        if (before_snapshot.get("http_5xx_rate_1m") or 0) > 0.05:
            return True
        if (before_snapshot.get("http_avg_latency_s") or 0) > 1.0:
            return True
        if (before_snapshot.get("probe_latency_s") or 0) > 0.8:
            return True
        if before_snapshot.get("up") == 0:
            return True
    return False


async def verify_recovery(
    *,
    action_id: str,
    target: str,
    incident_id: str = "",
    correlation_id: str = "",
    run_id: Optional[str] = None,
    detected_at: Optional[str] = None,
    before_check: Optional[Dict[str, Any]] = None,
    before_snapshot: Optional[Dict[str, Any]] = None,
    timeout_seconds: float = 90.0,
    poll_interval_seconds: float = 5.0,
    health_checker: Optional[Callable[[str], Dict[str, Any]]] = None,
    rollback_fn: Optional[Callable[[], Any]] = None,
    publisher: Any = None,
    audit_store: Optional[RemediationAuditStore] = None,
    root_event_id: Optional[str] = None,
    parent_event_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Poll health up to `timeout_seconds` (default 90s), measure MTTR,
    refuse to report VERIFIED unless `before` proves degradation (else NOT_APPLICABLE),
    publish autosre.recovery.verified.v1 or rollback + autosre.recovery.failed.v1,
    and publish RL feedback to autosre.rl.laptop2.feedback.v1.
    """
    checker = health_checker or verify_infrastructure
    start_wall = time.time()
    baseline_ts = _parse_iso_ts(detected_at) or start_wall
    if before_check is None and before_snapshot is None:
        before_check = checker(target)
    before = before_snapshot if before_snapshot is not None else (before_check or {}).get("snapshot", {})

    if not _is_before_degraded(before_check, before_snapshot):
        na_payload: Dict[str, Any] = {
            "action_id": action_id,
            "incident_id": incident_id,
            "correlation_id": correlation_id,
            "target": target,
            "status": "NOT_APPLICABLE",
            "reason": "No pre-remediation degradation or threshold breach observed",
            "mttr_seconds": None,
            "before": before,
            "after": before,
        }
        if audit_store is not None:
            audit_store.record(
                event_type="autosre.recovery.not_applicable.v1",
                correlation_id=correlation_id or None,
                action_id=action_id,
                payload=na_payload,
                run_id=run_id,
            )
        return na_payload

    deadline = time.monotonic() + timeout_seconds
    latest_check: Dict[str, Any] = {"target": target, "healthy": False, "snapshot": {}}
    recovered = False

    while True:
        latest_check = checker(target)
        if latest_check.get("healthy"):
            recovered = True
            break
        if time.monotonic() >= deadline:
            break
        await asyncio.sleep(min(poll_interval_seconds, max(0.05, deadline - time.monotonic())))

    end_wall = time.time()
    mttr_seconds = round(max(0.0, end_wall - baseline_ts), 3)
    after = latest_check.get("snapshot", {})

    if recovered:
        event_type = AUTOSRE_RECOVERY_VERIFIED
        status = "VERIFIED"
        payload: Dict[str, Any] = {
            "action_id": action_id,
            "incident_id": incident_id,
            "correlation_id": correlation_id,
            "target": target,
            "status": status,
            "mttr_seconds": mttr_seconds,
            "before": before,
            "after": after,
            "check": latest_check,
        }
        rl_reward = round(max(0.2, 1.0 - (mttr_seconds / max(timeout_seconds, 1.0)) * 0.5), 4)
    else:
        rollback_result = None
        if rollback_fn is not None:
            try:
                res = rollback_fn()
                if asyncio.iscoroutine(res):
                    res = await res
                rollback_result = res
            except Exception as exc:
                rollback_result = {"error": str(exc)}
        event_type = AUTOSRE_RECOVERY_FAILED
        status = "FAILED"
        payload = {
            "action_id": action_id,
            "incident_id": incident_id,
            "correlation_id": correlation_id,
            "target": target,
            "status": status,
            "mttr_seconds": mttr_seconds,
            "before": before,
            "after": after,
            "check": latest_check,
            "rollback": rollback_result,
        }
        rl_reward = -1.0

    if audit_store is not None:
        audit_store.record(
            event_type=event_type,
            correlation_id=correlation_id or None,
            action_id=action_id,
            payload=payload,
            run_id=run_id,
        )

    rl_payload = {
        "action_id": action_id,
        "incident_id": incident_id,
        "correlation_id": correlation_id,
        "target": target,
        "recovery_status": status,
        "mttr_seconds": mttr_seconds,
        "reward": rl_reward,
    }
    if audit_store is not None:
        audit_store.record(
            event_type=AUTOSRE_RL_FEEDBACK,
            correlation_id=correlation_id or None,
            action_id=action_id,
            payload=rl_payload,
            run_id=run_id,
        )

    if publisher is not None:
        from shared.event_envelope import build_event_envelope

        rec_env = build_event_envelope(
            event_type=event_type,
            root_event_id=root_event_id or f"evt_{uuid.uuid4().hex}",
            parent_event_id=parent_event_id,
            correlation_id=correlation_id or f"corr_{uuid.uuid4().hex}",
            incident_id=incident_id or "unknown",
            phase="RECOVERY",
            component="recovery_verifier",
            status=status,
            payload=payload,
            metrics={"mttr_seconds": mttr_seconds},
            engine="laptop1",
        )
        await publish_envelope(publisher, event_type, rec_env)

        rl_env = build_event_envelope(
            event_type=AUTOSRE_RL_FEEDBACK,
            root_event_id=root_event_id or f"evt_{uuid.uuid4().hex}",
            parent_event_id=rec_env.event_id,
            correlation_id=correlation_id or f"corr_{uuid.uuid4().hex}",
            incident_id=incident_id or "unknown",
            phase="RL",
            component="recovery_verifier",
            status="RECORDED",
            payload=rl_payload,
            metrics={"reward": rl_reward},
            engine="laptop1",
        )
        await publish_envelope(publisher, AUTOSRE_RL_FEEDBACK, rl_env)

    return payload
