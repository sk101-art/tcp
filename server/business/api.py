"""Native Business Impact Engine API, 5s live sampler, and SSE emitter."""
from __future__ import annotations

import asyncio
import contextlib
import json
import os
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx
from aiohttp import web

from server.business.ledger import (
    generate_pdf_report,
    list_ledgers,
    load_ledger,
    monthly_summary,
    recompute_ledger,
    save_ledger,
    summarize_ledgers,
)
from server.business.model import (
    evaluate_burn_rate,
    evaluate_counterfactual_and_savings,
    integrate_samples_trapezoid,
)
from server.business.presets import PRESETS
from server.business.profile import load_profile, resolve_effective_profile, save_profile
from server.business.signals import SignalCollector


class BusinessImpactEngine:
    """Orchestrates live 5s sampling, ledger finalization, and what-if queries."""

    def __init__(
        self,
        snapshot_service: Any = None,
        controller: Any = None,
        knowledge_store: Any = None,
    ) -> None:
        self.snapshot_service = snapshot_service
        self.controller = controller
        self.knowledge_store = knowledge_store
        self.profile = load_profile()
        self.signals = SignalCollector()

        self._active_run_id: Optional[str] = None
        self._active_samples: List[Dict[str, Any]] = []
        self._active_peak_d: Dict[str, float] = {}
        self._finalized_runs: set[str] = set()
        self._task: Optional[asyncio.Task[None]] = None
        self._subscribers: List[asyncio.Queue[Dict[str, Any]]] = []

    def _currency_mult(self, prof: Optional[Dict[str, Any]] = None) -> float:
        p = prof or self.profile
        c = p["company"]
        return float(c.get("inr_per_usd") or 83.0) if c.get("currency") == "INR" else 1.0

    async def start(self) -> None:
        if self._task is None:
            self._task = asyncio.create_task(self._sample_loop())

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None

    async def _sample_loop(self) -> None:
        tick = 0
        while True:
            try:
                state = self.tick_once()
                is_active = bool(state.get("active_incident") or state["burn_rate"]["value"] > 0.0)
                if is_active or tick % 6 == 0:
                    for q in list(self._subscribers):
                        with contextlib.suppress(asyncio.QueueFull):
                            q.put_nowait(state)
                tick += 1
            except Exception as exc:
                import logging
                logging.getLogger("business.api").warning("[business] sample loop tick failed: %s", exc)
            await asyncio.sleep(5.0)

    def tick_once(self, now: Optional[float] = None) -> Dict[str, Any]:
        """Run one 5s collection + accumulation + terminal-ledger check."""
        ts_now = now if now is not None else time.time()
        snap = self.snapshot_service.get_snapshot() if self.snapshot_service is not None else {}
        k_val = float(self.profile["fields"]["latency.abandonment_k_per_sec"]["value"])
        sigs = self.signals.collect(snap, controller=self.controller, k_per_sec=k_val, now=ts_now)
        mult = self._currency_mult()
        burn_eval = evaluate_burn_rate(self.profile, sigs, currency_mult=mult)

        inc = sigs.get("active_incident")
        run_id = (inc or {}).get("run_id")
        inc_state = str((inc or {}).get("state") or "")
        waiting = (
            (inc or {}).get("approval_status") == "PENDING_APPROVAL"
            or inc_state == "NEEDS_APPROVAL"
        )
        eff_map = {k: float(v.get("effective_d") or 0.0) for k, v in (sigs.get("services") or {}).items()}
        any_degraded = any(d > 0.0 for d in eff_map.values())

        if run_id and run_id != self._active_run_id and run_id not in self._finalized_runs:
            self._active_run_id = run_id
            self._active_samples = []
            self._active_peak_d = {}

        if self._active_run_id and (any_degraded or inc_state in ("STARTING", "RUNNING", "SKILL_MATCH_PENDING", "NEEDS_APPROVAL")):
            self._active_samples.append({
                "ts_epoch": ts_now,
                "burn_rate": burn_eval["burn_rate"]["value"],
                "burn_low": burn_eval["burn_rate"]["low"],
                "burn_high": burn_eval["burn_rate"]["high"],
                "approval_waiting": waiting,
                "effective_d_by_service": eff_map,
            })
            for k, d_val in eff_map.items():
                self._active_peak_d[k] = max(self._active_peak_d.get(k, 0.0), d_val)

        # Finalize ledger on terminal state
        if (
            self._active_run_id
            and self._active_run_id not in self._finalized_runs
            and inc_state in ("COMPLETED", "FAILED", "BLOCKED")
            and (not any_degraded or inc_state in ("FAILED", "BLOCKED") or (inc or {}).get("recovery_status") in ("VERIFIED", "FAILED"))
        ):
            self._finalize_active_ledger(inc or {}, burn_eval, mult)

        return self._build_live_payload(sigs, burn_eval, mult)

    def _finalize_active_ledger(self, inc: Dict[str, Any], burn_eval: Dict[str, Any], mult: float) -> None:
        run_id = str(self._active_run_id)
        self._finalized_runs.add(run_id)
        start_epoch: Optional[float] = None
        if inc.get("started_at"):
            try:
                start_epoch = datetime.fromisoformat(str(inc["started_at"]).replace("Z", "+00:00")).timestamp()
            except Exception:
                start_epoch = None
        mttr_s = inc.get("mttr_seconds")
        target_dur = (float(mttr_s) / 60.0) if mttr_s is not None else None
        integ = integrate_samples_trapezoid(
            self._active_samples,
            incident_start_epoch=start_epoch,
            target_duration_minutes=target_dur,
        )
        dur_min = round(target_dur if target_dur is not None else integ["duration_minutes"], 3)
        peak_sigs = {
            "services": {k: {"effective_d": v} for k, v in self._active_peak_d.items()},
            "active_incident": {"run_id": run_id, "state": "RUNNING"},
        }
        peak_burn = evaluate_burn_rate(self.profile, peak_sigs, currency_mult=mult)
        cf = evaluate_counterfactual_and_savings(
            self.profile,
            peak_burn,
            integ["value"],
            integ["low"],
            integ["high"],
            dur_min,
            currency_mult=mult,
        )
        ledger = {
            "run_id": run_id,
            "scenario": inc.get("incident_id") or run_id.split("-")[1] if "-" in run_id else run_id,
            "target_service": inc.get("target_service") or "order-service",
            "mode": inc.get("mode") or "live",
            "replayed": bool(inc.get("replayed")),
            "outcome": inc.get("recovery_status") or inc.get("state") or "COMPLETED",
            "recorded_at": datetime.now(timezone.utc).isoformat(),
            "duration_minutes": round(dur_min, 3),
            "peak_degradation": self._active_peak_d,
            "currency": self.profile["company"]["currency"],
            "preset": self.profile["company"]["preset"],
            "profile_hash": self.profile["profile_hash"],
            "assumed_fields": self.profile["assumed_fields"],
            "accumulated_loss": cf["actual_loss"],
            "counterfactual_manual_loss": cf["counterfactual_manual_loss"],
            "savings": cf["savings"],
            "time_saved_minutes": cf["time_saved_minutes"],
            "approval_wait_cost": round(integ["approval_wait_cost"], 2),
            "sla_exposure": cf["sla_exposure"],
            "roi": cf["roi"],
            "components": peak_burn["components"],
            "samples": self._active_samples,
        }
        save_ledger(ledger, knowledge_store=self.knowledge_store)

    def _build_live_payload(self, sigs: Dict[str, Any], burn_eval: Dict[str, Any], mult: float) -> Dict[str, Any]:
        integ = integrate_samples_trapezoid(self._active_samples) if self._active_samples else {
            "value": 0.0, "low": 0.0, "high": 0.0, "approval_wait_cost": 0.0, "duration_minutes": 0.0
        }
        cf_preview = evaluate_counterfactual_and_savings(
            self.profile,
            burn_eval,
            integ["value"],
            integ["low"],
            integ["high"],
            integ["duration_minutes"],
            currency_mult=mult,
        )
        return {
            "engine": "native",
            "status": "stale" if sigs["stale"] else "live",
            "measured_at": sigs["measured_at"],
            "age_seconds": sigs["age_seconds"],
            "stale": sigs["stale"],
            "currency": self.profile["company"]["currency"],
            "preset": self.profile["company"]["preset"],
            "preset_label": self.profile["company"]["preset_label"],
            "assumed_count": self.profile["assumed_count"],
            "profile_hash": self.profile["profile_hash"],
            "calibration_band": self.profile["calibration_band"],
            "burn_rate": burn_eval["burn_rate"],
            "components": burn_eval["components"],
            "lost_orders_per_min": burn_eval["lost_orders_per_min"],
            "accumulated_loss": {
                "value": round(integ["value"], 2),
                "low": round(integ["low"], 2),
                "high": round(integ["high"], 2),
                "unit": self.profile["company"]["currency"],
            },
            "approval_wait_cost": round(integ["approval_wait_cost"], 2),
            "counterfactual_preview": cf_preview,
            "services": sigs["services"],
            "blast_radius": sigs["blast_radius"],
            "active_incident": sigs["active_incident"],
        }

    def get_live_state(self) -> Dict[str, Any]:
        snap = self.snapshot_service.get_snapshot() if self.snapshot_service is not None else {}
        k_val = float(self.profile["fields"]["latency.abandonment_k_per_sec"]["value"])
        sigs = self.signals.collect(snap, controller=self.controller, k_per_sec=k_val)
        mult = self._currency_mult()
        burn_eval = evaluate_burn_rate(self.profile, sigs, currency_mult=mult)
        return self._build_live_payload(sigs, burn_eval, mult)

    def what_if(self, overrides: Dict[str, Any], run_id: Optional[str] = None) -> Dict[str, Any]:
        raw = json.loads(json.dumps(self.profile["raw"]))
        for sec, vals in (overrides or {}).items():
            if isinstance(vals, dict) and isinstance(raw.get(sec), dict):
                for k, v in vals.items():
                    raw[sec][k] = v
            elif sec in raw:
                raw[sec] = vals
        hypo_prof = resolve_effective_profile(raw)
        mult = self._currency_mult(hypo_prof)

        ledger = load_ledger(run_id) if run_id else None
        if ledger and ledger.get("samples"):
            re_samples: List[Dict[str, Any]] = []
            for s in ledger["samples"]:
                svc_d = s.get("effective_d_by_service") or {}
                sigs = {"services": {k: {"effective_d": v} for k, v in svc_d.items()}, "active_incident": {"run_id": run_id}}
                be = evaluate_burn_rate(hypo_prof, sigs, currency_mult=mult)
                re_samples.append({
                    "ts_epoch": s["ts_epoch"],
                    "burn_rate": be["burn_rate"]["value"],
                    "burn_low": be["burn_rate"]["low"],
                    "burn_high": be["burn_rate"]["high"],
                    "approval_waiting": bool(s.get("approval_waiting")),
                })
            integ = integrate_samples_trapezoid(re_samples)
            dur_min = max(float(ledger.get("duration_minutes") or 0.0), integ["duration_minutes"])
            last_d = ledger["samples"][-1].get("effective_d_by_service") or {}
            be_ref = evaluate_burn_rate(hypo_prof, {"services": {k: {"effective_d": v} for k, v in last_d.items()}, "active_incident": {"run_id": run_id}}, currency_mult=mult)
            cf = evaluate_counterfactual_and_savings(hypo_prof, be_ref, integ["value"], integ["low"], integ["high"], dur_min, currency_mult=mult)
            return {"what_if": True, "saved": False, "run_id": run_id, "profile": hypo_prof, "burn_rate": be_ref["burn_rate"], "components": be_ref["components"], "counterfactual": cf}

        # No stored samples -> evaluate hypothetical full-outage on order-service (or live signals if degraded)
        snap = self.snapshot_service.get_snapshot() if self.snapshot_service is not None else {}
        sigs = self.signals.collect(snap, controller=self.controller)
        if not any((s.get("effective_d") or 0) > 0 for s in (sigs.get("services") or {}).values()):
            sigs = {"services": {"order-service": {"effective_d": 1.0}, "api-gateway": {"effective_d": 1.0}}, "active_incident": {"run_id": "hypothetical"}}
        be = evaluate_burn_rate(hypo_prof, sigs, currency_mult=mult)
        dur = 5.0
        act = be["burn_rate"]["value"] * dur
        cf = evaluate_counterfactual_and_savings(hypo_prof, be, act, be["burn_rate"]["low"] * dur, be["burn_rate"]["high"] * dur, dur, currency_mult=mult)
        return {"what_if": True, "saved": False, "run_id": run_id, "profile": hypo_prof, "burn_rate": be["burn_rate"], "components": be["components"], "counterfactual": cf}


