"""Tests for B2: rolling baselines, degradation computation, and route-share topology propagation."""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from server.business.dependency import propagate_degradation
from server.business.model import evaluate_burn_rate
from server.business.profile import resolve_effective_profile
from server.business.signals import SignalCollector, compute_service_degradation


def test_pausing_order_service_weights_gateway_by_route_share() -> None:
    d, reason = compute_service_degradation("paused")
    assert d == 1.0
    assert "paused" in reason

    prop = propagate_degradation({"order-service": 1.0}, health_by_service={"order-service": "paused"})
    assert prop["effective_d"]["order-service"] == 1.0
    # api-gateway routes across auth (60), order (25), payment (18) -> 25/103 ~= 0.2427
    assert 0.20 <= prop["effective_d"]["api-gateway"] <= 0.30
    assert any("Checkout blocked" in f["reason"] for f in prop["affected_flows"])


def test_payment_service_propagates_to_order_and_gateway_without_double_counting() -> None:
    prop = propagate_degradation({"payment-service": 0.5}, health_by_service={"payment-service": "degraded"})
    assert prop["effective_d"]["order-service"] == 0.5
    assert 0.15 <= prop["effective_d"]["api-gateway"] <= 0.30

    prof = resolve_effective_profile({"company": {"preset": "smb_ecommerce"}})
    sigs = {
        "services": {
            "order-service": {"effective_d": 0.5},
            "payment-service": {"effective_d": 0.5},
            "api-gateway": {"effective_d": prop["effective_d"]["api-gateway"]},
        },
        "active_incident": {"run_id": "r-gw"},
    }
    res = evaluate_burn_rate(prof, sigs)
    # Checkout revenue uses max(order, payment) only, never adding api-gateway
    assert res["components"]["checkout_revenue"]["value"] == 371.25


def test_signal_collector_freshness_and_recovery(tmp_path: Path) -> None:
    sc = SignalCollector(baselines_path=tmp_path / "baselines.json")
    now_iso = datetime.now(timezone.utc).isoformat()
    snap_down = {
        "as_of": now_iso,
        "sources": {"docker_stats": {"stale": False}},
        "containers": [
            {"name": "order-service", "health": "paused", "p95_ms": 0.0, "error_rate": 0.0, "req_per_min": 0.0},
            {"name": "api-gateway", "health": "healthy", "p95_ms": 20.0, "error_rate": 0.0, "req_per_min": 12.0},
        ],
    }
    res_down = sc.collect(snap_down)
    assert res_down["stale"] is False
    assert res_down["services"]["order-service"]["effective_d"] == 1.0
    assert 0.20 <= res_down["services"]["api-gateway"]["effective_d"] <= 0.30

    snap_up = {
        "as_of": now_iso,
        "sources": {"docker_stats": {"stale": False}},
        "containers": [
            {"name": "order-service", "health": "healthy", "p95_ms": 25.0, "error_rate": 0.0, "req_per_min": 10.0},
            {"name": "api-gateway", "health": "healthy", "p95_ms": 20.0, "error_rate": 0.0, "req_per_min": 12.0},
        ],
    }
    res_up = sc.collect(snap_up)
    assert res_up["services"]["order-service"]["effective_d"] == 0.0
    assert res_up["services"]["api-gateway"]["effective_d"] == 0.0
