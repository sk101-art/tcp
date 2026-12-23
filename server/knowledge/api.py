"""Knowledge Engine HTTP route handlers (page, search, runs, timeline, skills)."""
from __future__ import annotations

from typing import Any

from aiohttp import web

from server.knowledge.embed import EmbeddingEngine
from server.knowledge.search import search as rke_search
from server.knowledge.skills import list_skills, set_skill_status
from server.knowledge.store import KnowledgeStore


def register_knowledge_routes(
    routes: web.RouteTableDef,
    store: KnowledgeStore,
    embedder: EmbeddingEngine,
    controller: Any = None,
) -> None:
    @routes.get("/api/knowledge/runs")
    async def handle_knowledge_runs(request: web.Request) -> web.Response:
        include_replay = request.query.get("include_replay", "true").lower() == "true"
        limit = int(request.query.get("limit", "50"))
        runs = store.list_runs(limit=limit, include_replay=include_replay)
        return web.json_response({"runs": runs, "count": len(runs)}, status=200)

    @routes.get("/api/knowledge/runs/{run_id}/timeline")
    async def handle_knowledge_timeline(request: web.Request) -> web.Response:
        run_id = request.match_info["run_id"]
        run = store.get_run(run_id)
        if not run:
            return web.json_response({"error": f"Run '{run_id}' not found"}, status=404)
        steps = store.get_timeline(run_id)
        return web.json_response({"run": run, "steps": steps}, status=200)

    @routes.get("/api/knowledge/page/{page_id:.*}")
    async def handle_knowledge_page(request: web.Request) -> web.Response:
        page_id = request.match_info["page_id"]
        page = store.get_page_with_children(page_id)
        if not page:
            return web.json_response({"error": f"Page '{page_id}' not found"}, status=404)
        return web.json_response(page, status=200)

    @routes.get("/api/knowledge/search")
    async def handle_knowledge_search(request: web.Request) -> web.Response:
        q = request.query.get("q", "").strip()
        depth = int(request.query.get("depth", "1"))
        run_id = request.query.get("run_id") or None
        k = int(request.query.get("k", "8"))
        results = rke_search(
            store,
            q,
            filters={"run_id": run_id} if run_id else None,
            depth=depth,
            k=k,
            embedder=embedder,
        )
        return web.json_response({"query": q, "results": results, "count": len(results)}, status=200)

    @routes.get("/api/skills")
    async def handle_list_skills(request: web.Request) -> web.Response:
        status = request.query.get("status") or None
        skills = list_skills(store, status=status)
        conn = store.connect()
        try:
            astats = [dict(r) for r in conn.execute("SELECT * FROM approach_stats ORDER BY attempts DESC").fetchall()]
        finally:
            conn.close()
        return web.json_response({"skills": skills, "approach_stats": astats, "count": len(skills)}, status=200)

    @routes.post("/api/skills/{skill_id}/{action}")
    async def handle_skill_action(request: web.Request) -> web.Response:
        skill_id = request.match_info["skill_id"]
        action = request.match_info["action"]
        mapping = {"approve": "approved", "reject": "rejected", "retire": "retired"}
        if action not in mapping:
            return web.json_response({"error": f"Unsupported action '{action}'"}, status=400)
        updated = set_skill_status(store, skill_id, mapping[action])
        if not updated:
            return web.json_response({"error": f"Skill '{skill_id}' not found"}, status=404)
        return web.json_response(updated, status=200)

    @routes.post("/api/runs/{run_id}/skill-choice")
    async def handle_skill_choice(request: web.Request) -> web.Response:
        run_id = request.match_info["run_id"]
        try:
            body = await request.json() if request.can_read_body else {}
        except Exception:
            body = {}
        choice = str((body or {}).get("choice") or "")
        if choice not in ("apply_known_fix", "quick_sandbox_check", "run_full_analysis"):
            return web.json_response({"error": f"Invalid choice '{choice}'"}, status=400)
        if controller is not None and hasattr(controller, "record_skill_choice"):
            controller.record_skill_choice(run_id, choice)
        return web.json_response({"run_id": run_id, "choice": choice, "status": "RECORDED"}, status=200)
