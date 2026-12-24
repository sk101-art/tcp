"""Async HTTP API Server for AutoSRE Central Control Engine."""
from __future__ import annotations

import asyncio
import json
import logging
import os
import sys
import time
from pathlib import Path
from typing import Any, Dict

from aiohttp import web

# Ensure project root is in sys.path
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

try:
    from dotenv import load_dotenv
    load_dotenv(PROJECT_ROOT / "config" / "llm.env", override=False)
except Exception:
    pass

from server.business.api import BusinessImpactEngine, register_business_routes
from server.copilot.router import CopilotRouter
from server.engine_controller import EngineController
from server.knowledge.api import register_knowledge_routes
from server.knowledge.reconcile import reconcile_knowledge_db
from server.live_event_store import LiveEventStore
from server.live_snapshot import LiveSnapshotService
from server.remediation.policy import load_policy_config
from server.replay_manager import list_recordings
from server.scenario_runner import load_scenarios

logger = logging.getLogger("server_app")
try:
    reconcile_knowledge_db()
except Exception as _rec_err:
    logger.warning("reconcile_knowledge_db failed: %s", _rec_err)

routes = web.RouteTableDef()
store = LiveEventStore()
controller = EngineController(event_store=store)
copilot_router = CopilotRouter()
snapshot_service = LiveSnapshotService(store=store, controller=controller)


@routes.post("/api/engine/start")
async def handle_start(request: web.Request) -> web.Response:
    try:
        data: Dict[str, Any] = {}
        if request.can_read_body:
            try:
                data = await request.json()
            except Exception:
                pass

        incident_id = data.get("incident_id", "order-service_51")
        chaos_scenario = data.get("chaos_scenario", "postgres_connection_pressure")

        res = await controller.start_engine(incident_id=incident_id, chaos_scenario=chaos_scenario)
        return web.json_response(res, status=200)
    except ValueError as val_err:
        return web.json_response({"error": str(val_err), "code": "INVALID_STATE"}, status=400)
    except Exception as exc:
        return web.json_response({"error": str(exc), "code": "START_FAILED"}, status=500)


@routes.post("/api/engine/stop")
async def handle_stop(request: web.Request) -> web.Response:
    try:
        res = await controller.stop_engine()
        return web.json_response(res, status=200)
    except Exception as exc:
        return web.json_response({"error": str(exc)}, status=500)


@routes.post("/api/engine/reset")
@routes.post("/api/demo/reset")
async def handle_reset(request: web.Request) -> web.Response:
    try:
        res = await controller.reset_engine()
        return web.json_response(res, status=200)
    except ValueError as val_err:
        return web.json_response({"error": str(val_err), "code": "INVALID_STATE"}, status=400)
    except Exception as exc:
        return web.json_response({"error": str(exc)}, status=500)


@routes.get("/api/engine/status")
async def handle_status(request: web.Request) -> web.Response:
    try:
        status_data = await controller.get_engine_status()
        return web.json_response(status_data, status=200)
    except Exception as exc:
        return web.json_response({"error": str(exc)}, status=500)


@routes.get("/api/runs/current")
async def handle_runs_current(request: web.Request) -> web.Response:
    try:
        run_id = controller.current_run_id
        if not run_id:
            return web.json_response({"run": None, "state": controller.state}, status=200)

        metadata = store.get_run_metadata(run_id)
        timeline = store.get_stage_timeline(run_id)
        result = store.get_result(run_id)
        events = store.get_events(run_id)
        stream_events = store.get_stream_events(controller.current_correlation_id)
        is_simulated = bool(result and result.get("simulated")) or any(
            bool(e.get("simulated") or (e.get("payload") or {}).get("simulated"))
            for e in events
        )
        stream_publish_failures = max(
            [int((result or {}).get("stream_publish_failures") or 0)]
            + [
                int(
                    e.get("stream_publish_failures")
                    or (e.get("payload") or {}).get("stream_publish_failures")
                    or 0
                )
                for e in events
            ]
        )

        return web.json_response({
            "run_id": run_id,
            "incident_id": controller.current_incident_id,
            "correlation_id": controller.current_correlation_id,
            "state": controller.state,
            "simulated": is_simulated,
            "replayed": bool(controller.replay_mode or store.replayed),
            "demo_mode": "replay" if controller.replay_mode else "live",
            "stream_publish_failures": stream_publish_failures,
            "metadata": metadata,
            "timeline": timeline,
            "stream_events": stream_events,
            "result": result,
            "latest_action": controller.get_latest_action(run_id),
            "skill_match": controller._active_skill_match.get(run_id) if hasattr(controller, "_active_skill_match") else None,
        }, status=200)
    except Exception as exc:
        return web.json_response({"error": str(exc)}, status=500)


