"""Record the public showcase tape from your real, running Auto-SRE stack.

Prereqs (once):   pip install playwright  &&  python -m playwright install chromium
Run (stack up):   python scripts/record_showcase.py             # real fault f1, full story (~10 min)
                  python scripts/record_showcase.py --replay    # replay golden s1 instead (no GPU)

Drives the real UI at http://localhost:3001/?record=1 through every page, plays an
incident in Live Theater, asks Copilot the suggested questions, then saves
ui/client/public/showcase/tape.json. Commit and push that file; the Pages workflow
publishes it.
"""
from __future__ import annotations

import argparse
import asyncio
import json
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "ui" / "client" / "public" / "showcase" / "tape.json"
PAGES = [
    "Incidents", "Topology & Infra", "Fault Lab", "Impact", "Knowledge", "Reports",
    "Skills", "Learning", "Policies", "Audit", "Settings", "Mission Control",
]
QUESTIONS = [
    "hi",
    "Summarize the last run",                # the incident we just caused
    "Why did the AI choose this fix?",
    "Why only that confidence?",
    "Was it safe to approve?",
    "What did the last incident cost?",
    "Show the evidence",
    "Which fixes has Auto-SRE learned?",     # the four Copilot home suggestion chips
    "Is anything at risk right now?",
    "Why is api-gateway down?",
]


CRAWL_JS = r"""
async () => {
  const get = async (u) => { try { const r = await fetch(u); return r.ok ? await r.json() : null; } catch { return null; } };
  const out = { knowledge_pages: 0, incidents: 0, skills: 0 };
  // Knowledge: the 8 most recent real (non-replay) runs, walked three levels deep.
  const runs = ((await get('/api/knowledge/runs?limit=30')) || {}).runs || [];
  const real = runs.filter(r => !String(r.run_id || '').startsWith('replay-') && r.mode !== 'replay').slice(0, 8);
  const seen = new Set();
  const walk = async (id, depth) => {
    if (!id || seen.has(id) || depth > 3) return;
    seen.add(id);
    const pg = await get(`/api/knowledge/page/${encodeURIComponent(id)}`);
    if (!pg) return;
    out.knowledge_pages++;
    const kids = pg.children || pg.links || (pg.page && pg.page.children) || [];
    for (const k of kids.slice(0, 12)) await walk(k.page_id || k.id || k, depth + 1);
  };
  for (const r of real) await walk(`L1:${r.run_id}:overview`, 1);
  for (const q of ['order-service paused', 'payment latency', 'restart', 'veto']) {
    await get(`/api/knowledge/search?q=${encodeURIComponent(q)}&depth=2&k=8`);
  }
  // Incidents: list + detail + evidence + impact for the first 15.
  const inc = (await get('/api/incidents?limit=50')) || {};
  const items = inc.data || inc.incidents || inc.items || [];
  for (const it of items.slice(0, 15)) {
    const id = it.incident_id || it.id; if (!id) continue;
    await get(`/api/incidents/${encodeURIComponent(id)}`);
    await get(`/api/incidents/${encodeURIComponent(id)}/evidence`);
    out.incidents++;
  }
  // Skills, audit for real runs, and the rest of the static views.
  const sk = ((await get('/api/skills')) || {}).skills || [];
  out.skills = sk.length;
  for (const r of real.slice(0, 5)) await get(`/api/runs/${encodeURIComponent(r.run_id)}/audit`);
  for (const u of ['/api/about', '/api/rl/summary', '/api/policy', '/api/audit?limit=200', '/api/topology/graph',
                   '/api/business/runs?limit=50', '/api/business/runs?limit=6', '/api/business/monthly-summary?months=6',
                   '/api/copilot/status', '/api/settings/policy', '/api/live/snapshot', '/api/system/snapshot']) await get(u);
  return out;
}
"""


async def nav(page, name: str, seconds: float = 5) -> None:
    await page.get_by_role("button", name=name, exact=True).first.click()
    await page.wait_for_timeout(int(seconds * 1000))


async def visit(page, name: str, seconds: float, note: str) -> None:
    print(f"  -> {name:<18} {note}")
    await nav(page, name, seconds)


