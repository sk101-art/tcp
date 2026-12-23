"""Acceptance tests for Phase K5: Copilot orchestrator, sufficiency, validator, and composer."""
from __future__ import annotations

import asyncio
import json
import time
from pathlib import Path
from typing import Any, Dict, List

import pytest

from server.copilot.limits import ProviderBudgetManager
from server.copilot.providers import BaseCopilotProvider
from server.copilot.router import CopilotRouter
from server.knowledge.ingest import ingest_single_run
from server.knowledge.store import KnowledgeStore


class _JsonMockProvider(BaseCopilotProvider):
    def __init__(self, name: str, payload_fn) -> None:
        self.name = name
        self.payload_fn = payload_fn
        self.calls = 0

    async def complete(
        self,
        messages: List[Dict[str, str]],
        max_output_tokens: int = 400,
        temperature: float = 0.2,
        system_prompt: str = "",
    ) -> Dict[str, Any]:
        self.calls += 1
        return {
            "text": self.payload_fn(self.calls, messages),
            "provider": self.name,
            "model": f"{self.name}-mock",
            "usage": {"total_tokens": 80},
        }


def _seed_s1(store: KnowledgeStore) -> None:
    ingest_single_run(
        store,
        "run-s1-k5",
        [
            {"type": "meta", "scenario_id": "s1", "source_run_id": "run-s1-k5", "correlation_id": "corr_k5"},
            {"type": "event", "subject": "autosre.phase4.stage.v1", "data": {"timestamp": "2026-12-22T12:00:10Z", "event_id": "ev_k5_sh", "payload": {"stage": "verification", "status": "PASSED"}}},
        ],
        [
            {"timestamp": "2026-12-22T12:00:20Z", "event_type": "autosre.policy.decision.v1", "run_id": "run-s1-k5", "correlation_id": "corr_k5", "payload": {"decision": "NEEDS_APPROVAL", "confidence": 65.0, "reasons": ["AI-proposed: restart_service(order-service)"], "plan": [{"type": "recover_chaos", "target": "order-service", "fault_name": "pause_container"}]}},
            {"timestamp": "2026-12-22T12:01:00Z", "event_type": "autosre.execution.live.v1", "run_id": "run-s1-k5", "correlation_id": "corr_k5", "payload": {"steps": [{"type": "restart_service", "target": "order-service", "status": "SUCCEEDED"}]}},
            {"timestamp": "2026-12-22T12:02:10Z", "event_type": "autosre.recovery.verified.v1", "run_id": "run-s1-k5", "correlation_id": "corr_k5", "payload": {"status": "VERIFIED", "mttr_seconds": 130.0}},
        ],
    )


