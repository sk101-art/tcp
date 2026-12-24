"""Copilot provider router: Gemini -> Gemini Backup -> local Ollama -> Engine fallback."""
from __future__ import annotations

import asyncio
import logging
import os
import re
import time
from typing import Any, Dict, List, Optional

from server.copilot.cache import CopilotAnswerCache
from server.copilot.circuit import CircuitBreaker
from server.copilot.limits import ProviderBudgetManager
from server.copilot.prompts import (
    COPILOT_MAX_OUTPUT_TOKENS,
    COPILOT_TEMPERATURE,
    SYSTEM_PROMPT,
)
from server.copilot.providers import (
    BaseCopilotProvider,
    ProviderHttpError,
    build_default_providers,
    get_provider_model,
    has_provider_key,
)
from server.copilot.session import CopilotSessionMemory
from server.knowledge.compose import (
    build_evidence_bundle,
    compose_deterministic,
    compute_safety_verdict,
    explain_approval,
    explain_confidence,
    explain_fix_choice,
    extract_required_slots,
)
from server.knowledge.embed import EmbeddingEngine
from server.knowledge.planner import plan_query
from server.knowledge.search import search as rke_search
from server.knowledge.store import KnowledgeStore
from server.knowledge.sufficiency import check_sufficiency
from server.knowledge.validate import check_slot_coverage, validate_llm_json

logger = logging.getLogger("copilot.router")

# Intents handled deterministically with zero LLM calls (§7.1)
_NO_LLM_INTENTS = frozenset({
    "identity_smalltalk",
    "out_of_scope",
    "evidence_request",
    "run_summary",
    "status_now",
    "impact_cost",
})


def _convert_inline_refs(answer_text: str, resolved_ev: List[Dict[str, Any]], all_items: List[Dict[str, Any]], refs_list: List[str]) -> Tuple[str, List[Dict[str, Any]]]:
    """Convert [E3] inline tags in LLM answer to numbered [1], [2] footnotes matching returned evidence."""
    ev_by_ref = {e["ref"]: e for e in all_items if e.get("ref")}
    ordered_refs: List[str] = []
    for r in re.findall(r"\[(E\d+)\]", answer_text or "") + list(refs_list or []):
        if r in ev_by_ref and r not in ordered_refs:
            ordered_refs.append(r)
    final_ev = [dict(ev_by_ref[r]) for r in ordered_refs] if ordered_refs else list(resolved_ev)
    ref_to_num = {r: idx for idx, r in enumerate(ordered_refs, 1)}
    converted = re.sub(
        r"\[(E\d+)\]",
        lambda m: f"[{ref_to_num[m.group(1)]}]" if m.group(1) in ref_to_num else m.group(0),
        answer_text or "",
    )
    return converted, final_ev