@routes.get("/api/runs/{run_id}/events")
async def handle_run_events(request: web.Request) -> web.Response:
    run_id = request.match_info["run_id"]
    events = store.get_events(run_id)
    return web.json_response({"run_id": run_id, "events": events}, status=200)


@routes.get("/api/runs/{run_id}/stream-events")
async def handle_run_stream_events(request: web.Request) -> web.Response:
    run_id = request.match_info["run_id"]
    corr_id = controller.current_correlation_id if run_id == controller.current_run_id else None
    stream_events = store.get_stream_events(corr_id)
    return web.json_response({"run_id": run_id, "correlation_id": corr_id, "stream_events": stream_events}, status=200)


@routes.get("/api/runs/{run_id}/logs")
async def handle_run_logs(request: web.Request) -> web.Response:
    run_id = request.match_info["run_id"]
    logs = store.get_logs(run_id)
    return web.json_response({"run_id": run_id, "logs": logs}, status=200)


@routes.get("/api/runs/{run_id}/metrics")
async def handle_run_metrics(request: web.Request) -> web.Response:
    run_id = request.match_info["run_id"]
    metrics = store.get_metrics(run_id)
    return web.json_response({"run_id": run_id, "metrics": metrics}, status=200)


@routes.get("/api/runs/{run_id}/result")
async def handle_run_result(request: web.Request) -> web.Response:
    run_id = request.match_info["run_id"]
    result = store.get_result(run_id)
    if not result:
        return web.json_response({"error": f"Result not found for run '{run_id}'"}, status=404)
    return web.json_response(result, status=200)


@routes.get("/api/runs/{run_id}/stream")
async def handle_run_stream(request: web.Request) -> web.StreamResponse:
    run_id = request.match_info["run_id"]
    response = web.StreamResponse(
        status=200,
        reason="OK",
        headers={
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "Access-Control-Allow-Origin": "*",
        },
    )
    await response.prepare(request)

    queue = store.subscribe()
    try:
        # Send initial snapshot event
        snapshot = {
            "type": "snapshot",
            "run_id": run_id,
            "timeline": store.get_stage_timeline(run_id),
            "events": store.get_events(run_id),
        }
        await response.write(f"data: {json.dumps(snapshot)}\n\n".encode("utf-8"))

        while True:
            try:
                item = await asyncio.wait_for(queue.get(), timeout=5.0)
                await response.write(f"data: {json.dumps(item)}\n\n".encode("utf-8"))
            except asyncio.TimeoutError:
                # Send heartbeat keepalive
                ping = {"type": "ping", "timestamp": str(asyncio.get_event_loop().time())}
                await response.write(f"data: {json.dumps(ping)}\n\n".encode("utf-8"))
    except (asyncio.CancelledError, ConnectionResetError):
        pass
    finally:
        store.unsubscribe(queue)

    return response


@routes.get("/api/actions/{action_id}")
async def handle_get_action(request: web.Request) -> web.Response:
    action_id = request.match_info["action_id"]
    action = controller.get_action(action_id)
    if not action:
        return web.json_response({"error": f"Unknown action_id '{action_id}'"}, status=404)
    return web.json_response(action, status=200)


