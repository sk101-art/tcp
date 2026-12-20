"""Async HTTP API Server for AutoSRE Central Control Engine."""
from __future__ import annotations

import asyncio
import json
import logging
import sys
from pathlib import Path
from typing import Any, Dict

from aiohttp import web

# Ensure project root is in sys.path
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from server.engine_controller import EngineController
from server.live_event_store import LiveEventStore

logger = logging.getLogger("server_app")

routes = web.RouteTableDef()
store = LiveEventStore()
controller = EngineController(event_store=store)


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
            "stream_publish_failures": stream_publish_failures,
            "metadata": metadata,
            "timeline": timeline,
            "stream_events": stream_events,
            "result": result,
            "latest_action": controller.get_latest_action(run_id),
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


async def init_app() -> web.Application:
    app = web.Application()
    app.add_routes(routes)
    await controller.initialize()
    return app


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
    port = 8100
    print(f"[server_app] Starting Laptop 1 Control Engine API Server on http://127.0.0.1:{port}/")
    web.run_app(init_app(), host="127.0.0.1", port=port)


if __name__ == "__main__":
    main()
