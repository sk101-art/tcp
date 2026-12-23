"""Unified Live Snapshot Collector for Auto-SRE (Part B)."""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import subprocess
import time
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional

import httpx

logger = logging.getLogger("live_snapshot")

PROJECT_ROOT = Path(__file__).resolve().parent.parent
STALE_AFTER_SECONDS = 15.0
HISTORY_MAX_POINTS = 120  # 10 minutes at 5s interval

DEFAULT_ACTUATOR_TARGETS = {
    "api-gateway": os.environ.get("ACTUATOR_API_GATEWAY_URL", "http://127.0.0.1:8080/actuator/health"),
    "auth-service": os.environ.get("ACTUATOR_AUTH_SERVICE_URL", "http://127.0.0.1:8081/actuator/health"),
    "order-service": os.environ.get("ACTUATOR_ORDER_SERVICE_URL", "http://127.0.0.1:8082/actuator/health"),
    "payment-service": os.environ.get("ACTUATOR_PAYMENT_SERVICE_URL", "http://127.0.0.1:8083/actuator/health"),
}


def _iso_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse_pct(val: Any) -> Optional[float]:
    if val is None:
        return None
    s = str(val).strip().rstrip("%")
    try:
        return round(float(s), 2)
    except ValueError:
        return None


def _parse_mem_usage(val: Any) -> Dict[str, Optional[float]]:
    """Parse Docker stats MemUsage string like '123.4MiB / 512MiB' -> used_mb, limit_mb."""
    if not val:
        return {"used_mb": None, "limit_mb": None}
    parts = str(val).split("/")
    if len(parts) != 2:
        return {"used_mb": None, "limit_mb": None}

    def to_mb(token: str) -> Optional[float]:
        m = re.match(r"^\s*([0-9.]+)\s*([KMGTP]?i?B)\s*$", token.strip(), re.IGNORECASE)
        if not m:
            return None
        num = float(m.group(1))
        unit = m.group(2).lower()
        mult = {
            "b": 1 / (1024 * 1024),
            "kb": 1 / 1000,
            "kib": 1 / 1024,
            "mb": 1.0,
            "mib": 1.0,
            "gb": 1024.0,
            "gib": 1024.0,
        }.get(unit, 1.0)
        return round(num * mult, 2)

    return {"used_mb": to_mb(parts[0]), "limit_mb": to_mb(parts[1])}


def _run_cmd_json_lines(args: List[str], timeout_s: float = 4.0) -> List[Dict[str, Any]]:
    proc = subprocess.run(
        args,
        cwd=str(PROJECT_ROOT),
        capture_output=True,
        text=True,
        timeout=timeout_s,
        encoding="utf-8",
        errors="replace",
    )
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or f"Command exited {proc.returncode}")
    out: List[Dict[str, Any]] = []
    text = proc.stdout.strip()
    if not text:
        return out
    if text.startswith("["):
        parsed = json.loads(text)
        return [x for x in parsed if isinstance(x, dict)]
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        obj = json.loads(line)
        if isinstance(obj, dict):
            out.append(obj)
    return out