class CopilotRouter:
    """Manages provider ordering, budget/circuit guards, session memory, RKE retrieval, and JSON validation."""

    MAX_QUEUE_PER_PROVIDER = 2

    def __init__(
        self,
        providers: Optional[Dict[str, BaseCopilotProvider]] = None,
        limits: Optional[ProviderBudgetManager] = None,
        circuit: Optional[CircuitBreaker] = None,
        cache: Optional[CopilotAnswerCache] = None,
        knowledge_store: Optional[KnowledgeStore] = None,
        embedder: Optional[EmbeddingEngine] = None,
    ) -> None:
        self.providers: Dict[str, BaseCopilotProvider] = providers if providers is not None else build_default_providers()
        self.limits = limits or ProviderBudgetManager()
        self.circuit = circuit or CircuitBreaker()
        self.cache = cache or CopilotAnswerCache(ttl_seconds=60.0)
        self.knowledge_store = knowledge_store or KnowledgeStore()
        self.embedder = embedder or EmbeddingEngine()
        if os.environ.get("RKE_DISABLE_EMBEDDINGS") != "1":
            self.embedder.start_background_load()
        self.sessions = CopilotSessionMemory(ttl_seconds=1800.0)
        self._semaphores: Dict[str, asyncio.Semaphore] = {
            name: asyncio.Semaphore(1) for name in ("gemini", "gemini_backup", "ollama")
        }
        self._waiting: Dict[str, int] = {name: 0 for name in ("gemini", "gemini_backup", "ollama")}
        self._history: Dict[str, List[Dict[str, str]]] = {}

    def get_provider_order(self) -> List[str]:
        raw = os.environ.get("COPILOT_PROVIDER_ORDER", "gemini,gemini_backup,ollama")
        order = [p.strip().lower() for p in raw.split(",") if p.strip().lower() in self.providers]
        if (
            "gemini" in order
            and "gemini_backup" not in order
            and "gemini_backup" in self.providers
            and os.environ.get("COPILOT_GEMINI_BACKUP_MODEL", "").strip()
        ):
            order.insert(order.index("gemini") + 1, "gemini_backup")
        return order or [p for p in ("gemini", "gemini_backup", "ollama") if p in self.providers]

    def get_status(self) -> Dict[str, Any]:
        order = self.get_provider_order()
        providers_status = {}
        for pname in order:
            key_ok = has_provider_key(pname)
            avail, c_reason = self.circuit.is_available(pname)
            c_state = self.circuit.get_status(pname)
            b_state = self.limits.get_status(pname)
            if not key_ok:
                state = "disabled"
                reason = "no backup model configured" if (pname == "gemini_backup" and os.environ.get("GEMINI_API_KEY", "").strip()) else "no key"
            elif not avail:
                state = c_state.get("state") or "cooling_down"
                reason = c_reason
            else:
                state = "enabled"
                reason = None
            providers_status[pname] = {
                "state": state,
                "reason": reason,
                "model": get_provider_model(pname),
                "in_flight": self._waiting.get(pname, 0),
                **b_state,
            }
        total_cloud_today = sum(
            int((providers_status.get(p) or {}).get("requests_today") or 0)
            for p in ("gemini", "gemini_backup")
        )
        return {
            "provider_order": order,
            "providers": providers_status,
            "cloud_calls_today": total_cloud_today,
        }

    def _resolve_context(
        self,
        plan: Dict[str, Any],
        store: Any,
        snapshot: Optional[Dict[str, Any]],
    ) -> Dict[str, Any]:
        active_run = store.get_current_run() if (store and hasattr(store, "get_current_run")) else None
        recent_runs = self.knowledge_store.list_runs(limit=25, include_replay=True, include_legacy=False)

        entities = plan["entities"]
        target_run_id: Optional[str] = entities.get("run_id")
        if not target_run_id and entities.get("scenario_id"):
            sc = entities["scenario_id"]
            match = next((r for r in recent_runs if r.get("scenario_id") == sc and r.get("mode") != "replay"), None)
            if not match:
                match = next((r for r in recent_runs if r.get("scenario_id") == sc), None)
            if match:
                target_run_id = match["run_id"]
        if not target_run_id and entities.get("services"):
            svc = entities["services"][0]
            match = next((r for r in recent_runs if r.get("target_service") == svc and r.get("mode") != "replay"), None)
            if not match:
                match = next((r for r in recent_runs if r.get("target_service") == svc), None)
            if match:
                target_run_id = match["run_id"]
        if not target_run_id and plan["intent"] in ("run_summary", "explain_decision", "explain_confidence", "evidence_request", "safety_check"):
            if (active_run and active_run.get("run_id") and not str(active_run["run_id"]).startswith("replay-")
                    and any(r["run_id"] == active_run["run_id"] for r in recent_runs)):
                target_run_id = active_run["run_id"]
            elif recent_runs:
                non_rep = next((r for r in recent_runs if r.get("mode") != "replay"), None)
                target_run_id = (non_rep or recent_runs[0])["run_id"]

        run_record = self.knowledge_store.get_run(target_run_id) if target_run_id else None
        timeline = self.knowledge_store.get_timeline(target_run_id) if target_run_id else []

        conn = self.knowledge_store.connect()
        try:
            if target_run_id:
                ev_rows = [
                    dict(r)
                    for r in conn.execute(
                        "SELECT * FROM evidence WHERE run_id = ? ORDER BY ts ASC LIMIT 100",
                        (target_run_id,),
                    ).fetchall()
                ]
            else:
                hits = rke_search(
                    self.knowledge_store,
                    plan["normalized"],
                    depth=3 if plan["depth"] >= 2 else 1,
                    k=10,
                    embedder=self.embedder,
                )
                ev_ids = [h["id"] for h in hits if h.get("layer") == 3]
                if ev_ids:
                    placeholders = ",".join("?" for _ in ev_ids)
                    ev_rows = [
                        dict(r)
                        for r in conn.execute(
                            f"SELECT * FROM evidence WHERE evidence_id IN ({placeholders})",
                            ev_ids,
                        ).fetchall()
                    ]
                else:
                    ev_rows = []
            # "Last incident" means the last real one: never a replay of a recording.
            real_runs = [r for r in recent_runs if r.get("mode") != "replay" and not str(r.get("run_id", "")).startswith("replay-")]
            nearest_run = (real_runs or recent_runs or [None])[0]
            if run_record is None and plan["intent"] == "impact_cost" and nearest_run is not None:
                run_record = nearest_run
                ev_rows = [
                    dict(r)
                    for r in conn.execute(
                        """
                        SELECT evidence_id, kind, ts, service, container, text, source, source_ref
                        FROM evidence
                        WHERE run_id = ?
                        ORDER BY CASE kind WHEN 'impact_sample' THEN 0 ELSE 1 END, ts ASC
                        LIMIT 40
                        """,
                        (run_record["run_id"],),
                    ).fetchall()
                ]
        finally:
            conn.close()

        return {
            "active_run": active_run,
            "run_record": run_record,
            "timeline": timeline,
            "evidence": ev_rows,
            "nearest_run": nearest_run,
            "snapshot": snapshot,
        }

    def _finish_response(
        self,
        session_id: str,
        payload: Dict[str, Any],
        plan: Dict[str, Any],
        run_record: Optional[Dict[str, Any]],
    ) -> Dict[str, Any]:
        rid = (run_record or {}).get("run_id")
        showed_tl = bool(payload.get("steps"))
        inc_proof = plan["intent"] == "evidence_request"
        self.sessions.update(
            session_id,
            focus_run_id=rid,
            intent=plan["intent"],
            concept=plan["intent"],
            depth=plan["depth"],
            answer_text=payload.get("answer") or "",
            showed_timeline=showed_tl,
            increment_proof=inc_proof,
        )
        return payload

    async def ask(
        self,
        session_id: str,
        message: str,
        store: Any = None,
        controller: Any = None,
        snapshot: Optional[Dict[str, Any]] = None,
        depth: Any = "auto",
        run_id: Optional[str] = None,
        audience: str = "simple",
    ) -> Dict[str, Any]:
        t0 = time.perf_counter()
        question = (message or "").strip()
        if not question:
            raise ValueError("Copilot message must not be empty")

        session = self.sessions.get(session_id)
        plan = plan_query(question, depth=depth, run_id=run_id, session=session)

        # Fast path for greeting / smalltalk / out-of-scope: zero DB, zero LLM
        if plan["intent"] in ("identity_smalltalk", "out_of_scope"):
            det = compose_deterministic(
                plan=plan,
                sufficiency={"status": "SUFFICIENT", "missing": [], "fresh": True},
                run_record=None,
                timeline=[],
                evidence_items=[],
                snapshot=snapshot,
                active_run=None,
                nearest_run=None,
                audience=audience,
                question=question,
                session=session,
            )
            det.update(
                {
                    "provider": "engine",
                    "model": "deterministic",
                    "data_as_of": str((snapshot or {}).get("as_of") or "not recorded"),
                    "context_as_of": str((snapshot or {}).get("as_of") or "not recorded"),
                    "depth": plan["depth"],
                    "cached": False,
                    "fallback_reason": None,
                    "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
                }
            )
            return self._finish_response(session_id, det, plan, None)

        # Skills are a direct database fact: answer from the skills table, no LLM.
        if plan["intent"] == "skill_query" and getattr(self, "knowledge_store", None) is not None:
            from server.knowledge.skills import list_skills

            skills = await asyncio.to_thread(list_skills, self.knowledge_store, None)
            approved = [k for k in skills if k.get("status") == "approved"]
            pending = [k for k in skills if k.get("status") in ("candidate", "pending", "proposed")]
            if approved:
                names = "; ".join(str(k.get("title") or k.get("skill_id")) for k in approved[:5])
                ans = (
                    f"Auto-SRE has learned {len(approved)} approved fix{'es' if len(approved) != 1 else ''}: {names} [1]. "
                    "When a new incident matches one of these, it offers the known fix first, before running a full debate."
                )
            else:
                ans = "No fixes have been approved as skills yet. A fix becomes a skill after it recovers a service and an operator approves it [1]."
            if pending:
                ans += f" {len(pending)} more {'is' if len(pending) == 1 else 'are'} waiting for approval on the Skills page."
            det = {
                "mode": "brief",
                "answer": ans,
                "sections": {"introduction": ans, "explanation": "", "reasoning": ""},
                "evidence": [
                    {"ref": "E1", "evidence_id": f"skill_{k.get('skill_id')}", "kind": "skill",
                     "ts": k.get("approved_at") or k.get("created_at"), "service": (k.get("signature") or {}).get("service"),
                     "text": str(k.get("problem_text") or k.get("title")), "source": "skills"}
                    for k in approved[:3]
                ],
                "steps": [],
                "sufficiency": {"status": "SUFFICIENT", "missing": [], "fresh": True},
                "follow_ups": ["What did the last incident cost?", "Summarize the last run"],
                "provider": "engine",
                "model": "deterministic",
                "data_as_of": str((snapshot or {}).get("as_of") or "not recorded"),
                "context_as_of": str((snapshot or {}).get("as_of") or "not recorded"),
                "depth": plan["depth"],
                "cached": False,
                "fallback_reason": None,
                "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
            }
            return self._finish_response(session_id, det, plan, None)

        # Move blocking SQLite + search work to worker thread (§6.2)
        ctx = await asyncio.to_thread(self._resolve_context, plan, store, snapshot)
        suff = check_sufficiency(
            plan=plan,
            run_record=ctx["run_record"],
            timeline=ctx["timeline"],
            evidence=ctx["evidence"],
            snapshot=snapshot,
            active_run=ctx["active_run"],
        )
        bundle = build_evidence_bundle(
            evidence=ctx["evidence"],
            run_record=ctx["run_record"],
            timeline=ctx["timeline"],
            snapshot=snapshot,
            intent=plan["intent"],
        )
        as_of = str((snapshot or {}).get("as_of") or (ctx["run_record"] or {}).get("ended_at") or "not recorded")

        engine_only = os.environ.get("COPILOT_ENGINE_ONLY", "").strip().lower() in ("1", "true", "yes")
        skip_llm = (
            engine_only
            or plan["intent"] in _NO_LLM_INTENTS
            or suff["status"] == "INSUFFICIENT"
        )

        if skip_llm:
            det = compose_deterministic(
                plan=plan,
                sufficiency=suff,
                run_record=ctx["run_record"],
                timeline=ctx["timeline"],
                evidence_items=bundle["evidence_items"],
                snapshot=snapshot,
                active_run=ctx["active_run"],
                nearest_run=ctx["nearest_run"],
                audience=audience,
                question=question,
                session=session,
            )
            det.update(
                {
                    "provider": "engine",
                    "model": "deterministic",
                    "data_as_of": as_of,
                    "context_as_of": as_of,
                    "depth": plan["depth"],
                    "cached": False,
                    "fallback_reason": None,
                    "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
                }
            )
            return self._finish_response(session_id, det, plan, ctx["run_record"])

        focus_id = (ctx["run_record"] or {}).get("run_id") or ""
        cache_key_ver = f"{plan['intent']}:{plan['depth']}:{audience}:{focus_id}:{(ctx['run_record'] or {}).get('content_hash')}:{bundle['estimated_tokens']}"
        cached = self.cache.get(question, cache_key_ver)
        if cached is not None:
            cached["cached"] = True
            cached["data_as_of"] = as_of
            cached["context_as_of"] = as_of
            return self._finish_response(session_id, cached, plan, ctx["run_record"])

        # Deterministic fixed facts from §5
        fixed_verdict = compute_safety_verdict(plan["intent"], ctx["run_record"], ctx["active_run"])
        fixed_fact = ""
        forbidden: List[str] = []
        if plan["intent"] == "explain_confidence":
            fixed_fact = explain_confidence(ctx["run_record"])
            forbidden = ["because shadow verification", "shadow_verdict pulled", "because sandbox"]
        elif plan["intent"] == "explain_decision":
            q_low = question.lower()
            if any(w in q_low for w in ("approve", "agent approve", "did it approve")):
                fixed_fact = explain_approval(ctx["run_record"], ctx["evidence"], active_run=ctx["active_run"], question=question)
            else:
                fixed_fact = explain_fix_choice(ctx["run_record"], ctx["evidence"])
                forbidden = ["pausing the container", "pausing order-service for fault rollback"]

        req_slots = extract_required_slots(
            plan["intent"], ctx["run_record"], ctx["timeline"], snapshot, ctx["active_run"]
        )

        # Pass only last user message + <=40-word last_answer_summary + evidence bundle (§2)
        summary_block = f"PREVIOUS TURN SUMMARY: {session.last_answer_summary}\n" if session.last_answer_summary else ""
        verdict_block = f"FIXED SAFETY VERDICT (do not contradict): {fixed_verdict}\n" if fixed_verdict else ""
        fact_block = f"FIXED FACT (do not contradict): {fixed_fact}\n" if fixed_fact else ""
        slots_block = (
            "REQUIRED FACTS TO INCLUDE:\n" + "\n".join(f"- {k}: {v}" for k, v in req_slots.items()) + "\n"
            if req_slots
            else ""
        )
        messages = [
            {
                "role": "user",
                "content": (
                    f"AUDIENCE: {audience}\nDEPTH: L{plan['depth']}\n"
                    f"{summary_block}{verdict_block}{fact_block}{slots_block}"
                    f"EVIDENCE BUNDLE:\n{bundle['bundle_text']}\n\n"
                    f"OPERATOR QUESTION:\n{question}"
                ),
            }
        ]

        skip_reasons: List[str] = []
        order = self.get_provider_order()
        est_tokens = bundle["estimated_tokens"]

        for idx, pname in enumerate(order):
            provider = self.providers[pname]
            if not has_provider_key(pname):
                reason = "no backup model configured" if (pname == "gemini_backup" and os.environ.get("GEMINI_API_KEY", "").strip()) else "no key"
                skip_reasons.append(f"{pname}: {reason}")
                continue

            avail, c_reason = self.circuit.is_available(pname)
            if not avail:
                skip_reasons.append(c_reason or f"{pname}: circuit open")
                continue

            ok_budget, b_reason = self.limits.can_consume(pname, estimated_tokens=est_tokens)
            if not ok_budget:
                skip_reasons.append(b_reason or f"{pname}: budget exhausted")
                continue

            if self._waiting.get(pname, 0) >= self.MAX_QUEUE_PER_PROVIDER:
                skip_reasons.append(f"{pname}: busy (waiting for previous answer)")
                continue

            sem = self._semaphores.setdefault(pname, asyncio.Semaphore(1))
            self._waiting[pname] = self._waiting.get(pname, 0) + 1
            acquired = False
            try:
                await asyncio.wait_for(sem.acquire(), timeout=25.0)
                acquired = True

                avail2, c_reason2 = self.circuit.is_available(pname)
                if not avail2:
                    skip_reasons.append(c_reason2 or f"{pname}: circuit open")
                    continue
                ok2, b_reason2 = self.limits.can_consume(pname, estimated_tokens=est_tokens)
                if not ok2:
                    skip_reasons.append(b_reason2 or f"{pname}: budget exhausted")
                    continue

                validated_data = None
                attempt_msgs = list(messages)
                for attempt in range(2):
                    resp = await asyncio.wait_for(
                        provider.complete(
                            messages=attempt_msgs,
                            max_output_tokens=COPILOT_MAX_OUTPUT_TOKENS,
                            temperature=COPILOT_TEMPERATURE,
                            system_prompt=SYSTEM_PROMPT,
                        ),
                        timeout=25.0,
                    )
                    usage = resp.get("usage") or {}
                    total_tok = int(usage.get("total_tokens") or (est_tokens + 100))
                    self.limits.record_request(pname, total_tokens=total_tok)
                    self.circuit.record_success(pname)

                    ok_val, parsed, val_errors = validate_llm_json(
                        resp["text"],
                        bundle["evidence_items"],
                        bundle_text=bundle["bundle_text"],
                        expected_verdict=fixed_verdict,
                        forbidden_phrases=forbidden,
                    )
                    if ok_val and parsed is not None:
                        validated_data = parsed
                        break
                    if attempt == 0:
                        attempt_msgs = list(messages) + [
                            {"role": "assistant", "content": resp["text"]},
                            {"role": "user", "content": f"Validation failed: {'; '.join(val_errors)}. Fix and return valid JSON only."},
                        ]

                fallback_reason = "; ".join(skip_reasons) if (idx > 0 and skip_reasons) else None
                if validated_data is None:
                    det = compose_deterministic(
                        plan=plan,
                        sufficiency=suff,
                        run_record=ctx["run_record"],
                        timeline=ctx["timeline"],
                        evidence_items=bundle["evidence_items"],
                        snapshot=snapshot,
                        active_run=ctx["active_run"],
                        nearest_run=ctx["nearest_run"],
                        audience=audience,
                        question=question,
                        session=session,
                    )
                    det.update(
                        {
                            "provider": "engine",
                            "model": "deterministic (validation fallback)",
                            "data_as_of": as_of,
                            "context_as_of": as_of,
                            "depth": plan["depth"],
                            "cached": False,
                            "fallback_reason": fallback_reason or "LLM output failed evidence validation",
                            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
                        }
                    )
                    return self._finish_response(session_id, det, plan, ctx["run_record"])

                det_fallback = compose_deterministic(
                    plan=plan,
                    sufficiency=suff,
                    run_record=ctx["run_record"],
                    timeline=ctx["timeline"],
                    evidence_items=bundle["evidence_items"],
                    snapshot=snapshot,
                    active_run=ctx["active_run"],
                    nearest_run=ctx["nearest_run"],
                    audience=audience,
                    question=question,
                    session=session,
                )

                if "answer" in validated_data:
                    raw_answer = validated_data["answer"]
                    raw_refs = validated_data.get("refs") or []
                    converted_answer, resolved_ev = _convert_inline_refs(
                        raw_answer, bundle["evidence_items"][:3], bundle["evidence_items"], raw_refs
                    )
                    _, missing_slots = check_slot_coverage(plan["intent"], converted_answer, req_slots)
                    if req_slots and len(missing_slots) > len(req_slots) / 2.0:
                        det_fallback.update(
                            {
                                "provider": "engine",
                                "model": "deterministic (slot-coverage fallback)",
                                "data_as_of": as_of,
                                "context_as_of": as_of,
                                "depth": plan["depth"],
                                "cached": False,
                                "fallback_reason": fallback_reason or f"LLM omitted >50% required slots: {missing_slots}",
                                "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
                            }
                        )
                        return self._finish_response(session_id, det_fallback, plan, ctx["run_record"])
                    if missing_slots:
                        kf = "; ".join(f"{k}={req_slots[k]}" for k in missing_slots)
                        converted_answer = f"{converted_answer}\n\nKey facts: {kf}"
                    followups_out = validated_data.get("followups") or det_fallback.get("follow_ups", [])
                    sections_out = {"introduction": converted_answer, "explanation": "", "reasoning": ""}
                else:
                    # Legacy 3-section JSON compatibility
                    prose_all = f"{validated_data['introduction']} {validated_data['explanation']} {validated_data['reasoning']}"
                    _, missing_slots = check_slot_coverage(plan["intent"], prose_all, req_slots)
                    if req_slots and len(missing_slots) > len(req_slots) / 2.0:
                        det_fallback.update(
                            {
                                "provider": "engine",
                                "model": "deterministic (slot-coverage fallback)",
                                "data_as_of": as_of,
                                "context_as_of": as_of,
                                "depth": plan["depth"],
                                "cached": False,
                                "fallback_reason": fallback_reason or f"LLM omitted >50% required slots: {missing_slots}",
                                "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
                            }
                        )
                        return self._finish_response(session_id, det_fallback, plan, ctx["run_record"])
                    ev_by_ref = {e["ref"]: e for e in bundle["evidence_items"]}
                    resolved_ev = []
                    for item in validated_data.get("evidence") or []:
                        ref = item.get("ref")
                        if ref in ev_by_ref:
                            merged = dict(ev_by_ref[ref])
                            merged["why"] = item.get("why") or ""
                            resolved_ev.append(merged)
                    expl_text = validated_data["explanation"]
                    if missing_slots:
                        kf = "; ".join(f"{k}={req_slots[k]}" for k in missing_slots)
                        expl_text = f"{expl_text}\n\nKey facts: {kf}"
                    converted_answer = f"{validated_data['introduction']}\n\n{expl_text}".strip()
                    followups_out = validated_data.get("follow_ups") or det_fallback.get("follow_ups", [])
                    sections_out = {"introduction": validated_data["introduction"], "explanation": expl_text, "reasoning": validated_data["reasoning"]}

                forced_mode = "proof" if (plan["intent"] == "safety_check" or (plan.get("entities") or {}).get("wants_proof")) else "brief"
                result = {
                    "mode": forced_mode,
                    "answer": converted_answer,
                    "sections": sections_out,
                    "evidence": resolved_ev or bundle["evidence_items"][:3],
                    "steps": [],
                    "sufficiency": suff,
                    "follow_ups": followups_out[:3],
                    "provider": pname,
                    "model": resp.get("model") or get_provider_model(pname),
                    "data_as_of": as_of,
                    "context_as_of": as_of,
                    "depth": plan["depth"],
                    "estimated_input_tokens": est_tokens,
                    "cached": False,
                    "fallback_reason": fallback_reason,
                    "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
                }
                self.cache.set(question, cache_key_ver, result)
                return self._finish_response(session_id, result, plan, ctx["run_record"])
            except asyncio.TimeoutError:
                self.circuit.record_failure(pname, status_code=504, reason=f"{pname} timed out")
                skip_reasons.append(f"{pname}: timed out")
            except ProviderHttpError as exc:
                self.circuit.record_failure(
                    pname,
                    status_code=exc.status_code,
                    retry_after_seconds=getattr(exc, "retry_after_seconds", None),
                    reason=str(exc),
                )
                skip_reasons.append(str(exc))
            except Exception as exc:
                self.circuit.record_failure(pname, status_code=500, reason=str(exc))
                skip_reasons.append(f"{pname}: {exc}")
            finally:
                if acquired:
                    sem.release()
                self._waiting[pname] = max(0, self._waiting.get(pname, 0) - 1)

        det_all = compose_deterministic(
            plan=plan,
            sufficiency=suff,
            run_record=ctx["run_record"],
            timeline=ctx["timeline"],
            evidence_items=bundle["evidence_items"],
            snapshot=snapshot,
            active_run=ctx["active_run"],
            nearest_run=ctx["nearest_run"],
            audience=audience,
            question=question,
            session=session,
        )
        det_all.update(
            {
                "provider": "engine",
                "model": "deterministic",
                "data_as_of": as_of,
                "context_as_of": as_of,
                "depth": plan["depth"],
                "cached": False,
                "fallback_reason": "; ".join(skip_reasons) if skip_reasons else "All LLM providers unavailable",
                "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
            }
        )
        return self._finish_response(session_id, det_all, plan, ctx["run_record"])