@routes.post("/api/actions/{action_id}/approve")
async def handle_approve_action(request: web.Request) -> web.Response:
    action_id = request.match_info["action_id"]
    try:
        body = await request.json() if request.can_read_body else {}
    except Exception:
        body = {}
    operator = str((body or {}).get("operator") or "operator")
    try:
        res = await controller.approve_action(action_id, operator=operator)
        return web.json_response(res, status=200)
    except KeyError as exc:
        return web.json_response({"error": str(exc)}, status=404)
    except PermissionError as exc:
        return web.json_response({"error": str(exc), "status": "BLOCKED"}, status=403)
    except Exception as exc:
        return web.json_response({"error": str(exc)}, status=500)


@routes.post("/api/actions/{action_id}/reject")
async def handle_reject_action(request: web.Request) -> web.Response:
    action_id = request.match_info["action_id"]
    try:
        body = await request.json() if request.can_read_body else {}
    except Exception:
        body = {}
    operator = str((body or {}).get("operator") or "operator")
    reason = str((body or {}).get("reason") or "")
    try:
        res = await controller.reject_action(action_id, reason=reason, operator=operator)
        return web.json_response(res, status=200)
    except KeyError as exc:
        return web.json_response({"error": str(exc)}, status=404)
    except Exception as exc:
        return web.json_response({"error": str(exc)}, status=500)


@routes.get("/api/runs/{run_id}/audit")
async def handle_run_audit(request: web.Request) -> web.Response:
    run_id = request.match_info["run_id"]
    meta = store.get_run_metadata(run_id)
    corr_id = (meta or {}).get("correlation_id") or controller.current_correlation_id or ""
    entries = controller.audit_store.get_by_correlation(corr_id) if corr_id else []
    return web.json_response({"run_id": run_id, "correlation_id": corr_id, "entries": entries}, status=200)


@routes.get("/api/audit")
async def handle_all_audit(request: web.Request) -> web.Response:
    try:
        limit = int(request.query.get("limit", "200"))
    except ValueError:
        limit = 200
    entries = controller.audit_store.get_all_recent(limit=limit)
    return web.json_response({"entries": entries, "count": len(entries)}, status=200)


@routes.get("/api/policy")
async def handle_policy(request: web.Request) -> web.Response:
    cfg = load_policy_config()
    decisions = [
        entry
        for entry in controller.audit_store.get_all_recent(limit=200)
        if entry.get("event_type") == "policy.decision"
    ]
    return web.json_response({"config": cfg, "decisions": decisions}, status=200)


@routes.get("/api/scenarios")
async def handle_list_scenarios(request: web.Request) -> web.Response:
    return web.json_response({"scenarios": load_scenarios()}, status=200)


@routes.post("/api/scenarios/{scenario_id}/run")
async def handle_run_scenario(request: web.Request) -> web.Response:
    scenario_id = request.match_info["scenario_id"]
    try:
        res = await controller.start_scenario(scenario_id)
        return web.json_response(res, status=202)
    except KeyError as exc:
        return web.json_response({"error": str(exc)}, status=404)
    except ValueError as exc:
        return web.json_response({"error": str(exc)}, status=409)
    except ConnectionError as exc:
        return web.json_response({"error": str(exc)}, status=503)
    except Exception as exc:
        return web.json_response({"error": str(exc)}, status=500)


@routes.get("/api/replay/recordings")
async def handle_list_recordings(request: web.Request) -> web.Response:
    return web.json_response(list_recordings(), status=200)


@routes.post("/api/replay/start")
async def handle_start_replay(request: web.Request) -> web.Response:
    try:
        body = await request.json() if request.can_read_body else {}
    except Exception:
        body = {}
    scenario_id = str((body or {}).get("scenario_id") or request.query.get("scenario_id") or "s1")
    raw_speed = request.query.get("speed") or (body or {}).get("speed") or 2.0
    try:
        speed = float(raw_speed)
    except (TypeError, ValueError):
        speed = 2.0
    try:
        res = await controller.start_replay(scenario_id=scenario_id, speed=speed)
        return web.json_response(res, status=202)
    except FileNotFoundError as exc:
        return web.json_response({"error": str(exc)}, status=404)
    except ValueError as exc:
        return web.json_response({"error": str(exc)}, status=409)
    except Exception as exc:
        return web.json_response({"error": str(exc)}, status=500)


