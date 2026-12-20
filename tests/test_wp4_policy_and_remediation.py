"""Unit tests for WP4 policy gate, allowlisted live executor, recovery, and approvals."""
from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from server.engine_controller import EngineController
from server.live_event_store import LiveEventStore
from server.remediation.audit import RemediationAuditStore
from server.remediation.live_executor import LiveExecutor, plan_from_result
from server.remediation.policy import (
    DECISION_AUTO,
    DECISION_BLOCKED,
    DECISION_NEEDS_APPROVAL,
    evaluate_policy,
)
from server.remediation.recovery import verify_recovery
from shared.subjects import (
    AUTOSRE_EXECUTION_LIVE,
    AUTOSRE_RECOVERY_FAILED,
    AUTOSRE_RECOVERY_VERIFIED,
    AUTOSRE_RL_FEEDBACK,
)


def _base_result(**overrides):
    res = {
        "incident_id": "postgres-db_11",
        "correlation_id": "corr_" + "a" * 32,
        "tier": "TIER_1",
        "confidence": 92.0,
        "veto": False,
        "shadow_status": "VERIFIED",
        "intent": {
            "intent_type": "postgres.setting.update",
            "target_ref": {"canonical_name": "postgres-db"},
            "parameters": {"setting_name": "max_connections", "value": "200"},
        },
        "rl_advisory": {"recommendation": "EXECUTE_NOW", "advisory_confidence": 0.9},
    }
    res.update(overrides)
    return res


def test_policy_veto_and_shadow_failure_always_blocked():
    veto_dec = evaluate_policy(_base_result(veto=True))
    assert veto_dec.decision == DECISION_BLOCKED

    shadow_fail_dec = evaluate_policy(_base_result(shadow_status="FAILED"))
    assert shadow_fail_dec.decision == DECISION_BLOCKED

    shadow_missing_dec = evaluate_policy(_base_result(shadow_status=""))
    assert shadow_missing_dec.decision == DECISION_BLOCKED


def test_policy_auto_vs_needs_approval():
    auto_dec = evaluate_policy(_base_result())
    assert auto_dec.decision == DECISION_AUTO
    assert auto_dec.allowlisted is True

    low_conf = evaluate_policy(_base_result(confidence=84.9))
    assert low_conf.decision == DECISION_NEEDS_APPROVAL

    tier2 = evaluate_policy(_base_result(tier="TIER_2"))
    assert tier2.decision == DECISION_NEEDS_APPROVAL


def test_rl_advice_cannot_change_policy_decision():
    # Even if RL says EXECUTE_NOW on a vetoed or low-confidence result, decision stays BLOCKED / NEEDS_APPROVAL
    blocked = evaluate_policy(
        _base_result(veto=True, rl_advisory={"recommendation": "EXECUTE_NOW", "advisory_confidence": 0.99})
    )
    assert blocked.decision == DECISION_BLOCKED

    needs = evaluate_policy(
        _base_result(tier="TIER_2", rl_advisory={"recommendation": "EXECUTE_NOW", "advisory_confidence": 0.99})
    )
    assert needs.decision == DECISION_NEEDS_APPROVAL

    # Even if RL says ABORT on an eligible TIER_1 AUTO result, decision stays AUTO
    auto = evaluate_policy(
        _base_result(rl_advisory={"recommendation": "ABORT", "advisory_confidence": 0.99})
    )
    assert auto.decision == DECISION_AUTO


def test_plan_from_result_maps_unmappable_and_out_of_bounds_to_manual_step():
    # Disallowed target
    p1 = plan_from_result({
        "intent": {"intent_type": "restart_service", "target": "nginx-edge"}
    })
    assert p1[0]["type"] == "manual_step"

    # Out-of-bounds CPU and memory
    p2 = plan_from_result({
        "intent": {
            "intent_type": "set_resources",
            "target": "order-service",
            "parameters": {"cpu": 8.0, "memory": "4g"},
        }
    })
    assert p2[0]["type"] == "manual_step"

    # Disallowed Postgres setting / out-of-bounds max_connections
    p3 = plan_from_result({
        "intent": {
            "intent_type": "postgres_setting",
            "target": "postgres-db",
            "parameters": {"setting_name": "shared_buffers", "value": "2GB"},
        }
    })
    assert p3[0]["type"] == "manual_step"

    p4 = plan_from_result({
        "intent": {
            "intent_type": "postgres_setting",
            "target": "postgres-db",
            "parameters": {"setting_name": "max_connections", "value": "999"},
        }
    })
    assert p4[0]["type"] == "manual_step"

    # Valid allowlisted plan with chaos_context
    p_ok = plan_from_result(
        {
            "intent": {
                "intent_type": "set_resources",
                "target": "order-service",
                "parameters": {"cpu": 1.0, "memory": "512m"},
            }
        },
        chaos_context={"fault_name": "http_slow", "target": "order-service"},
    )
    assert [s["type"] for s in p_ok] == ["recover_chaos", "set_resources"]


