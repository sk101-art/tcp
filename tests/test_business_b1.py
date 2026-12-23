"""Tests for B1: business presets, calibration bands, validation, and profile persistence."""
from __future__ import annotations

from pathlib import Path

from server.business.presets import PRESETS
from server.business.profile import load_profile, resolve_effective_profile, save_profile, validate_profile


def _full_outage_cost_per_min(preset_id: str) -> float:
    eff = resolve_effective_profile({"company": {"preset": preset_id}})
    f = eff["fields"]
    traffic_order = f["traffic.order-service"]["value"]
    conv = f["revenue.checkout_conversion"]["value"]
    recovery = f["revenue.cart_recovery_rate"]["value"]
    aov = f["revenue.average_order_value"]["value"]
    lost_rev = traffic_order * 1.0 * conv * (1.0 - recovery) * aov
    people = f["people.engineers_manual_incident"]["value"] * f["people.engineer_hourly_cost"]["value"] / 60.0
    infra = f["infra.monthly_infrastructure_cost"]["value"] / 43200.0
    return lost_rev + people + infra


def test_presets_within_calibration_bands() -> None:
    for pid, spec in PRESETS.items():
        cost = _full_outage_cost_per_min(pid)
        band = spec["calibration_band"]
        assert band["low"] <= cost <= band["high"], f"{pid} cost={cost:.2f} outside {band}"


def test_profile_save_and_provenance(tmp_path: Path) -> None:
    p = tmp_path / "business_profile.yaml"
    raw = {
        "company": {"preset": "smb_ecommerce", "currency": "INR", "inr_per_usd": 84.0},
        "revenue": {"average_order_value": 100.0, "checkout_conversion": 0.70},
    }
    saved, errs, warns = save_profile(raw, path=p)
    assert errs == []
    assert saved is not None
    assert p.exists()

    reloaded = load_profile(path=p)
    assert reloaded["company"]["currency"] == "INR"
    assert reloaded["fields"]["revenue.average_order_value"]["source"] == "input"
    assert reloaded["fields"]["revenue.average_order_value"]["value"] == 100.0
    assert reloaded["fields"]["revenue.cart_recovery_rate"]["source"] == "preset"
    assert reloaded["input_count"] == 2
    assert reloaded["assumed_count"] == len(reloaded["fields"]) - 2


def test_profile_validation_rejects_invalid() -> None:
    errs, _ = validate_profile({
        "company": {"preset": "unknown", "currency": "EUR"},
        "revenue": {"checkout_conversion": 1.5, "average_order_value": -10},
    })
    assert len(errs) >= 4