@routes.post("/api/chaos/recover-all")
async def handle_recover_all(request: web.Request) -> web.Response:
    try:
        res = await controller.recover_all_chaos()
        return web.json_response(res, status=200)
    except Exception as exc:
        return web.json_response({"error": str(exc)}, status=500)


@routes.get("/api/rl/summary")
async def handle_rl_summary(request: web.Request) -> web.Response:
    advisories = []
    for entry in controller.audit_store.get_all_recent(limit=200):
        payload = entry.get("payload") or {}
        rl = payload.get("rl_advisory")
        if rl and isinstance(rl, dict):
            advisories.append(
                {
                    "timestamp": entry.get("timestamp"),
                    "run_id": entry.get("run_id"),
                    "correlation_id": entry.get("correlation_id"),
                    "action_id": entry.get("action_id"),
                    "decision": payload.get("decision"),
                    "advisory": rl,
                }
            )
    return web.json_response(
        {
            "rl_advisory_can_override_policy": bool(
                load_policy_config().get("rl_advisory_can_override_policy", False)
            ),
            "advisories": advisories,
            "count": len(advisories),
        },
        status=200,
    )


@routes.get("/api/live/snapshot")
async def handle_live_snapshot(request: web.Request) -> web.Response:
    return web.json_response(snapshot_service.get_snapshot(), status=200)


@routes.get("/api/live/stream")
async def handle_live_stream(request: web.Request) -> web.StreamResponse:
    resp = web.StreamResponse(
        status=200,
        headers={
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        },
    )
    await resp.prepare(request)
    q = store.subscribe()
    try:
        full_evt = {"type": "snapshot.full", "snapshot": snapshot_service.get_snapshot()}
        await resp.write(f"data: {json.dumps(full_evt)}\n\n".encode("utf-8"))
        while True:
            try:
                msg = await asyncio.wait_for(q.get(), timeout=15.0)
                await resp.write(f"data: {json.dumps(msg)}\n\n".encode("utf-8"))
            except asyncio.TimeoutError:
                await resp.write(b": keepalive\n\n")
    except (asyncio.CancelledError, ConnectionResetError):
        pass
    finally:
        store.unsubscribe(q)
    return resp


@routes.get("/api/copilot/status")
async def handle_copilot_status(request: web.Request) -> web.Response:
    return web.json_response(copilot_router.get_status(), status=200)


@routes.post("/api/copilot/ask")
async def handle_copilot_ask(request: web.Request) -> web.Response:
    try:
        data = await request.json() if request.can_read_body else {}
    except Exception:
        return web.json_response({"error": "Invalid JSON body"}, status=400)
    session_id = str((data or {}).get("session_id") or "default")
    message = str((data or {}).get("message") or "").strip()
    if not message:
        return web.json_response({"error": "message is required"}, status=400)
    try:
        t_ask = time.perf_counter()
        res = await copilot_router.ask(
            session_id=session_id,
            message=message,
            store=store,
            controller=controller,
            snapshot=snapshot_service.get_snapshot(),
            depth=(data or {}).get("depth", "auto"),
            run_id=(data or {}).get("run_id"),
            audience=str((data or {}).get("audience") or "simple"),
        )
        logger.info(
            "[copilot] ask provider=%s mode=%s latency_ms=%.1f",
            res.get("provider"),
            res.get("mode"),
            (time.perf_counter() - t_ask) * 1000.0,
        )
        return web.json_response(res, status=200)
    except ValueError as exc:
        return web.json_response({"error": str(exc)}, status=400)
    except Exception as exc:
        return web.json_response({"error": str(exc)}, status=503)