def test_live_executor_uses_list_subprocess_and_executes_once(tmp_path):
    calls = []

    def fake_runner(cmd, **kwargs):
        assert kwargs.get("shell") is not True
        calls.append(cmd)
        if cmd[:3] == ["docker", "compose", "-f"] and "ps" in cmd:
            return SimpleNamespace(
                returncode=0,
                stdout=json.dumps([{"Service": "order-service", "Name": "laptop1-order-service-1"}]),
                stderr="",
            )
        return SimpleNamespace(returncode=0, stdout="OK", stderr="")

    audit = RemediationAuditStore(audit_dir=tmp_path / "audit")
    executor = LiveExecutor(audit_store=audit, runner=fake_runner)

    plan = [
        {"type": "restart_service", "target": "order-service"},
        {"type": "manual_step", "reason": "human review"},
    ]

    first = asyncio.run(
        executor.execute_plan(
            action_id="act_once_001",
            plan=plan,
            incident_id="order-service_51",
            correlation_id="corr_" + "b" * 32,
        )
    )
    assert first["status"] == "EXECUTED"
    assert first["steps"][0]["status"] == "SUCCEEDED"
    assert first["steps"][1]["status"] == "SKIPPED_MANUAL_STEP"
    first_call_count = len(calls)

    # Second execution with same action_id must be a no-op
    second = asyncio.run(
        executor.execute_plan(
            action_id="act_once_001",
            plan=plan,
            incident_id="order-service_51",
            correlation_id="corr_" + "b" * 32,
        )
    )
    assert second["status"] == "ALREADY_EXECUTED"
    assert len(calls) == first_call_count


def test_blocked_action_cannot_be_approved_and_audit_shares_correlation(tmp_path):
    store = LiveEventStore()
    ctrl = EngineController(event_store=store)
    ctrl.audit_store = RemediationAuditStore(audit_dir=tmp_path / "audit")
    corr_id = "corr_" + "c" * 32

    res = asyncio.run(
        ctrl.process_remediation_result(
            _base_result(veto=True, correlation_id=corr_id),
            run_id="run_test_1",
        )
    )
    action_id = res["decision"]["action_id"]
    assert res["decision"]["decision"] == DECISION_BLOCKED

    with pytest.raises(PermissionError):
        asyncio.run(ctrl.approve_action(action_id))

    entries = ctrl.audit_store.get_by_correlation(corr_id)
    assert len(entries) == 1
    assert entries[0]["correlation_id"] == corr_id
    assert entries[0]["action_id"] == action_id


