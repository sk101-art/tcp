"""Transcript regression tests for Copilot conversation fixes (§8.1 & §8.2)."""
from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any, Dict, List

import pytest

from server.copilot.limits import ProviderBudgetManager
from server.copilot.providers import BaseCopilotProvider
from server.copilot.router import CopilotRouter
from server.knowledge.ingest import ingest_single_run
from server.knowledge.store import KnowledgeStore


class _MockConvProvider(BaseCopilotProvider):
    def __init__(self) -> None:
        self.calls = 0

    async def complete(
        self,
        messages: List[Dict[str, str]],
        max_output_tokens: int = 300,
        temperature: float = 0.2,
        system_prompt: str = "",
    ) -> Dict[str, Any]:
        self.calls += 1
        user_txt = messages[-1]["content"]
        q = user_txt.split("OPERATOR QUESTION:")[-1].strip().lower()
        if "approve" in q:
            ans = (
                "Small correction: the AI didn't approve it — you (the human operator) did. "
                "The debate scored 56%, which is below the 85% auto-execute threshold, so policy waited at NEEDS_APPROVAL [E1]. "
                "You approved it, the restart ran, and order-service recovered in 2m 17s."
            )
        elif "confidence" in q:
            ans = (
                "The 56% confidence comes from the debate's own scoring before the sandbox ran "
                "(agreement=1.0, grounding=0.26, gates=evidence_gate_cap_65) [E1]. "
                "Weak log grounding pulled it below 85%."
            )
        elif "choose this fix" in q or "why this fix" in q:
            ans = (
                "The debate concluded order-service was paused and unresponsive [E1], "
                "so it restarted order-service and undid the injected pause (unpaused order-service)."
            )
        else:
            ans = "order-service recovered after restart [E1]."
        return {
            "text": json.dumps({"answer": ans, "refs": ["E1"], "followups": ["Show the evidence", "What would make it auto-fix?"]}),
            "provider": "gemini",
            "model": "gemini-mock",
            "usage": {"total_tokens": 80},
        }


def _seed_c99f1cfe(store: KnowledgeStore) -> None:
    rid = "run-s1-c99f1cfe"
    rec_rows = [
        {"type": "meta", "scenario_id": "s1", "source_run_id": rid, "correlation_id": "corr_c99"},
        {
            "type": "event",
            "subject": "autosre.phase3.debate.turn.v1",
            "data": {
                "timestamp": "2026-12-22T14:10:00Z",
                "event_id": "ev_c99_d1",
                "payload": {"stream_type": "agent", "agent_name": "optimist", "iteration": 1, "root_cause": "order-service paused and unresponsive"},
            },
        },
        {
            "type": "event",
            "subject": "autosre.phase3.debate.turn.v1",
            "data": {
                "timestamp": "2026-12-22T14:10:15Z",
                "event_id": "ev_c99_orch",
                "payload": {"stream_type": "orchestrator", "consensus_rc": "order-service unresponsive: actuator health DOWN, container state paused", "confidence": 56.0},
            },
        },
        {
            "type": "event",
            "subject": "autosre.phase4.stage.v1",
            "data": {
                "timestamp": "2026-12-22T14:10:20Z",
                "event_id": "ev_c99_s1",
                "payload": {"stage": "fault_setup", "status": "NOT_RUN", "detail": "no fault injected"},
            },
        },
        {
            "type": "event",
            "subject": "autosre.phase4.stage.v1",
            "data": {
                "timestamp": "2026-12-22T14:10:25Z",
                "event_id": "ev_c99_s2",
                "payload": {"stage": "verification", "status": "NOT_APPLICABLE"},
            },
        },
        # Junk stage row that must be skipped (§4.2)
        {
            "type": "event",
            "subject": "autosre.phase4.stage.v1",
            "data": {
                "timestamp": "2026-12-22T14:10:26Z",
                "event_id": "ev_c99_junk",
                "payload": {"stage": "stage", "status": "UNKNOWN"},
            },
        },
        {
            "type": "event",
            "subject": "autosre.phase34.completed.v1",
            "data": {
                "timestamp": "2026-12-22T14:10:30Z",
                "event_id": "ev_c99_p34",
                "payload": {
                    "root_cause": "order-service unresponsive: actuator health DOWN, container state paused",
                    "phase_3": {
                        "orchestrator_decision": "TIER_2_SHADOW_SANDBOX",
                        "confidence": {
                            "score": 56.0,
                            "component_agreement": 1.0,
                            "evidence_grounding": 0.26,
                            "reason_codes": ["evidence_gate_cap_65"],
                        },
                    },
                },
            },
        },
    ]
    audit_rows = [
        {
            "timestamp": "2026-12-22T14:10:35Z",
            "event_type": "autosre.policy.decision.v1",
            "run_id": rid,
            "correlation_id": "corr_c99",
            "payload": {
                "decision": "NEEDS_APPROVAL",
                "confidence": 56.0,
                "tier": "TIER_2_SHADOW_SANDBOX",
                "reasons": ["Confidence 56.0 below auto-execute threshold 85.0"],
                "plan": [
                    {"type": "restart_service", "target": "order-service"},
                    {"type": "recover_chaos", "target": "order-service", "fault_name": "pause_container"},
                ],
            },
        },
        {
            "timestamp": "2026-12-22T14:11:30Z",
            "event_type": "autosre.action.approved.v1",
            "run_id": rid,
            "correlation_id": "corr_c99",
            "action_id": "act_c99",
            "payload": {"operator": "operator", "approval_status": "APPROVED"},
        },
        {
            "timestamp": "2026-12-22T14:12:10Z",
            "event_type": "autosre.execution.live.v1",
            "run_id": rid,
            "correlation_id": "corr_c99",
            "payload": {
                "steps": [
                    {"type": "restart_service", "target": "order-service", "status": "SUCCEEDED"},
                    {"type": "recover_chaos", "target": "order-service", "status": "SUCCEEDED"},
                ]
            },
        },
        {
            "timestamp": "2026-12-22T14:12:30Z",
            "event_type": "autosre.recovery.verified.v1",
            "run_id": rid,
            "correlation_id": "corr_c99",
            "payload": {"status": "VERIFIED", "mttr_seconds": 137.0, "before": {"actuator_health": "DOWN"}, "after": {"actuator_health": "UP"}},
        },
    ]
    ingest_single_run(store, rid, rec_rows, audit_rows)