async def main(url: str, replay: bool, scenario: str, approve_wait: int, ask: bool) -> None:
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=False)
        ctx = await browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
        page = await ctx.new_page()
        await page.goto(f"{url}/?record=1")
        await page.wait_for_timeout(5000)

        print("ACT 1 - calm before the incident")
        await visit(page, "Mission Control", 8, "all 7 services healthy, $0/min")
        await visit(page, "Topology & Infra", 6, "healthy dependency graph")
        await visit(page, "Fault Lab", 6, "the 10-fault catalogue")

        print("ACT 2 - break production")
        await visit(page, "Live Theater", 3, "operator console")
        if replay:
            await page.evaluate(
                "fetch('/api/replay/start?speed=1', {method:'POST', headers:{'content-type':'application/json'},"
                " body: JSON.stringify({scenario_id:'s1'})})"
            )
        else:
            # The operator's own button: same path the demo uses (no auto-revert TTL).
            await page.evaluate(
                "id => fetch(`/api/scenarios/${id}/run`, {method:'POST', headers:{'content-type':'application/json'}, body:'{}'})",
                scenario,
            )
        await page.wait_for_timeout(8000)
        await visit(page, "Topology & Infra", 10, "order-service turns red, edges degrade")
        await visit(page, "Impact", 10, "revenue burn per minute, live")
        await visit(page, "Mission Control", 6, "degraded health + burn")

        print("ACT 3 - the AI investigates (stay on Theater so every debate turn is recorded)")
        await visit(page, "Live Theater", 2, "debate + shadow sandbox streaming")
        try:
            # Skill fast path: a known fix matches. Show the offer, then run the full debate anyway.
            full = page.get_by_role("button", name="Run full analysis")
            await full.wait_for(timeout=45_000)
            print("     skill match offered (fast path) -> choosing full analysis to show the debate")
            await page.wait_for_timeout(6000)
            await full.click()
        except Exception:
            print("     no skill match offered; debate runs directly")
        if replay:
            await page.wait_for_timeout(60_000)
        else:
            approve = page.get_by_role("button", name="Approve & Execute (A)")
            try:
                await approve.wait_for(timeout=approve_wait * 1000)
                print("     policy gate: NEEDS_APPROVAL -> operator approves")
                await page.wait_for_timeout(8000)  # let the viewer read the decision
                await approve.click()
            except Exception:
                print("     no approval requested (auto-executed or vetoed)")
            print("     waiting for measured recovery ...")
            await page.wait_for_timeout(100_000)

        print("ACT 4 - aftermath: every page now reflects this incident")
        await visit(page, "Impact", 8, "ledger: actual loss vs manual counterfactual, savings")
        try:
            await page.get_by_role("button", name="Run simulation").click(timeout=4000)
            await page.wait_for_timeout(3000)
            print("     what-if simulation run")
        except Exception:
            pass
        await visit(page, "Topology & Infra", 6, "green again")
        await visit(page, "Mission Control", 6, "new incident in history")
        await visit(page, "Incidents", 4, "lifecycle + evidence")
        try:
            await page.locator("main li button, main [role=button], main .cursor-pointer").first.click(timeout=3000)
            await page.wait_for_timeout(4000)
        except Exception:
            pass
        await visit(page, "Knowledge", 4, "L1 summary -> L2 reasoning -> L3 evidence")
        try:
            await page.locator("button:has-text('run-')").first.click(timeout=3000)
            await page.wait_for_timeout(4000)
        except Exception:
            pass
        for name, note in (("Skills", "approved fixes + match history"), ("Learning", "RL advisor"),
                           ("Reports", "MTTR + savings trends"), ("Policies", "approval gate & allowlist"),
                           ("Audit", "every action, who and when"), ("Settings", "models, policy, about")):
            await visit(page, name, 5, note)

        print("Deep capture of every clickable detail ...")
        counts = await page.evaluate(CRAWL_JS)
        print(f"  captured: {counts}")

        if ask:
            print("ACT 5 - ask the Copilot about what just happened")
            await visit(page, "Copilot", 3, "")
            box = page.locator("textarea, input[type=text]").last
            for q in QUESTIONS:
                print(f"     Q: {q}")
                await box.fill(q)
                await box.press("Enter")
                await page.wait_for_timeout(10_000)

        await visit(page, "Live Theater", 6, "final state")
        async with page.expect_download() as dl:
            await page.get_by_text("Save tape").click()
        OUT.parent.mkdir(parents=True, exist_ok=True)
        await (await dl.value).save_as(str(OUT))
        await browser.close()

    tape = json.loads(OUT.read_text(encoding="utf-8"))
    frames = sum(len(v) for v in tape["sse"].values())
    print(f"Saved {OUT.relative_to(ROOT)}: {tape['duration_ms'] / 1000:.0f}s, "
          f"{len(tape['http'])} responses, {frames} stream frames")
    print("Next: git add ui/client/public/showcase/tape.json && git commit -m 'Showcase tape' && git push")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Record the end-to-end showcase tape from the live stack.")
    ap.add_argument("--url", default="http://localhost:3001")
    ap.add_argument("--scenario", default="f1", help="fault to inject live (default f1: frozen order-service)")
    ap.add_argument("--replay", action="store_true", help="replay golden s1 instead of a real fault (no GPU)")
    ap.add_argument("--approve-wait", type=int, default=420, help="max seconds to wait for the approval prompt")
    ap.add_argument("--no-copilot", action="store_true", help="skip Copilot questions (saves Gemini quota)")
    a = ap.parse_args()
    asyncio.run(main(a.url, a.replay, a.scenario, a.approve_wait, not a.no_copilot))
