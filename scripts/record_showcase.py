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
