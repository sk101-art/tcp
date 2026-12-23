"""Unit tests for Phase K1: KnowledgeStore schema, migrations, and upserts."""
from __future__ import annotations

from pathlib import Path

from server.knowledge.store import KnowledgeStore, make_evidence_id


def test_k1_migrations_and_upserts(tmp_path: Path) -> None:
    db_file = tmp_path / "rke.db"
    store = KnowledgeStore(db_file)
    assert db_file.is_file()
    # Re-running migrate is idempotent
    assert store.migrate() == 1
    assert store.migrate() == 1

    store.upsert_run(
        {
            "run_id": "run-s1-test1",
            "correlation_id": "corr_1",
            "scenario_id": "s1",
            "scenario_title": "Paused order-service",
            "mode": "live",
            "final_state": "VERIFIED",
            "outcome_class": "recovered",
            "target_service": "order-service",
            "mttr_seconds": 120.5,
        }
    )
    # Upsert updates existing run cleanly
    store.upsert_run(
        {
            "run_id": "run-s1-test1",
            "correlation_id": "corr_1",
            "scenario_id": "s1",
            "scenario_title": "Paused order-service",
            "mode": "live",
            "final_state": "VERIFIED",
            "outcome_class": "recovered",
            "target_service": "order-service",
            "mttr_seconds": 115.0,
        }
    )
    assert store.get_run("run-s1-test1")["mttr_seconds"] == 115.0

    ev_id = store.upsert_evidence(
        {
            "run_id": "run-s1-test1",
            "kind": "recovery_check",
            "ts": "2026-12-22T12:00:00Z",
            "service": "order-service",
            "text": "order-service actuator_health DOWN -> UP",
            "source": "audit",
            "source_ref": "corr_1:4",
        }
    )
    assert ev_id == make_evidence_id("audit", "corr_1:4")

    store.upsert_page(
        {
            "page_id": "L1:run-s1-test1:overview",
            "layer": 1,
            "run_id": "run-s1-test1",
            "concept": "overview",
            "title": "Run s1 overview",
            "body_layman": "Order service recovered.",
            "body_dev": "run-s1-test1 VERIFIED MTTR=115.0s",
            "facts": {"mttr_seconds": 115.0},
        }
    )
    store.upsert_page(
        {
            "page_id": "L2:run-s1-test1:recovery",
            "layer": 2,
            "run_id": "run-s1-test1",
            "concept": "recovery",
            "title": "Recovery verification",
            "body_layman": "Service healthy again.",
            "body_dev": "actuator_health UP",
        }
    )
    store.upsert_link("L1:run-s1-test1:overview", "L2:run-s1-test1:recovery", "details", 1)
    store.upsert_link("L2:run-s1-test1:recovery", ev_id, "evidence", 1)

    l2 = store.get_page_with_children("L2:run-s1-test1:recovery")
    assert l2 is not None
    assert len(l2["children"]) == 1
    assert l2["children"][0]["id"] == ev_id
    assert l2["breadcrumbs"][0]["id"] == "L1:run-s1-test1:overview"

    c = store.counts()
    assert c["runs"] == 1
    assert c["pages"] == 2
    assert c["evidence"] == 1
