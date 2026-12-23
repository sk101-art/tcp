"""Live telemetry signals, rolling 30-min healthy baselines, and degradation calculation."""
from __future__ import annotations

import json
import time
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional, Tuple

from server.business.dependency import propagate_degradation

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_BASELINES_PATH = PROJECT_ROOT / "runtime" / "business" / "baselines.json"
BASELINE_WINDOW_SECONDS = 1800.0
STALE_AFTER_SECONDS = 15.0

DOWN_HEALTH_STATES = {"paused", "down", "unhealthy", "stopped", "exited", "dead", "offline"}


def clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, float(val)))


def compute_service_degradation(
    health: str,
    p95_ms: float = 0.0,
    error_rate: float = 0.0,
    baseline_p95_ms: float = 0.0,
    baseline_error_rate: float = 0.0,
    k_per_sec: float = 0.07,
) -> Tuple[float, str]:
    """Return (degradation_fraction in [0,1], reason)."""
    h_low = (health or "unknown").strip().lower()
    if h_low in DOWN_HEALTH_STATES:
        return 1.0, f"health={h_low}"
    err_excess = clamp(error_rate - baseline_error_rate, 0.0, 1.0)
    extra_s = max(0.0, (p95_ms - baseline_p95_ms) / 1000.0) if baseline_p95_ms > 0.0 else 0.0
    if extra_s < 0.05:
        extra_s = 0.0
    lat_abandon = clamp(k_per_sec * extra_s, 0.0, 0.9)
    if err_excess >= lat_abandon and err_excess > 0.0:
        return round(err_excess, 4), f"error_rate_excess={err_excess:.3f}"
    if lat_abandon > 0.0:
        return round(lat_abandon, 4), f"latency_abandonment={lat_abandon:.3f} (p95={p95_ms:.0f}ms vs base={baseline_p95_ms:.0f}ms)"
    return 0.0, "healthy"


