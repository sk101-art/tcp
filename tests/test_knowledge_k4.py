"""Unit tests & 40-query evaluation gate for Phase K4 Hybrid Search."""
from __future__ import annotations

import os
import time
from pathlib import Path
from typing import Any, Dict, List

import pytest
import yaml

from server.knowledge.embed import EmbeddingEngine
from server.knowledge.ingest import ingest_single_run
from server.knowledge.search import expand_query_terms, search
from server.knowledge.store import KnowledgeStore

EVAL_PATH = Path(__file__).resolve().parent / "knowledge" / "eval_queries.yaml"


def _seed_fixture_runs(store: KnowledgeStore) -> None:
    # Fixture 1: s1 recovered on order-service
    ingest_single_run(
        store,
        "run-s1-eval",
        [
            {"type": "meta", "scenario_id": "s1", "source_run_id": "run-s1-eval", "correlation_id": "corr_eval_s1"},
            {"type": "event", "subject": "autosre.phase3.debate.turn.v1", "data": {"timestamp": "2026-12-22T10:00:10Z", "event_id": "ev_s1_d1", "payload": {"stream_type": "orchestrator", "consensus_rc": "order-service container paused", "confidence": 65}}},
            {"type": "event", "subject": "autosre.phase4.stage.v1", "data": {"timestamp": "2026-12-22T10:00:30Z", "event_id": "ev_s1_sh1", "payload": {"stage": "verification", "status": "PASSED", "detail": "order-service recovered in shadow"}}},
        ],
        [
            {"timestamp": "2026-12-22T10:00:40Z", "event_type": "autosre.policy.decision.v1", "run_id": "run-s1-eval", "correlation_id": "corr_eval_s1", "payload": {"decision": "NEEDS_APPROVAL", "confidence": 65.0, "reasons": ["AI-proposed: restart_service(order-service)"], "plan": [{"type": "recover_chaos", "target": "order-service", "fault_name": "pause_container"}]}},
            {"timestamp": "2026-12-22T10:01:00Z", "event_type": "autosre.execution.live.v1", "run_id": "run-s1-eval", "correlation_id": "corr_eval_s1", "payload": {"steps": [{"type": "restart_service", "target": "order-service", "status": "SUCCEEDED"}]}},
            {"timestamp": "2026-12-22T10:02:10Z", "event_type": "autosre.recovery.verified.v1", "run_id": "run-s1-eval", "correlation_id": "corr_eval_s1", "payload": {"status": "VERIFIED", "mttr_seconds": 130.0}},
        ],
    )
    # Fixture 2: s2 recovered on payment-service
    ingest_single_run(
        store,
        "run-s2-eval",
        [
            {"type": "meta", "scenario_id": "s2", "source_run_id": "run-s2-eval", "correlation_id": "corr_eval_s2"},
            {"type": "event", "subject": "autosre.phase3.debate.turn.v1", "data": {"timestamp": "2026-12-22T11:00:10Z", "event_id": "ev_s2_d1", "payload": {"stream_type": "orchestrator", "consensus_rc": "payment-service latency and unresponsive endpoint", "confidence": 68}}},
        ],
        [
            {"timestamp": "2026-12-22T11:00:40Z", "event_type": "autosre.policy.decision.v1", "run_id": "run-s2-eval", "correlation_id": "corr_eval_s2", "payload": {"decision": "NEEDS_APPROVAL", "confidence": 68.0, "reasons": ["AI-proposed: restart_service(payment-service)"], "plan": [{"type": "restart_service", "target": "payment-service"}]}},
            {"timestamp": "2026-12-22T11:02:00Z", "event_type": "autosre.recovery.verified.v1", "run_id": "run-s2-eval", "correlation_id": "corr_eval_s2", "payload": {"status": "VERIFIED", "mttr_seconds": 110.0}},
        ],
    )
    # Fixture 3: s3 blocked by safety veto
    ingest_single_run(
        store,
        "run-s3-eval",
        [
            {"type": "meta", "scenario_id": "s3", "source_run_id": "run-s3-eval", "correlation_id": "corr_eval_s3"},
        ],
        [
            {"timestamp": "2026-12-22T12:00:10Z", "event_type": "autosre.policy.decision.v1", "run_id": "run-s3-eval", "correlation_id": "corr_eval_s3", "payload": {"decision": "BLOCKED", "veto": True, "confidence": 47.0, "reasons": ["VETO: workload.reset.namespace (Layer 2 Scoped Destructive Pattern)"], "plan": [{"type": "manual_step", "target": "api-gateway"}]}},
        ],
    )