def test_k5_orchestrator_acceptance(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("COPILOT_PROVIDER_ORDER", "ollama")
    monkeypatch.delenv("COPILOT_ENGINE_ONLY", raising=False)

    kstore = KnowledgeStore(tmp_path / "rke.db")
    _seed_s1(kstore)

    # 1. Identity smalltalk -> deterministic, < 100ms, 0 LLM calls
    mock_prov = _JsonMockProvider("ollama", lambda c, m: "{}")
    router = CopilotRouter(
        providers={"ollama": mock_prov},
        limits=ProviderBudgetManager(usage_path=tmp_path / "usage.json"),
        knowledge_store=kstore,
    )
    t0 = time.perf_counter()
    res_id = asyncio.run(router.ask("s1", "whats your name"))
    dt_ms = (time.perf_counter() - t0) * 1000.0
    assert res_id["provider"] == "engine"
    assert mock_prov.calls == 0
    assert dt_ms < 100.0
    assert "Hi!" in res_id["sections"]["introduction"]

    # 2. Safety check with NO active run and no stored runs -> INSUFFICIENT, 0 LLM calls
    empty_router = CopilotRouter(
        providers={"ollama": mock_prov},
        limits=ProviderBudgetManager(usage_path=tmp_path / "usage_empty.json"),
        knowledge_store=KnowledgeStore(tmp_path / "rke_empty.db"),
    )
    res_insuff = asyncio.run(empty_router.ask("s1", "Is it safe to approve?"))
    assert res_insuff["provider"] == "engine"
    assert res_insuff["sufficiency"]["status"] == "INSUFFICIENT"
    assert mock_prov.calls == 0

    # 3. Fabricated ref / unverified number -> validator rejects -> retry -> deterministic composer
    bad_prov = _JsonMockProvider(
        "ollama",
        lambda c, m: json.dumps({
            "mode": "walkthrough",
            "introduction": "Summary",
            "explanation": "Expl",
            "reasoning": "Reas",
            "evidence": [{"ref": "E999", "why": "FAKE_REF_NOT_IN_BUNDLE"}],
            "steps": [],
            "sufficiency": {"enough": True, "missing": []},
            "follow_ups": [],
        }),
    )
    router.providers["ollama"] = bad_prov
    res_fab = asyncio.run(router.ask("s1", "Why did the AI choose this fix?"))
    assert bad_prov.calls == 2  # initial + 1 retry
    assert res_fab["provider"] == "engine"
    res_sum = asyncio.run(router.ask("s1", "Summarize the last run"))
    assert "s1" in res_sum["answer"]
    assert len(res_sum["steps"]) == 10

    # 4. Engine-only mode answers all core intents usefully
    monkeypatch.setenv("COPILOT_ENGINE_ONLY", "true")
    class _FakeStore:
        def get_current_run(self):
            return {
                "run_id": "run-s1-k5",
                "state": "NEEDS_APPROVAL",
                "latest_action": {
                    "decision": {
                        "decision": "NEEDS_APPROVAL",
                        "veto": False,
                        "confidence": 65.0,
                        "shadow_status": "PASSED",
                        "reasons": ["AI-proposed: restart_service(order-service)"],
                    }
                },
            }

    res_safe = asyncio.run(router.ask("s1", "Is it safe to approve?", store=_FakeStore()))
    assert res_safe["mode"] == "proof"
    assert res_safe["sufficiency"]["status"] == "SUFFICIENT"
    assert "Safe to approve" in res_safe["sections"]["introduction"]

    res_logs = asyncio.run(router.ask("s1", "Show me the logs for order-service from the last run"))
    assert res_logs["depth"] == 3
    assert len(res_logs["evidence"]) >= 1


def test_deterministic_safety_verdict_and_evidence_ranking():
    from server.knowledge.compose import compute_safety_verdict, rank_evidence_for_intent
    from server.knowledge.validate import validate_llm_json

    # 1. Verdict matrix
    assert compute_safety_verdict("safety_check", None, {
        "latest_action": {"decision": {"decision": "BLOCKED", "veto": True, "shadow_status": "PASSED", "confidence": 90}}
    }) == "Not safe"
    assert compute_safety_verdict("safety_check", None, {
        "latest_action": {"decision": {"decision": "NEEDS_APPROVAL", "veto": False, "shadow_status": "FAILED", "confidence": 65}}
    }) == "Not safe"
    v_human = compute_safety_verdict("safety_check", None, {
        "latest_action": {"decision": {"decision": "NEEDS_APPROVAL", "veto": False, "shadow_status": "PASSED", "confidence": 65}}
    })
    assert v_human == "Safe to approve with human check (not auto-approved: confidence 65 < 85)"
    assert compute_safety_verdict("safety_check", None, {
        "latest_action": {"decision": {"decision": "NEEDS_APPROVAL", "veto": False, "shadow_status": "NOT_APPLICABLE", "confidence": 65}}
    }) == "Needs caution: fix not verified in sandbox"
    assert compute_safety_verdict("safety_check", None, {
        "latest_action": {"decision": {"decision": "AUTO", "veto": False, "shadow_status": "PASSED", "confidence": 92}}
    }) == "Safe; eligible for automatic execution"

    # 2. Validator rejects contradicting verdict
    bad_json = json.dumps({
        "mode": "proof",
        "introduction": "Not safe because confidence 65 < 85.",
        "explanation": "Shadow PASSED and veto=False.",
        "reasoning": "Confidence is below 85.",
        "evidence": [],
        "steps": [],
        "sufficiency": {"enough": True, "missing": []},
        "follow_ups": [],
    })
    ok, _, errs = validate_llm_json(bad_json, [], bundle_text="65", expected_verdict=v_human)
    assert ok is False
    assert any("contradicts" in e.lower() for e in errs)

    # 3. Causal ranking puts chaos/health/debate/shadow/policy/recovery ahead of actuator noise logs
    noisy_ev = [
        {"evidence_id": "e_noise", "kind": "log_line", "ts": "2026-01-01T00:00:01Z", "text": "NoResourceFoundException: No static resource actuator/health"},
        {"evidence_id": "e_chaos", "kind": "chaos_event", "ts": "2026-01-01T00:00:02Z", "text": "chaos pause_container order-service"},
        {"evidence_id": "e_health", "kind": "health_change", "ts": "2026-01-01T00:00:03Z", "text": "order-service health DOWN probe=6.0s"},
        {"evidence_id": "e_shadow", "kind": "shadow_stage", "ts": "2026-01-01T00:00:04Z", "text": "verification PASSED"},
        {"evidence_id": "e_rec", "kind": "recovery_check", "ts": "2026-01-01T00:00:05Z", "text": "recovery VERIFIED MTTR=172.6s"},
    ]
    ranked = rank_evidence_for_intent(noisy_ev, "run_summary")
    assert ranked[-1]["evidence_id"] == "e_noise"
    assert ranked[0]["evidence_id"] == "e_chaos"