class SignalCollector:
    """Maintains rolling 30m healthy baselines and computes live degradation per service."""

    def __init__(self, baselines_path: Path = DEFAULT_BASELINES_PATH) -> None:
        self.baselines_path = baselines_path
        # service -> deque of (epoch_s, p95_ms, error_rate, req_per_min)
        self._samples: Dict[str, Deque[Tuple[float, float, float, float]]] = {}
        self._last_persist_s: float = 0.0
        self._load_baselines()

    def _load_baselines(self) -> None:
        if not self.baselines_path.exists():
            return
        try:
            data = json.loads(self.baselines_path.read_text(encoding="utf-8"))
            now = time.time()
            for svc, rows in (data.get("samples") or {}).items():
                dq: Deque[Tuple[float, float, float, float]] = deque(maxlen=400)
                for row in rows:
                    if isinstance(row, list) and len(row) == 4 and (now - float(row[0])) <= BASELINE_WINDOW_SECONDS:
                        dq.append((float(row[0]), float(row[1]), float(row[2]), float(row[3])))
                if dq:
                    self._samples[svc] = dq
        except Exception:
            pass

    def _maybe_persist(self, now: float) -> None:
        if (now - self._last_persist_s) < 60.0:
            return
        self._last_persist_s = now
        try:
            self.baselines_path.parent.mkdir(parents=True, exist_ok=True)
            payload = {
                "updated_at": datetime.now(timezone.utc).isoformat(),
                "samples": {svc: list(dq) for svc, dq in self._samples.items()},
            }
            self.baselines_path.write_text(json.dumps(payload), encoding="utf-8")
        except Exception:
            pass

    def record_healthy_sample(self, service: str, p95_ms: float, error_rate: float, req_per_min: float, now: Optional[float] = None) -> None:
        ts = now if now is not None else time.time()
        dq = self._samples.setdefault(service, deque(maxlen=400))
        dq.append((ts, float(p95_ms), float(error_rate), float(req_per_min)))
        while dq and (ts - dq[0][0]) > BASELINE_WINDOW_SECONDS:
            dq.popleft()
        self._maybe_persist(ts)

    def get_baseline(self, service: str, now: Optional[float] = None) -> Dict[str, float]:
        ts = now if now is not None else time.time()
        dq = self._samples.get(service)
        if not dq:
            return {"p95_ms": 0.0, "error_rate": 0.0, "req_per_min": 0.0, "sample_count": 0}
        valid = [r for r in dq if (ts - r[0]) <= BASELINE_WINDOW_SECONDS]
        if not valid:
            return {"p95_ms": 0.0, "error_rate": 0.0, "req_per_min": 0.0, "sample_count": 0}
        n = len(valid)
        return {
            "p95_ms": round(sum(r[1] for r in valid) / n, 2),
            "error_rate": round(sum(r[2] for r in valid) / n, 5),
            "req_per_min": round(sum(r[3] for r in valid) / n, 2),
            "sample_count": n,
        }

    def collect(
        self,
        snapshot: Optional[Dict[str, Any]],
        controller: Any = None,
        k_per_sec: float = 0.07,
        now: Optional[float] = None,
    ) -> Dict[str, Any]:
        """Extract measured signals, update healthy baselines, and propagate topology degradation."""
        ts_now = now if now is not None else time.time()
        snap = snapshot or {}
        containers = snap.get("containers") or []
        as_of_raw = snap.get("as_of")
        age_seconds: Optional[float] = None
        if as_of_raw:
            try:
                dt = datetime.fromisoformat(str(as_of_raw).replace("Z", "+00:00"))
                age_seconds = max(0.0, ts_now - dt.timestamp())
            except Exception:
                age_seconds = None

        sources = snap.get("sources") or {}
        docker_stale = bool((sources.get("docker_stats") or {}).get("stale", False))
        stale = (not containers) or docker_stale or (age_seconds is not None and age_seconds > STALE_AFTER_SECONDS)

        services_out: Dict[str, Dict[str, Any]] = {}
        direct_d: Dict[str, float] = {}
        health_map: Dict[str, str] = {}

        for c in containers:
            name = str(c.get("name") or "")
            if not name:
                continue
            health = str(c.get("health") or "unknown").lower()
            p95_ms = float(c.get("p95_ms") or 0.0)
            error_rate = float(c.get("error_rate") or 0.0)
            req_per_min = float(c.get("req_per_min") or 0.0)
            failing_rpm = float(c.get("failing_req_per_min") or 0.0)

            if health == "healthy" and error_rate <= 0.05:
                self.record_healthy_sample(name, p95_ms, error_rate, req_per_min, now=ts_now)

            base = self.get_baseline(name, now=ts_now)
            d_val, reason = compute_service_degradation(
                health=health,
                p95_ms=p95_ms,
                error_rate=error_rate,
                baseline_p95_ms=base["p95_ms"],
                baseline_error_rate=base["error_rate"],
                k_per_sec=k_per_sec,
            )
            affected_share = clamp(failing_rpm / req_per_min, 0.0, 1.0) if req_per_min > 0.0 else d_val
            direct_d[name] = d_val
            health_map[name] = health
            services_out[name] = {
                "name": name,
                "health": health,
                "p95_ms": p95_ms,
                "error_rate": error_rate,
                "req_per_min_measured": req_per_min,
                "cpu_pct": float(c.get("cpu_pct") or 0.0),
                "mem_pct": float(c.get("mem_pct") or 0.0),
                "baseline": base,
                "direct_d": d_val,
                "affected_share": round(affected_share, 4),
                "reason": reason,
                "measured_at": as_of_raw,
                "source": "measured",
            }

        prop = propagate_degradation(direct_d, health_by_service=health_map)
        for svc_name, eff_d in prop["effective_d"].items():
            if svc_name in services_out:
                services_out[svc_name]["effective_d"] = eff_d
            else:
                services_out[svc_name] = {
                    "name": svc_name,
                    "health": health_map.get(svc_name, "unknown"),
                    "direct_d": direct_d.get(svc_name, 0.0),
                    "effective_d": eff_d,
                    "affected_share": eff_d,
                    "source": "derived",
                }

        active_incident = None
        if controller is not None:
            try:
                cur = None
                if hasattr(controller, "get_current_run"):
                    cur = controller.get_current_run()
                elif getattr(controller, "current_run_id", None):
                    rid = controller.current_run_id
                    cur = {
                        "run_id": rid,
                        "incident_id": getattr(controller, "current_incident_id", None),
                        "state": getattr(controller, "state", None),
                        "demo_mode": "replay" if getattr(controller, "replay_mode", False) else "live",
                        "replayed": bool(getattr(controller, "replay_mode", False)),
                        "latest_action": controller.get_latest_action(rid) if hasattr(controller, "get_latest_action") else None,
                    }
                if cur and cur.get("state") not in (None, "IDLE", "STOPPED"):
                    action = cur.get("latest_action") or {}
                    dec = action.get("decision") or {}
                    rec = action.get("recovery") or {}
                    active_incident = {
                        "run_id": cur.get("run_id"),
                        "incident_id": cur.get("incident_id"),
                        "state": cur.get("state"),
                        "started_at": (cur.get("metadata") or {}).get("started_at"),
                        "completed_at": (cur.get("metadata") or {}).get("completed_at"),
                        "target_service": rec.get("target") or ((dec.get("plan") or [{}])[0].get("target") if dec.get("plan") else None),
                        "approval_status": dec.get("approval_status"),
                        "decision": dec.get("decision"),
                        "mttr_seconds": rec.get("mttr_seconds"),
                        "recovery_status": rec.get("status"),
                        "mode": cur.get("demo_mode") or "live",
                        "replayed": bool(cur.get("replayed")),
                    }
            except Exception:
                active_incident = None

        return {
            "measured_at": as_of_raw,
            "age_seconds": round(age_seconds, 2) if age_seconds is not None else None,
            "stale": stale,
            "services": services_out,
            "blast_radius": {
                "edges": prop["edges"],
                "affected_flows": prop["affected_flows"],
            },
            "active_incident": active_incident,
        }