@routes.get("/api/settings/policy")
async def handle_get_policy_settings(_request: web.Request) -> web.Response:
    import yaml
    p = PROJECT_ROOT / "config" / "policy.yaml"
    pol = yaml.safe_load(p.read_text(encoding="utf-8")) if p.exists() else {}
    sp = PROJECT_ROOT / "config" / "skills.yaml"
    skills_cfg = yaml.safe_load(sp.read_text(encoding="utf-8")) if sp.exists() else {}
    return web.json_response({"policy": pol, "skills": skills_cfg})


@routes.put("/api/settings/policy")
async def handle_put_policy_settings(request: web.Request) -> web.Response:
    import yaml
    try:
        body = await request.json() if request.can_read_body else {}
    except Exception:
        return web.json_response({"error": "Invalid JSON body"}, status=400)
    p = PROJECT_ROOT / "config" / "policy.yaml"
    pol = yaml.safe_load(p.read_text(encoding="utf-8")) if p.exists() else {}
    auto = pol.setdefault("auto_execute", {})
    rec = pol.setdefault("recovery", {})
    if "min_confidence" in body:
        mc = float(body["min_confidence"])
        if mc < 50.0 or mc > 99.0:
            return web.json_response({"error": "min_confidence must be between 50 and 99"}, status=400)
        auto["min_confidence"] = mc
    if "timeout_seconds" in body:
        ts = int(body["timeout_seconds"])
        if ts < 15 or ts > 600:
            return web.json_response({"error": "timeout_seconds must be between 15 and 600"}, status=400)
        rec["timeout_seconds"] = ts
    p.write_text(yaml.safe_dump(pol, sort_keys=False), encoding="utf-8")
    controller.audit_store.append({
        "event_type": "settings.policy.updated",
        "operator": str(body.get("operator") or "operator"),
        "details": {"min_confidence": auto.get("min_confidence"), "timeout_seconds": rec.get("timeout_seconds")},
    })
    return web.json_response({"status": "saved", "policy": pol})


def _read_git_sha(repo_path: Path) -> str:
    import subprocess
    try:
        r = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=str(repo_path), capture_output=True, text=True, timeout=2)
        return r.stdout.strip() if r.returncode == 0 else "unknown"
    except Exception:
        return "unknown"


_CACHED_COMMITS = {
    "tcp_aum": _read_git_sha(PROJECT_ROOT),
    "laptop1": _read_git_sha(PROJECT_ROOT / "laptop1"),
    "debate_and_sandbox": _read_git_sha(Path(os.environ.get("AUTOSRE_L2_PATH", r"C:\Users\sujay\Downloads\Debate-and-Sandbox"))),
}


@routes.get("/api/about")
async def handle_about(_request: web.Request) -> web.Response:
    try:
        st = await controller.get_engine_status()
    except Exception:
        st = {}
    return web.json_response({
        "version": "2.4-atelier",
        "commits": _CACHED_COMMITS,
        "engine_state": st.get("state"),
        "nats_status": st.get("nats_status"),
        "laptop2_healthy": st.get("laptop2_healthy"),
    })


controller.knowledge_store = copilot_router.knowledge_store
register_knowledge_routes(routes, copilot_router.knowledge_store, copilot_router.embedder, controller=controller)
business_engine = BusinessImpactEngine(
    snapshot_service=snapshot_service,
    controller=controller,
    knowledge_store=copilot_router.knowledge_store,
)
register_business_routes(routes, business_engine)


async def _on_startup(app: web.Application) -> None:
    await controller.initialize()
    if os.environ.get("AUTOSRE_DISABLE_SNAPSHOT_LOOP") != "1":
        await snapshot_service.start()
        await business_engine.start()


async def _on_cleanup(app: web.Application) -> None:
    await business_engine.stop()
    await snapshot_service.stop()


async def init_app() -> web.Application:
    app = web.Application()
    app.add_routes(routes)
    app.on_startup.append(_on_startup)
    app.on_cleanup.append(_on_cleanup)
    return app


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
    port = 8100
    print(f"[server_app] Starting Laptop 1 Control Engine API Server on http://127.0.0.1:{port}/")
    web.run_app(init_app(), host="127.0.0.1", port=port)


if __name__ == "__main__":
    main()
