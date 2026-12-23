"""Tests for B3: deterministic impact formulas, no double counting, monotonic ranges, trapezoid integration."""
from __future__ import annotations

import pytest

from server.business.model import evaluate_burn_rate, evaluate_counterfactual_and_savings, integrate_samples_trapezoid
from server.business.profile import resolve_effective_profile


def test_checkout_path_no_double_counting_and_monotonic_ranges() -> None:
    prof = resolve_effective_profile({"company": {"preset": "smb_ecommerce"}})
    # Both order-service and payment-service at d=1.0 -> should use max, not sum
    sigs_both = {
        "services": {
            "order-service": {"effective_d": 1.0},
            "payment-service": {"effective_d": 1.0},
            "auth-service": {"effective_d": 0.0},
            "api-gateway": {"effective_d": 1.0},
        },
        "active_incident": {"run_id": "r1"},
    }
    res_both = evaluate_burn_rate(prof, sigs_both)
    # order-service: 25 * 1.0 * 0.60 * (1 - 0.25) * 55 = 618.75
    # payment-service: 18 * 1.0 * (1 - 0.25) * 55 = 742.50 -> max = 742.50
    assert abs(res_both["components"]["checkout_revenue"]["value"] - 742.50) < 0.1

    br = res_both["burn_rate"]
    assert br["low"] <= br["value"] <= br["high"]
    for comp in res_both["components"].values():
        assert comp["low"] <= comp["value"] <= comp["high"]
        assert comp["source"] in ("measured", "input", "preset", "derived")
        assert comp["formula"]


def test_trapezoid_integral_and_roi_hidden_without_cost() -> None:
    prof = resolve_effective_profile({"company": {"preset": "smb_ecommerce"}})
    sigs = {"services": {"order-service": {"effective_d": 1.0}}, "active_incident": {"run_id": "r1"}}
    burn = evaluate_burn_rate(prof, sigs)

    # 2 minutes at constant burn_rate, 1 minute waiting for approval
    samples = [
        {"ts_epoch": 0.0, "burn_rate": 600.0, "burn_low": 300.0, "burn_high": 900.0, "approval_waiting": False},
        {"ts_epoch": 60.0, "burn_rate": 600.0, "burn_low": 300.0, "burn_high": 900.0, "approval_waiting": True},
        {"ts_epoch": 120.0, "burn_rate": 600.0, "burn_low": 300.0, "burn_high": 900.0, "approval_waiting": False},
    ]
    integ = integrate_samples_trapezoid(samples)
    assert abs(integ["value"] - 1200.0) < 0.01
    assert abs(integ["approval_wait_cost"] - 1200.0) < 0.01

    cf = evaluate_counterfactual_and_savings(prof, burn, integ["value"], integ["low"], integ["high"], 2.0)
    assert cf["roi"] is None
    assert cf["counterfactual_manual_loss"]["low"] <= cf["counterfactual_manual_loss"]["value"] <= cf["counterfactual_manual_loss"]["high"]
