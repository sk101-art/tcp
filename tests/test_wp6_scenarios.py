"""WP6 unit and HTTP API tests for demo scenarios, audit/policy/RL endpoints, and panic recovery."""
from __future__ import annotations

import asyncio
import json
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from server import app as server_app
from server.scenario_runner import build_test_case_envelope, get_scenario, load_scenarios


def test_scenarios_yaml_contains_s1_s2_s3():
    scenarios = load_scenarios()
    by_id = {s["id"]: s for s in scenarios}
    # Fault Lab grew from s1-s3 to s1-s3 + f1-f10; the original three must still be present and unchanged.
    assert {"s1", "s2", "s3"} <= set(by_id.keys())
    assert {f"f{i}" for i in range(1, 11)} <= set(by_id.keys())
    assert by_id["s1"]["fault"] == "pause_container"
    assert by_id["s1"]["target"] == "order-service"
    assert by_id["s2"]["fault"] == "pause_container"
    assert by_id["s2"]["target"] == "payment-service"
    assert by_id["s3"]["mode"] == "test_case"
    assert by_id["s3"]["expected_decision"] == "BLOCKED"
    assert Path(by_id["s3"]["input_file"]).is_file()


def test_build_test_case_envelope_for_s3():
    s3 = get_scenario("s3")
    case_data = json.loads(Path(s3["input_file"]).read_text(encoding="utf-8"))
    env = build_test_case_envelope(s3, case_data, correlation_id="corr-s3", run_id="run-s3")
    assert env.event_type == "autosre.incident.ready.v1"
    assert env.incident_id == "case_02_safety_veto"
    assert env.correlation_id == "corr-s3"
    assert "curated_evidence" not in env.payload
    assert env.payload["phase1_summary"]["curated_test_case"] is True


def test_http_endpoints_scenarios_audit_policy_rl_and_recover_all():
    async def _run():
        test_app = web.Application()
        test_app.add_routes(server_app.routes)

        async with TestClient(TestServer(test_app)) as client:
            res_s = await client.get("/api/scenarios")
            assert res_s.status == 200
            body_s = await res_s.json()
            assert [s["id"] for s in body_s["scenarios"]][:3] == ["s1", "s2", "s3"]

            res_p = await client.get("/api/policy")
            assert res_p.status == 200
            body_p = await res_p.json()
            assert body_p["config"]["auto_execute"]["min_confidence"] == 85.0

            res_a = await client.get("/api/audit")
            assert res_a.status == 200
            body_a = await res_a.json()
            assert isinstance(body_a["entries"], list)

            res_r = await client.get("/api/rl/summary")
            assert res_r.status == 200
            body_r = await res_r.json()
            assert body_r["rl_advisory_can_override_policy"] is False

            with patch.object(
                server_app.controller,
                "recover_all_chaos",
                new=AsyncMock(return_value={"status": "RECOVERED"}),
            ):
                res_rec = await client.post("/api/chaos/recover-all")
                assert res_rec.status == 200
                assert (await res_rec.json())["status"] == "RECOVERED"

    asyncio.run(_run())


def test_scenario_pipeline_fails_on_injected_fault_not_detected(tmp_path: Path):
    async def _run():
        ctrl = server_app.EngineController()
        ctrl._nats_client = MagicMock()
        ctrl._nats_client.nc = MagicMock(is_connected=True)
        ctrl.event_store = MagicMock()
        ctrl.event_store.is_heartbeat_fresh.return_value = True

        s1 = get_scenario("s1")
        chaos_ok = MagicMock(returncode=0, stdout="", stderr="")
        pub_fail = MagicMock(returncode=1, stdout="", stderr="ValueError: injected fault not detected")

        with patch("server.engine_controller.subprocess.run", side_effect=[chaos_ok, pub_fail]), patch(
            "server.engine_controller.run_fresh_phase1_detection"
        ), patch.object(ctrl, "_rollback_chaos") as mock_rb:
            await ctrl._execute_scenario_pipeline("run-test-s1", s1, tmp_path)

        assert ctrl.state == "FAILED"
        assert mock_rb.call_count >= 1

    asyncio.run(_run())


def test_unmappable_manual_step_with_not_run_shadow_is_needs_approval_not_blocked():
    from server.remediation.policy import DECISION_NEEDS_APPROVAL, evaluate_policy

    dec = evaluate_policy(
        {
            "incident_id": "inc-unmapped",
            "phase_3": {"confidence_score": 0.6, "safety_status": "PASS", "selected_intent": {"intent_type": "NO_SUPPORTED_ACTION"}},
            "phase_4": {"status": "NOT_RUN", "attestation_status": "NOT_RUN", "verification_status": "NOT_RUN"},
        }
    )
    assert dec.decision == DECISION_NEEDS_APPROVAL
    assert dec.allowlisted is False
    assert any(step["type"] == "manual_step" for step in dec.plan)
