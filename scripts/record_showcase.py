"""Record the public showcase tape from your real, running Auto-SRE stack.

Prereqs (once):   pip install playwright  &&  python -m playwright install chromium
Run (stack up):   python scripts/record_showcase.py            # replays golden s1 (no GPU work)
                  python scripts/record_showcase.py --live f1   # injects a real fault and approves it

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
    "Why is api-gateway down?",          # the four suggestion chips on the Copilot home
    "What did the last incident cost?",
    "Which fixes has Auto-SRE learned?",
    "Is anything at risk right now?",
    "hi",
    "Summarize the last run",
    "Why only that confidence?",
    "Show the evidence",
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


async def main(url: str, live: str | None, theater_seconds: int, ask: bool) -> None:
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=False)
        ctx = await browser.new_context(viewport={"width": 1600, "height": 1000}, accept_downloads=True)
        page = await ctx.new_page()
        await page.goto(f"{url}/?record=1")
        await page.wait_for_timeout(5000)
        await nav(page, "Mission Control", 6)
        await nav(page, "Live Theater", 3)

        if live:
            print(f"Injecting real fault {live} ...")
            await page.evaluate(
                "id => fetch(`/api/scenarios/${id}/run`, {method:'POST', headers:{'content-type':'application/json'}, body:'{}'})",
                live,
            )
            # Wait for the policy gate, then approve exactly like an operator would.
            approve = page.get_by_role("button", name="Approve & Execute (A)")
            try:
                await approve.wait_for(timeout=theater_seconds * 1000)
                await page.wait_for_timeout(4000)
                await approve.click()
                print("Approved. Waiting for recovery ...")
            except Exception:
                print("No approval was requested (auto-executed or vetoed).")
            await page.wait_for_timeout(90_000)
        else:
            await page.evaluate(
                "fetch('/api/replay/start?speed=1', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({scenario_id:'s1'})})"
            )
            await page.wait_for_timeout(theater_seconds * 1000)

        for name in PAGES:
            await nav(page, name)

        # Deep capture: fetch from inside the page so the recorder stores every response a
        # visitor could reach by clicking (knowledge L1 -> L2 -> L3, incident detail/evidence,
        # skill pages, about). Real responses only; nothing is synthesised.
        print("Capturing knowledge pages, incidents and skills ...")
        counts = await page.evaluate(CRAWL_JS)
        print(f"  captured: {counts}")
        await nav(page, "Impact", 3)
        try:
            await page.get_by_role("button", name="Run simulation").click(timeout=4000)
            await page.wait_for_timeout(3000)
        except Exception:
            print("  (what-if button not found; skipped)")
        # Open the first incident and the first knowledge run so their detail views are captured.
        for name, sel in (("Incidents", "[data-testid^='incident-row'], li button, .cursor-pointer"),
                          ("Knowledge", "button:has-text('run-')")):
            await nav(page, name, 3)
            try:
                await page.locator(sel).first.click(timeout=3000)
                await page.wait_for_timeout(3000)
            except Exception:
                pass

        if ask:
            await nav(page, "Copilot", 3)
            box = page.locator("textarea, input[type=text]").last
            for q in QUESTIONS:
                await box.fill(q)
                await box.press("Enter")
                await page.wait_for_timeout(9000)  # streaming answers; also spaces out Gemini calls

        await nav(page, "Live Theater", 8)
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
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://localhost:3001")
    ap.add_argument("--live", metavar="SCENARIO", help="inject a real fault (e.g. f1) instead of replaying s1")
    ap.add_argument("--theater-seconds", type=int, default=60)
    ap.add_argument("--no-copilot", action="store_true", help="skip Copilot questions (saves Gemini quota)")
    a = ap.parse_args()
    asyncio.run(main(a.url, a.live, a.theater_seconds, not a.no_copilot))