async def _check_external_engine() -> Optional[Dict[str, Any]]:
    url = os.environ.get("BUSINESS_ENGINE_URL", "").strip().rstrip("/")
    enabled = os.environ.get("BUSINESS_ENGINE_ENABLED", "true").strip().lower() != "false"
    if not url or not enabled:
        return None
    try:
        async with httpx.AsyncClient(timeout=1.5) as client:
            r = await client.get(f"{url}/healthz")
            if r.status_code == 200:
                return {"url": url, "status": "healthy"}
    except Exception:
        return None
    return None


def register_business_routes(routes: web.RouteTableDef, engine: BusinessImpactEngine) -> None:
    @routes.get("/api/business/health")
    async def biz_health(_req: web.Request) -> web.Response:
        ext = await _check_external_engine()
        return web.json_response({"status": "healthy", "engine": "native", "external": ext})

    @routes.get("/api/business/presets")
    async def biz_presets(_req: web.Request) -> web.Response:
        return web.json_response({"presets": list(PRESETS.values())})

    @routes.get("/api/business/profile")
    async def biz_get_profile(_req: web.Request) -> web.Response:
        return web.json_response({"profile": engine.profile})

    @routes.put("/api/business/profile")
    async def biz_put_profile(req: web.Request) -> web.Response:
        try:
            body = await req.json() if req.can_read_body else {}
        except Exception:
            return web.json_response({"error": "Invalid JSON body"}, status=400)
        resolved, errors, warnings = save_profile(body)
        if errors:
            return web.json_response({"error": "; ".join(errors), "errors": errors, "warnings": warnings}, status=400)
        engine.profile = resolved
        return web.json_response({"profile": resolved, "warnings": warnings})

    @routes.get("/api/business/live")
    async def biz_live(_req: web.Request) -> web.Response:
        payload = engine.get_live_state()
        ext = await _check_external_engine()
        if ext:
            payload["external"] = ext
        return web.json_response(payload)

    @routes.get("/api/topology/graph")
    async def topology_graph(_req: web.Request) -> web.Response:
        from server.business.dependency import load_topology
        live = engine.get_live_state()
        topo = load_topology()
        svcs = live.get("services") or {}
        nodes = []
        for name, info in svcs.items():
            if str(name).startswith("shadow-"):
                continue
            health = str(info.get("health") or "unknown").lower()
            err = float(info.get("error_rate") or 0.0)
            p95 = float(info.get("p95_ms") or 0.0)
            base_p95 = float((info.get("baseline") or {}).get("p95_ms") or 0.0)
            cpu = float(info.get("cpu_pct") or 0.0)
            score = 100
            if health in ("paused", "down", "unhealthy", "stopped", "exited", "dead"):
                score -= 100
            if err > 0.05:
                score -= 40
            if base_p95 > 0 and p95 > 2.0 * base_p95:
                score -= 30
            if cpu > 90.0:
                score -= 10
            score = max(0, min(100, score))
            nodes.append({
                "id": name,
                "health": health,
                "health_score": score,
                "cpu_pct": round(cpu, 1),
                "mem_pct": round(float(info.get("mem_pct") or 0.0), 1),
                "p95_ms": round(p95, 1),
                "error_rate": round(err, 4),
                "req_per_min": round(float(info.get("req_per_min_measured") or 0.0), 1),
                "effective_d": float(info.get("effective_d") or 0.0),
                "measured_at": info.get("measured_at"),
            })
        edges = []
        for caller, spec in (topo.get("services") or {}).items():
            for dep in spec.get("depends_on") or []:
                edges.append({
                    "from": caller,
                    "to": dep.get("target"),
                    "coupling": float(dep.get("coupling") or 1.0),
                    "kind": "soft" if float(dep.get("coupling") or 1.0) < 0.5 else "hard",
                    "flow": dep.get("flow") or "",
                })
        return web.json_response({
            "nodes": nodes,
            "edges": edges,
            "blast_radius": live.get("blast_radius") or {},
            "measured_at": live.get("measured_at"),
        })

    @routes.get("/api/business/stream")
    async def biz_stream(req: web.Request) -> web.StreamResponse:
        resp = web.StreamResponse(
            status=200,
            reason="OK",
            headers={
                "Content-Type": "text/event-stream",
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
            },
        )
        await resp.prepare(req)
        q: asyncio.Queue[Dict[str, Any]] = asyncio.Queue(maxsize=16)
        engine._subscribers.append(q)
        try:
            init_payload = engine.get_live_state()
            await resp.write(f"event: impact.live\ndata: {json.dumps(init_payload)}\n\n".encode("utf-8"))
            while True:
                try:
                    item = await asyncio.wait_for(q.get(), timeout=30.0)
                    await resp.write(f"event: impact.live\ndata: {json.dumps(item)}\n\n".encode("utf-8"))
                except asyncio.TimeoutError:
                    await resp.write(b": keepalive\n\n")
        except (asyncio.CancelledError, ConnectionResetError):
            pass
        finally:
            if q in engine._subscribers:
                engine._subscribers.remove(q)
        return resp

    @routes.get("/api/business/runs")
    async def biz_runs(req: web.Request) -> web.Response:
        limit = int(req.query.get("limit", "20"))
        include_replay = req.query.get("include_replay", "").lower() in ("1", "true")
        return web.json_response({"runs": list_ledgers(limit=limit, include_replay=include_replay)})

    @routes.get("/api/business/runs/{run_id}")
    async def biz_run_detail(req: web.Request) -> web.Response:
        run_id = req.match_info["run_id"]
        ledger = load_ledger(run_id)
        if not ledger:
            return web.json_response({"error": f"Ledger not found for {run_id}"}, status=404)
        return web.json_response({"ledger": ledger})

    @routes.post("/api/business/runs/{run_id}/recompute")
    async def biz_recompute(req: web.Request) -> web.Response:
        run_id = req.match_info["run_id"]
        ledger = load_ledger(run_id)
        if not ledger:
            return web.json_response({"error": f"Ledger not found for {run_id}"}, status=404)
        updated = recompute_ledger(ledger, engine.profile)
        return web.json_response({"ledger": updated})

    @routes.get("/api/business/summary")
    async def biz_summary(req: web.Request) -> web.Response:
        window = req.query.get("window", "7d")
        return web.json_response(summarize_ledgers(window=window))

    @routes.get("/api/business/monthly-summary")
    async def biz_monthly_summary(req: web.Request) -> web.Response:
        months = int(req.query.get("months", "6"))
        return web.json_response(monthly_summary(months=months))

    @routes.get("/api/reports/export.json")
    async def export_reports_json(req: web.Request) -> web.Response:
        run_id = req.query.get("run_id")
        if run_id:
            ldg = load_ledger(run_id)
            if not ldg:
                return web.json_response({"error": f"Ledger not found for {run_id}"}, status=404)
            payload = ldg
        else:
            months = int(req.query.get("months", "12"))
            payload = monthly_summary(months=months)
        return web.Response(
            text=json.dumps(payload, indent=2),
            content_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="autosre-report-{run_id or "monthly"}.json"'},
        )

    @routes.get("/api/reports/export.pdf")
    async def export_reports_pdf(req: web.Request) -> web.Response:
        run_id = req.query.get("run_id") or None
        try:
            pdf_bytes = await asyncio.to_thread(generate_pdf_report, run_id)
        except FileNotFoundError as exc:
            return web.json_response({"error": str(exc)}, status=404)
        return web.Response(
            body=pdf_bytes,
            content_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="autosre-report-{run_id or "monthly"}.pdf"'},
        )

    @routes.post("/api/business/what-if")
    async def biz_what_if(req: web.Request) -> web.Response:
        try:
            body = await req.json() if req.can_read_body else {}
        except Exception:
            return web.json_response({"error": "Invalid JSON body"}, status=400)
        overrides = body.get("overrides") or {}
        run_id = body.get("run_id")
        return web.json_response(engine.what_if(overrides, run_id=run_id))

    @routes.post("/api/incidents/{incident_id}/calculate-impact")
    async def biz_calc_incident(req: web.Request) -> web.Response:
        try:
            body = await req.json() if req.can_read_body else {}
        except Exception:
            return web.json_response({"error": "Invalid JSON body"}, status=400)
        svc = str(body.get("service_type") or "order-service").lower().replace("_", "-")
        if not svc.endswith("-service") and svc != "api-gateway":
            svc = f"{svc}-service" if svc in ("order", "payment", "auth") else svc
        sigs = {"services": {svc: {"effective_d": 1.0}}, "active_incident": {"run_id": req.match_info["incident_id"]}}
        be = evaluate_burn_rate(engine.profile, sigs, currency_mult=engine._currency_mult())
        res = {"engine": "native", "burn_rate": be["burn_rate"], "components": be["components"]}
        ext = await _check_external_engine()
        if ext:
            res["external"] = ext
        return web.json_response(res)