class LiveSnapshotService:
    """Collects real container, actuator, Prometheus, Ollama, NATS, and run/incident state."""

    def __init__(self, store: Any = None, controller: Any = None) -> None:
        self.store = store
        self.controller = controller
        self._running = False
        self._tasks: List[asyncio.Task] = []
        self._docker_stats_busy = False

        # Per-source timestamps & last good data
        self._sources: Dict[str, Dict[str, Any]] = {}
        self._containers: Dict[str, Dict[str, Any]] = {}
        self._history: Dict[str, Deque[Dict[str, Any]]] = {}
        self._actuators: Dict[str, Dict[str, Any]] = {}
        self._prom: Dict[str, Dict[str, Any]] = {}
        self._ollama: Dict[str, Any] = {"models": [], "reachable": False}
        self._nats: Dict[str, Any] = {"connected": False, "heartbeat_age_seconds": None, "laptop2_healthy": False}
        self._incidents: List[Dict[str, Any]] = []
        self._last_snapshot_sig: str = ""
        self._last_full_push: float = 0.0

    def _mark_source_ok(self, name: str) -> None:
        now = time.time()
        self._sources[name] = {
            "last_ok_epoch": now,
            "measured_at": _iso_now(),
            "stale": False,
            "error": None,
        }

    def _mark_source_err(self, name: str, err: str) -> None:
        entry = self._sources.setdefault(
            name,
            {"last_ok_epoch": None, "measured_at": None, "stale": True, "error": err},
        )
        entry["stale"] = True
        entry["error"] = err

    def _source_meta(self, name: str) -> Dict[str, Any]:
        now = time.time()
        entry = self._sources.get(name)
        if not entry or entry.get("last_ok_epoch") is None:
            return {
                "measured_at": None,
                "age_seconds": None,
                "stale": True,
                "error": (entry or {}).get("error") or "not yet measured",
            }
        age = round(max(0.0, now - float(entry["last_ok_epoch"])), 1)
        stale = bool(entry.get("stale")) or age > STALE_AFTER_SECONDS
        return {
            "measured_at": entry.get("measured_at"),
            "age_seconds": age,
            "stale": stale,
            "error": entry.get("error"),
        }

    async def collect_docker_stats_once(self) -> None:
        if self._docker_stats_busy:
            return
        self._docker_stats_busy = True
        try:
            rows = await asyncio.to_thread(
                _run_cmd_json_lines,
                ["docker", "stats", "--no-stream", "--format", "{{json .}}"],
                8.0,
            )
            now_iso = _iso_now()
            now_epoch = time.time()
            seen = set()
            for row in rows:
                name = str(row.get("Name") or row.get("Container") or "").strip()
                if not name:
                    continue
                seen.add(name)
                cpu = _parse_pct(row.get("CPUPerc"))
                mem_pct = _parse_pct(row.get("MemPerc"))
                mem_parsed = _parse_mem_usage(row.get("MemUsage"))
                c = self._containers.setdefault(name, {"name": name})
                c.update(
                    {
                        "cpu_pct": cpu,
                        "mem_pct": mem_pct,
                        "mem_used_mb": mem_parsed["used_mb"],
                        "mem_limit_mb": mem_parsed["limit_mb"],
                        "net_io": row.get("NetIO"),
                        "measured_at": now_iso,
                    }
                )
                hist = self._history.setdefault(name, deque(maxlen=HISTORY_MAX_POINTS))
                prom = self._prom.get(name, {})
                hist.append(
                    {
                        "ts": now_iso,
                        "epoch": round(now_epoch, 1),
                        "cpu_pct": cpu,
                        "mem_pct": mem_pct,
                        "p95_ms": prom.get("p95_ms"),
                        "err_rate": prom.get("err_rate"),
                    }
                )
            self._mark_source_ok("docker_stats")
        except Exception as exc:
            self._mark_source_err("docker_stats", str(exc))
        finally:
            self._docker_stats_busy = False

    async def collect_compose_ps_once(self) -> None:
        compose_files = [
            PROJECT_ROOT / "laptop1" / "docker-compose.yml",
        ]
        try:
            all_rows: List[Dict[str, Any]] = []
            for cf in compose_files:
                if not cf.is_file():
                    continue
                rows = await asyncio.to_thread(
                    _run_cmd_json_lines,
                    ["docker", "compose", "-f", str(cf), "ps", "--all", "--format", "json"],
                    4.0,
                )
                all_rows.extend(rows)

            now_iso = _iso_now()
            for row in all_rows:
                name = str(row.get("Service") or row.get("Name") or "").strip()
                if not name:
                    continue
                state = str(row.get("State") or "").lower()
                health = str(row.get("Health") or "").lower()
                status_str = str(row.get("Status") or "")
                if "paused" in state or "paused" in status_str.lower():
                    eff_health = "paused"
                elif state in ("exited", "dead", "stopped"):
                    eff_health = "down"
                elif health == "unhealthy":
                    eff_health = "degraded"
                elif state == "running":
                    eff_health = "healthy"
                else:
                    eff_health = state or "unknown"

                c = self._containers.setdefault(name, {"name": name})
                c.update(
                    {
                        "service": name,
                        "docker_state": state,
                        "docker_status": status_str,
                        "health": eff_health,
                        "restarts": row.get("Restarts", c.get("restarts", 0)),
                        "compose_measured_at": now_iso,
                    }
                )
            self._mark_source_ok("compose_ps")
        except Exception as exc:
            self._mark_source_err("compose_ps", str(exc))

    async def collect_actuators_once(self) -> None:
        now_iso = _iso_now()
        any_ok = False
        last_err = None
        async with httpx.AsyncClient(timeout=2.0) as client:
            for svc, url in DEFAULT_ACTUATOR_TARGETS.items():
                t0 = time.perf_counter()
                try:
                    resp = await client.get(url)
                    lat_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                    data = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
                    st = str(data.get("status") or ("UP" if resp.status_code == 200 else "DOWN")).upper()
                    self._actuators[svc] = {
                        "status": st,
                        "http_status": resp.status_code,
                        "probe_latency_ms": lat_ms,
                        "measured_at": now_iso,
                        "stale": False,
                    }
                    any_ok = True
                except Exception as exc:
                    lat_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                    last_err = f"{svc}: {type(exc).__name__}"
                    prev = self._actuators.get(svc)
                    self._actuators[svc] = {
                        "status": "DOWN",
                        "http_status": None,
                        "probe_latency_ms": lat_ms,
                        "measured_at": now_iso,
                        "stale": False if prev is None else False,
                        "error": type(exc).__name__,
                    }
        if any_ok:
            self._mark_source_ok("actuators")
        else:
            self._mark_source_err("actuators", last_err or "all actuator probes failed")

    async def collect_prometheus_once(self) -> None:
        prom_url = os.environ.get("PROMETHEUS_URL", "http://127.0.0.1:9090").rstrip("/")
        now_iso = _iso_now()
        p95_q = 'histogram_quantile(0.95, sum(rate(http_server_requests_seconds_bucket[1m])) by (le, job)) * 1000'
        err_q = 'sum(rate(http_server_requests_seconds_count{status=~"5.."}[1m])) by (job) / clamp_min(sum(rate(http_server_requests_seconds_count[1m])) by (job), 1e-9)'
        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                r1, r2 = await asyncio.gather(
                    client.get(f"{prom_url}/api/v1/query", params={"query": p95_q}),
                    client.get(f"{prom_url}/api/v1/query", params={"query": err_q}),
                )
                r1.raise_for_status()
                r2.raise_for_status()
                d1 = r1.json().get("data", {}).get("result", [])
                d2 = r2.json().get("data", {}).get("result", [])
            for item in d1:
                job = str((item.get("metric") or {}).get("job") or "").strip()
                if not job:
                    continue
                try:
                    val = float(item["value"][1])
                    p95_val = None if (val != val) else round(val, 2)
                except Exception:
                    p95_val = None
                self._prom.setdefault(job, {})["p95_ms"] = p95_val
                self._prom[job]["measured_at"] = now_iso
            for item in d2:
                job = str((item.get("metric") or {}).get("job") or "").strip()
                if not job:
                    continue
                try:
                    val = float(item["value"][1])
                    err_val = None if (val != val) else round(val, 4)
                except Exception:
                    err_val = None
                self._prom.setdefault(job, {})["err_rate"] = err_val
                self._prom[job]["measured_at"] = now_iso
            self._mark_source_ok("prometheus")
        except Exception as exc:
            self._mark_source_err("prometheus", str(exc))

    async def collect_ollama_once(self) -> None:
        base_url = os.environ.get("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
        now_iso = _iso_now()
        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                resp = await client.get(f"{base_url}/api/ps")
                resp.raise_for_status()
                data = resp.json()
            models_out = []
            for m in data.get("models") or []:
                size = float(m.get("size") or 0)
                vram = float(m.get("size_vram") or 0)
                gpu_pct = round((vram / size) * 100.0, 1) if size > 0 else 0.0
                cpu_pct = round(max(0.0, 100.0 - gpu_pct), 1)
                models_out.append(
                    {
                        "name": m.get("name"),
                        "model": m.get("model"),
                        "size_bytes": int(size),
                        "size_vram_bytes": int(vram),
                        "gpu_pct": gpu_pct,
                        "cpu_pct": cpu_pct,
                        "processor": f"{int(gpu_pct)}% GPU" if cpu_pct == 0 else f"{int(cpu_pct)}%/{int(gpu_pct)}% CPU/GPU",
                    }
                )
            self._ollama = {"reachable": True, "models": models_out, "measured_at": now_iso}
            self._mark_source_ok("ollama")
        except Exception as exc:
            self._ollama = {"reachable": False, "models": self._ollama.get("models", []), "measured_at": now_iso}
            self._mark_source_err("ollama", str(exc))

    def collect_nats_and_incidents_once(self) -> None:
        now_iso = _iso_now()
        if self.store is not None:
            hb_time = getattr(self.store, "laptop2_heartbeat_time", None)
            age_s: Optional[float] = None
            if hb_time is not None:
                age_s = round(max(0.0, (datetime.now(timezone.utc) - hb_time).total_seconds()), 1)
            self._nats = {
                "connected": bool(getattr(self.controller, "nats_connected", False)) if self.controller else False,
                "heartbeat_age_seconds": age_s,
                "laptop2_healthy": bool(self.store.is_heartbeat_fresh(15.0)) if hasattr(self.store, "is_heartbeat_fresh") else False,
                "measured_at": now_iso,
            }
            self._mark_source_ok("nats")

        for cand in (
            PROJECT_ROOT / "laptop1" / "data" / "processed_incidents.json",
            PROJECT_ROOT / "laptop1" / "frontend_data" / "processed_incidents.json",
        ):
            if cand.is_file():
                try:
                    with open(cand, "r", encoding="utf-8") as f:
                        raw = json.load(f)
                    items = raw if isinstance(raw, list) else (raw.get("incidents") or raw.get("data") or [])
                    if isinstance(items, list):
                        self._incidents = items[:20]
                        self._mark_source_ok("incidents")
                    break
                except Exception as exc:
                    self._mark_source_err("incidents", str(exc))

    def get_snapshot(self) -> Dict[str, Any]:
        now_iso = _iso_now()
        sources_meta = {
            name: self._source_meta(name)
            for name in ("docker_stats", "compose_ps", "actuators", "prometheus", "ollama", "nats", "incidents")
        }

        all_names = sorted(
            set(self._containers.keys()) | set(self._actuators.keys()) | set(self._prom.keys())
        )
        containers_list: List[Dict[str, Any]] = []
        for name in all_names:
            c = dict(self._containers.get(name, {"name": name}))
            act = self._actuators.get(name)
            prom = self._prom.get(name)
            # Reconcile health from compose + actuator
            health = c.get("health") or "unknown"
            if health == "healthy" and act and act.get("status") == "DOWN":
                health = "degraded"
            elif health == "unknown" and act:
                health = "healthy" if act.get("status") == "UP" else "down"

            containers_list.append(
                {
                    "name": name,
                    "health": health,
                    "docker_state": c.get("docker_state"),
                    "docker_status": c.get("docker_status"),
                    "cpu_pct": c.get("cpu_pct"),
                    "mem_pct": c.get("mem_pct"),
                    "mem_used_mb": c.get("mem_used_mb"),
                    "mem_limit_mb": c.get("mem_limit_mb"),
                    "net_io": c.get("net_io"),
                    "restarts": c.get("restarts"),
                    "actuator_status": act.get("status") if act else None,
                    "probe_latency_ms": act.get("probe_latency_ms") if act else None,
                    "p95_ms": prom.get("p95_ms") if prom else None,
                    "err_rate": prom.get("err_rate") if prom else None,
                    "measured_at": c.get("measured_at") or (act or {}).get("measured_at") or c.get("compose_measured_at"),
                    "stale": sources_meta["docker_stats"]["stale"] and sources_meta["compose_ps"]["stale"],
                    "history": list(self._history.get(name, ())),
                }
            )

        current_run = self.store.get_current_run() if (self.store and hasattr(self.store, "get_current_run")) else {}
        top_inc = self._incidents[0] if self._incidents else None

        return {
            "as_of": now_iso,
            "sources": sources_meta,
            "containers": containers_list,
            "actuators": dict(self._actuators),
            "prometheus": dict(self._prom),
            "ollama": dict(self._ollama),
            "nats": dict(self._nats),
            "incidents": list(self._incidents),
            "top_incident": top_inc,
            "current_run": current_run,
        }

    async def _broadcast_if_needed(self, force_full: bool = False) -> None:
        if self.store is None or not hasattr(self.store, "_broadcast"):
            return
        snap = self.get_snapshot()
        now = time.monotonic()
        if force_full or (now - self._last_full_push >= 60.0):
            self._last_full_push = now
            await self.store._broadcast({"type": "snapshot.full", "snapshot": snap})
            return

        sig_obj = {
            "c": [
                (c["name"], c["health"], c["cpu_pct"], c["mem_pct"], c["actuator_status"], c["p95_ms"], c["err_rate"])
                for c in snap["containers"]
            ],
            "o": snap["ollama"].get("models"),
            "n": (snap["nats"].get("connected"), snap["nats"].get("laptop2_healthy")),
            "r": (snap["current_run"].get("run_id"), snap["current_run"].get("state")),
        }
        sig = json.dumps(sig_obj, sort_keys=True, default=str)
        if sig != self._last_snapshot_sig:
            self._last_snapshot_sig = sig
            await self.store._broadcast({"type": "snapshot.delta", "snapshot": snap})

    async def _loop(self, interval_s: float, fn: Any, is_async: bool = True) -> None:
        while self._running:
            try:
                if is_async:
                    await fn()
                else:
                    fn()
                await self._broadcast_if_needed()
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.debug(f"Snapshot loop error: {exc}")
            await asyncio.sleep(interval_s)

    async def start(self) -> None:
        if self._running:
            return
        self._running = True
        # Prime once immediately
        await asyncio.gather(
            self.collect_compose_ps_once(),
            self.collect_docker_stats_once(),
            self.collect_actuators_once(),
            self.collect_prometheus_once(),
            self.collect_ollama_once(),
            return_exceptions=True,
        )
        self.collect_nats_and_incidents_once()
        self._tasks = [
            asyncio.create_task(self._loop(5.0, self.collect_docker_stats_once, True)),
            asyncio.create_task(self._loop(5.0, self.collect_compose_ps_once, True)),
            asyncio.create_task(self._loop(5.0, self.collect_actuators_once, True)),
            asyncio.create_task(self._loop(10.0, self.collect_prometheus_once, True)),
            asyncio.create_task(self._loop(15.0, self.collect_ollama_once, True)),
            asyncio.create_task(self._loop(5.0, self.collect_nats_and_incidents_once, False)),
        ]

    async def stop(self) -> None:
        self._running = False
        for t in self._tasks:
            t.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()