def test_recovery_verified_and_failed_publish_events_and_rl_feedback(tmp_path):
    published = []

    class FakePub:
        async def publish_event(self, subject, env):
            published.append((subject, env))

    audit = RemediationAuditStore(audit_dir=tmp_path / "audit")
    checks = iter([
        {"target": "postgres-db", "healthy": False, "snapshot": {"up": 0}},
        {"target": "postgres-db", "healthy": False, "snapshot": {"up": 0}},
        {"target": "postgres-db", "healthy": True, "snapshot": {"up": 1}},
    ])

    before_check = next(checks)
    ok_res = asyncio.run(
        verify_recovery(
            action_id="act_rec_1",
            target="postgres-db",
            incident_id="postgres-db_11",
            correlation_id="corr_" + "d" * 32,
            before_check=before_check,
            timeout_seconds=2.0,
            poll_interval_seconds=0.05,
            health_checker=lambda _t: next(checks),
            publisher=FakePub(),
            audit_store=audit,
        )
    )
    assert ok_res["status"] == "VERIFIED"
    assert ok_res["mttr_seconds"] >= 0.0
    assert [s for s, _ in published] == [AUTOSRE_RECOVERY_VERIFIED, AUTOSRE_RL_FEEDBACK]
    assert published[1][1]["payload"]["reward"] > 0

    published.clear()
    rolled_back = []
    fail_res = asyncio.run(
        verify_recovery(
            action_id="act_rec_2",
            target="postgres-db",
            incident_id="postgres-db_11",
            correlation_id="corr_" + "e" * 32,
            before_check={"target": "postgres-db", "healthy": False, "snapshot": {"up": 0}},
            timeout_seconds=0.15,
            poll_interval_seconds=0.05,
            health_checker=lambda _t: {"target": "postgres-db", "healthy": False, "snapshot": {"up": 0}},
            rollback_fn=lambda: rolled_back.append("done") or {"rolled_back": True},
            publisher=FakePub(),
            audit_store=audit,
        )
    )
    assert fail_res["status"] == "FAILED"
    assert rolled_back == ["done"]
    assert [s for s, _ in published] == [AUTOSRE_RECOVERY_FAILED, AUTOSRE_RL_FEEDBACK]
    assert published[1][1]["payload"]["reward"] == -1.0


def test_recovery_refuses_verified_when_before_was_healthy(tmp_path):
    published = []

    class FakePub:
        async def publish_event(self, subject, env):
            published.append((subject, env))

    audit = RemediationAuditStore(audit_dir=tmp_path / "audit")
    na_res = asyncio.run(
        verify_recovery(
            action_id="act_rec_healthy",
            target="order-service",
            incident_id="order-service_51",
            correlation_id="corr_" + "f" * 32,
            before_check={"target": "order-service", "healthy": True, "snapshot": {"actuator_health": "UP"}},
            timeout_seconds=0.5,
            poll_interval_seconds=0.05,
            health_checker=lambda _t: {"target": "order-service", "healthy": True, "snapshot": {"actuator_health": "UP"}},
            publisher=FakePub(),
            audit_store=audit,
        )
    )
    assert na_res["status"] == "NOT_APPLICABLE"
    assert na_res["mttr_seconds"] is None
    assert published == []


def test_postgres_setting_postmaster_pending_restart_vs_verified_and_rollback(tmp_path):
    sql_log = []

    def fake_runner(cmd, **kwargs):
        if cmd[:3] == ["docker", "compose", "-f"] and "ps" in cmd:
            return SimpleNamespace(
                returncode=0,
                stdout=json.dumps([{"Service": "postgres-db", "Name": "postgres-db"}]),
                stderr="",
            )
        sql = cmd[-1]
        sql_log.append(sql)
        if sql.startswith("SHOW max_connections"):
            return SimpleNamespace(returncode=0, stdout="100\n", stderr="")
        if "SELECT context FROM pg_settings" in sql and "max_connections" in sql:
            return SimpleNamespace(returncode=0, stdout="postmaster\n", stderr="")
        if sql.startswith("SHOW statement_timeout"):
            # Return updated value only after ALTER SYSTEM SET ran
            changed = any("ALTER SYSTEM SET statement_timeout" in s for s in sql_log)
            return SimpleNamespace(returncode=0, stdout="5s\n" if changed else "0\n", stderr="")
        if "SELECT context FROM pg_settings" in sql and "statement_timeout" in sql:
            return SimpleNamespace(returncode=0, stdout="user\n", stderr="")
        return SimpleNamespace(returncode=0, stdout="OK\n", stderr="")

    executor = LiveExecutor(audit_store=RemediationAuditStore(audit_dir=tmp_path / "audit"), runner=fake_runner)

    # 1. max_connections (postmaster) without restart -> must report PENDING_RESTART, never SUCCEEDED
    res_pg = asyncio.run(
        executor.execute_plan(
            action_id="act_pg_postmaster",
            plan=[{"type": "postgres_setting", "target": "postgres-db", "setting_name": "max_connections", "value": "200"}],
        )
    )
    assert res_pg["status"] == "PENDING_RESTART"
    assert res_pg["steps"][0]["status"] == "PENDING_RESTART"
    assert res_pg["steps"][0]["original_value"] == "100"
    assert res_pg["steps"][0]["verified_value"] == "100"

    # 2. statement_timeout (user) -> SHOW verifies 5s == 5000ms -> SUCCEEDED
    res_st = asyncio.run(
        executor.execute_plan(
            action_id="act_pg_user",
            plan=[{"type": "postgres_setting", "target": "postgres-db", "setting_name": "statement_timeout", "value": "5000ms"}],
        )
    )
    assert res_st["status"] == "EXECUTED"
    assert res_st["steps"][0]["status"] == "SUCCEEDED"
    assert res_st["steps"][0]["verified_value"] == "5s"

    # 3. Rollback resets applied settings via ALTER SYSTEM RESET
    rb = executor.rollback_postgres_settings()
    assert len(rb) == 2
    assert any("ALTER SYSTEM RESET max_connections;" in s for s in sql_log)
    assert any("ALTER SYSTEM RESET statement_timeout;" in s for s in sql_log)