@pytest.mark.parametrize("engine_only", [False, True])
def test_copilot_conversation_transcript(tmp_path: Path, monkeypatch, engine_only: bool) -> None:
    monkeypatch.setenv("RKE_DISABLE_EMBEDDINGS", "1")
    monkeypatch.setenv("GEMINI_API_KEY", "mock-key")
    monkeypatch.setenv("COPILOT_PROVIDER_ORDER", "gemini")
    if engine_only:
        monkeypatch.setenv("COPILOT_ENGINE_ONLY", "true")
    else:
        monkeypatch.delenv("COPILOT_ENGINE_ONLY", raising=False)

    store = KnowledgeStore(tmp_path / "rke_conv.db")
    _seed_c99f1cfe(store)
    prov = _MockConvProvider()
    router = CopilotRouter(
        providers={"gemini": prov},
        limits=ProviderBudgetManager(usage_path=tmp_path / "usage.json"),
        knowledge_store=store,
    )
    live_snap = {
        "as_of": "2026-12-22T22:05:00Z",
        "containers": [
            {"name": "order-service", "health": "paused", "cpu_pct": 0.0, "mem_pct": 44.0},
            {"name": "payment-service", "health": "healthy", "cpu_pct": 4.0, "mem_pct": 42.0},
        ],
        "sources": {"docker_stats": {"stale": False}},
    }

    async def run_conv() -> None:
        sid = "conv-s1"
        # 1. "hi" -> 1 sentence, no headings, 0 LLM calls
        r1 = await router.ask(sid, "hi", snapshot=live_snap)
        assert r1["provider"] == "engine"
        assert prov.calls == 0
        assert "1. Introduction" not in r1["answer"]

        # 2. "why did the agent approve for a confidence score of 56?" -> corrects premise, mentions 85, no INSUFFICIENT
        r2 = await router.ask(sid, "why did the agent approve for a confidence score of 56?", snapshot=live_snap)
        assert r2["sufficiency"]["status"] != "INSUFFICIENT"
        assert "you" in r2["answer"].lower() or "human" in r2["answer"].lower()
        assert "85" in r2["answer"]

        # 3. "if thats the case then why was it given low confidence??" -> mentions components, NOT shadow verdict
        r3 = await router.ask(sid, "if thats the case then why was it given low confidence??", snapshot=live_snap)
        assert "shadow" not in r3["answer"].lower() or "before the sandbox" in r3["answer"].lower()
        assert "grounding" in r3["answer"].lower() or "score" in r3["answer"].lower()

        # 4. "Why did the AI choose this fix?" -> never says "pausing the container", quotes stored root cause
        r4 = await router.ask(sid, "Why did the AI choose this fix?", snapshot=live_snap)
        assert "pausing the container" not in r4["answer"].lower()
        assert "order-service" in r4["answer"].lower()

        # 5. Walkthrough -> consistent shadow verdict, no UNKNOWN stage rows, tier present, timeline shown
        r5 = await router.ask(sid, "Walk me through the last run", snapshot=live_snap)
        assert r5["provider"] == "engine"
        assert len(r5["steps"]) == 10
        assert all("UNKNOWN" not in str(e.get("text")) for e in r5["evidence"])
        sh_step = next(s for s in r5["steps"] if s["phase"] == "shadow")
        assert sh_step["result"] == "NOT_APPLICABLE"

        # 6. Follow-up summary within 3 turns -> timeline NOT repeated
        r6 = await router.ask(sid, "Summarize that run again", snapshot=live_snap)
        assert r6["steps"] == []

        # 7. "What's failing right now?" -> cites live_health with current timestamp
        r7 = await router.ask(sid, "What's failing right now?", snapshot=live_snap)
        assert r7["provider"] == "engine"
        assert "order-service" in r7["answer"]
        assert any(e.get("kind") == "live_health" and e.get("ts") == "2026-12-22T22:05:00Z" for e in r7["evidence"])

        # 8. "Show proof" x2 -> second goes deeper than first
        r8a = await router.ask(sid, "Show proof", snapshot=live_snap)
        r8b = await router.ask(sid, "Show proof", snapshot=live_snap)
        assert r8a["provider"] == "engine" and r8b["provider"] == "engine"
        assert "Raw L3" in r8b["answer"] or len(r8b["evidence"]) >= len(r8a["evidence"])

        for resp in (r1, r2, r3, r4, r5, r6, r7):
            assert "1. Introduction" not in resp["answer"]

    asyncio.run(run_conv())