def _eval_set(store: KnowledgeStore, embedder: EmbeddingEngine, qlist: List[Dict[str, Any]]) -> Dict[str, float]:
    hits_at_5 = 0
    mrr_sum = 0.0
    latencies_ms: List[float] = []
    for q in qlist:
        t0 = time.perf_counter()
        res = search(
            store,
            q["query"],
            filters=q.get("filters"),
            depth=int(q.get("depth", 1)),
            k=5,
            embedder=embedder,
        )
        latencies_ms.append((time.perf_counter() - t0) * 1000.0)
        exp_sub = q["expected_id_contains"]
        rank_found = next((idx for idx, item in enumerate(res, 1) if exp_sub in item["id"]), None)
        if rank_found is not None:
            hits_at_5 += 1
            mrr_sum += 1.0 / rank_found
    latencies_ms.sort()
    p95 = latencies_ms[max(0, int(0.95 * len(latencies_ms)) - 1)]
    return {
        "recall_at_5": hits_at_5 / len(qlist),
        "mrr": mrr_sum / len(qlist),
        "p95_ms": p95,
    }


def test_k4_bm25_fallback_and_eval_set(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("RKE_DISABLE_EMBEDDINGS", "1")
    embedder = EmbeddingEngine()
    assert embedder.ensure_loaded() is False  # Graceful degradation

    store = KnowledgeStore(tmp_path / "rke_eval.db")
    _seed_fixture_runs(store)

    assert "unhealthy" in expand_query_terms("down")
    assert "order-service" in expand_query_terms("order")

    raw_yaml = yaml.safe_load(EVAL_PATH.read_text(encoding="utf-8"))
    queries: List[Dict[str, Any]] = raw_yaml["queries"]
    messy: List[Dict[str, Any]] = raw_yaml["messy_queries"]
    assert len(queries) == 40
    assert len(messy) == 10

    base_metrics = _eval_set(store, embedder, queries)
    messy_metrics = _eval_set(store, embedder, messy)
    print(f"K4_EVAL base={base_metrics} messy={messy_metrics} vector_active={embedder.is_ready()}")

    assert base_metrics["recall_at_5"] >= 0.90, f"Recall@5={base_metrics['recall_at_5']:.3f} < 0.90"
    assert base_metrics["mrr"] >= 0.75, f"MRR={base_metrics['mrr']:.3f} < 0.75"
    assert base_metrics["p95_ms"] < 150.0, f"p95={base_metrics['p95_ms']:.2f}ms >= 150ms"
    assert messy_metrics["recall_at_5"] >= 0.80, f"Messy Recall@5={messy_metrics['recall_at_5']:.3f} < 0.80"


@pytest.mark.skipif(not __import__("importlib").util.find_spec("sentence_transformers"), reason="needs sentence-transformers and the all-MiniLM-L6-v2 model download")
def test_k4_vector_active_eval_set(tmp_path: Path, monkeypatch) -> None:
    from server.knowledge.embed import index_store_embeddings

    monkeypatch.delenv("RKE_DISABLE_EMBEDDINGS", raising=False)
    embedder = EmbeddingEngine()
    assert embedder.ensure_loaded() is True

    store = KnowledgeStore(tmp_path / "rke_vec.db")
    _seed_fixture_runs(store)
    indexed = index_store_embeddings(store, embedder)
    assert indexed > 0

    raw_yaml = yaml.safe_load(EVAL_PATH.read_text(encoding="utf-8"))
    queries: List[Dict[str, Any]] = raw_yaml["queries"]
    messy: List[Dict[str, Any]] = raw_yaml["messy_queries"]

    base_vec = _eval_set(store, embedder, queries)
    messy_vec = _eval_set(store, embedder, messy)
    print(f"K4_EVAL_VEC base={base_vec} messy={messy_vec} vector_active={embedder.is_ready()} indexed={indexed}")

    assert base_vec["recall_at_5"] >= 0.90
    assert base_vec["mrr"] >= 0.75
    assert base_vec["p95_ms"] < 150.0
    assert messy_vec["recall_at_5"] >= 0.80