def test_policy_not_applicable_and_diagnosis_mismatch_require_approval():
    # 1. Shadow NOT_APPLICABLE -> NEEDS_APPROVAL (never AUTO, never BLOCKED)
    na_dec = evaluate_policy(_base_result(shadow_status="VERIFIED", verification_status="NOT_APPLICABLE"))
    assert na_dec.decision == DECISION_NEEDS_APPROVAL
    assert any("NOT_APPLICABLE" in r for r in na_dec.reasons)

    # 2. AI diagnosis mismatch (postgres fix for paused order-service) -> NEEDS_APPROVAL + mismatch reason + provenance
    mismatch_dec = evaluate_policy(
        _base_result(),
        chaos_context={"fault_name": "pause_container", "target": "order-service"},
    )
    assert mismatch_dec.decision == DECISION_NEEDS_APPROVAL
    assert any("AI-proposed:" in r and "fault rollback:" in r for r in mismatch_dec.reasons)
    assert any("AI diagnosis mismatch" in r for r in mismatch_dec.reasons)


def test_select_incidents_raises_when_injected_fault_not_detected():
    from scripts.laptop1_incident_publisher import select_incidents

    dataset = {
        "incidents": [
            {"incident_event": {"incident_id": "redis_1", "target_service": "redis"}}
        ]
    }
    with pytest.raises(ValueError, match="injected fault not detected"):
        select_incidents(dataset, None, False, target_service="order-service")

    matched = select_incidents(dataset, None, False, target_service="redis")
    assert matched[0]["incident_event"]["incident_id"] == "redis_1"


def test_veto_reason_formats_command_and_layer_and_needs_approval_never_auto_executes(tmp_path):
    dec = evaluate_policy({
        "incident_id": "case_02_safety_veto",
        "correlation_id": "corr_" + "7" * 32,
        "phase_3": {
            "status": "COMPLETED",
            "confidence_score": 0.64,
            "orchestrator_decision": "REJECT_SAFETY_VETO",
            "safety_status": "SAFETY_VIOLATION",
            "blocked_command": "workload.reset.namespace",
            "veto_layer": "Layer 2 Scoped Destructive Pattern",
            "selected_intent": {"intent_type": "NO_SUPPORTED_ACTION"},
        },
        "phase_4": {"status": "NOT_RUN"},
    })
    assert dec.decision == DECISION_BLOCKED
    assert any("VETO: workload.reset.namespace (Layer 2 Scoped Destructive Pattern)" in r for r in dec.reasons)

    # Production process_remediation_result must NEVER execute NEEDS_APPROVAL without explicit approve_action
    store = LiveEventStore()
    ctrl = EngineController(event_store=store)
    ctrl.audit_store = RemediationAuditStore(audit_dir=tmp_path / "audit")
    ctrl.live_executor = MagicMock()
    out = asyncio.run(
        ctrl.process_remediation_result(
            _base_result(tier="TIER_2", confidence=75.0),
            run_id="run_no_auto",
        )
    )
    assert out["decision"]["decision"] == DECISION_NEEDS_APPROVAL
    assert out["execution"] is None
    assert out["recovery"] is None
    ctrl.live_executor.execute_plan.assert_not_called()
