"""Deterministic business impact model with 2,000-sample Monte Carlo P10-P90 bands and provenance."""
from __future__ import annotations

import random
from typing import Any, Dict, List, Optional


MC_SAMPLES = 2000
MC_SEED = 42


def _src(field_spec: Dict[str, Any]) -> str:
    return "input" if field_spec.get("source") == "input" else "preset"


def _percentile(sorted_vals: List[float], q: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = int(round(q * (len(sorted_vals) - 1)))
    idx = max(0, min(len(sorted_vals) - 1, idx))
    return float(sorted_vals[idx])


def _sample_field(rng: random.Random, field_spec: Dict[str, Any]) -> float:
    lo = float(field_spec["low"])
    hi = float(field_spec["high"])
    mode = float(field_spec["value"])
    if hi <= lo + 1e-12:
        return mode
    mode_c = max(lo, min(hi, mode))
    return float(rng.triangular(lo, hi, mode_c))


def _metric(
    value: float,
    p10: float,
    p90: float,
    unit: str,
    source: str,
    formula: str,
    inputs: List[Dict[str, Any]],
) -> Dict[str, Any]:
    lo = min(p10, value)
    hi = max(p90, value)
    return {
        "value": round(value, 2),
        "low": round(lo, 2),
        "high": round(hi, 2),
        "unit": unit,
        "source": source,
        "formula": formula,
        "range_method": "monte_carlo_p10_p90",
        "inputs": inputs,
    }


def _combined_source(*sources: str) -> str:
    s = set(sources)
    if s == {"measured"}:
        return "measured"
    if s == {"input"}:
        return "input"
    if s == {"preset"}:
        return "preset"
    return "derived"


def evaluate_burn_rate(
    profile: Dict[str, Any],
    signals: Dict[str, Any],
    currency_mult: float = 1.0,
) -> Dict[str, Any]:
    """Evaluate per-minute burn rate and components with 2,000-sample Monte Carlo P10-P90 bands."""
    fields = profile["fields"]
    company = profile["company"]
    peak = float(company.get("business_hours_peak_factor") or 1.0)
    svcs = signals.get("services") or {}

    d_order = float((svcs.get("order-service") or {}).get("effective_d") or 0.0)
    d_payment = float((svcs.get("payment-service") or {}).get("effective_d") or 0.0)
    d_auth = float((svcs.get("auth-service") or {}).get("effective_d") or 0.0)

    all_d = [float(s.get("effective_d") or 0.0) for s in svcs.values()] if svcs else []
    inc = signals.get("active_incident") or {}
    inc_state = str(inc.get("state") or "").upper()
    inc_is_live = bool(inc) and inc_state not in ("COMPLETED", "FAILED", "BLOCKED", "IDLE", "STOPPED")
    active = any(d > 0.0 for d in all_d) or inc_is_live
    degraded_share = (sum(all_d) / len(all_d)) if all_d else 0.0

    def _calc_from_vals(
        t_order: float,
        t_pay: float,
        t_auth: float,
        aov: float,
        conv: float,
        rec: float,
        l2p: float,
        eng_cost: float,
        eng_auto: float,
        eng_man: float,
        infra_mo: float,
    ) -> Dict[str, float]:
        lost_orders = t_order * d_order * conv * (1.0 - rec)
        lost_payments = t_pay * d_payment * (1.0 - rec)
        checkout_rev = max(lost_orders * aov, lost_payments * aov)

        remaining_checkout = max(0.0, 1.0 - max(d_order, d_payment))
        login_loss = t_auth * d_auth * l2p * aov * (1.0 - rec) * remaining_checkout

        people_auto = (eng_auto * eng_cost / 60.0) if active else 0.0
        people_man = (eng_man * eng_cost / 60.0) if active else 0.0
        infra_waste = (infra_mo / 43200.0) * degraded_share

        burn_no_people = checkout_rev + login_loss + infra_waste
        return {
            "lost_orders": lost_orders,
            "checkout_rev": checkout_rev,
            "login_loss": login_loss,
            "people_auto": people_auto,
            "people_man": people_man,
            "infra_waste": infra_waste,
            "burn_no_people": burn_no_people,
            "burn_auto": burn_no_people + people_auto,
            "burn_manual": burn_no_people + people_man,
        }

    exp = _calc_from_vals(
        float(fields["traffic.order-service"]["value"]) * peak,
        float(fields["traffic.payment-service"]["value"]) * peak,
        float(fields["traffic.auth-service"]["value"]) * peak,
        float(fields["revenue.average_order_value"]["value"]) * currency_mult,
        float(fields["revenue.checkout_conversion"]["value"]),
        float(fields["revenue.cart_recovery_rate"]["value"]),
        float(fields["revenue.login_to_purchase_rate"]["value"]),
        float(fields["people.engineer_hourly_cost"]["value"]) * currency_mult,
        float(fields["people.engineers_autosre_incident"]["value"]),
        float(fields["people.engineers_manual_incident"]["value"]),
        float(fields["infra.monthly_infrastructure_cost"]["value"]) * currency_mult,
    )

    rng = random.Random(MC_SEED)
    mc_checkout: List[float] = []
    mc_login: List[float] = []
    mc_people_auto: List[float] = []
    mc_infra: List[float] = []
    mc_burn_auto: List[float] = []
    mc_burn_manual: List[float] = []

    for _ in range(MC_SAMPLES):
        row = _calc_from_vals(
            _sample_field(rng, fields["traffic.order-service"]) * peak,
            _sample_field(rng, fields["traffic.payment-service"]) * peak,
            _sample_field(rng, fields["traffic.auth-service"]) * peak,
            _sample_field(rng, fields["revenue.average_order_value"]) * currency_mult,
            _sample_field(rng, fields["revenue.checkout_conversion"]),
            _sample_field(rng, fields["revenue.cart_recovery_rate"]),
            _sample_field(rng, fields["revenue.login_to_purchase_rate"]),
            _sample_field(rng, fields["people.engineer_hourly_cost"]) * currency_mult,
            _sample_field(rng, fields["people.engineers_autosre_incident"]),
            _sample_field(rng, fields["people.engineers_manual_incident"]),
            _sample_field(rng, fields["infra.monthly_infrastructure_cost"]) * currency_mult,
        )
        mc_checkout.append(row["checkout_rev"])
        mc_login.append(row["login_loss"])
        mc_people_auto.append(row["people_auto"])
        mc_infra.append(row["infra_waste"])
        mc_burn_auto.append(row["burn_auto"])
        mc_burn_manual.append(row["burn_manual"])

    mc_checkout.sort()
    mc_login.sort()
    mc_people_auto.sort()
    mc_infra.sort()
    mc_burn_auto.sort()
    mc_burn_manual_sorted = sorted(mc_burn_manual)

    unit = f"{company.get('currency', 'USD')}/min"

    checkout_src = _combined_source(
        "measured",
        _src(fields["traffic.order-service"]),
        _src(fields["revenue.average_order_value"]),
        _src(fields["revenue.checkout_conversion"]),
        _src(fields["revenue.cart_recovery_rate"]),
    )
    login_src = _combined_source(
        "measured",
        _src(fields["traffic.auth-service"]),
        _src(fields["revenue.login_to_purchase_rate"]),
        _src(fields["revenue.average_order_value"]),
    )
    people_src = _combined_source(
        _src(fields["people.engineers_autosre_incident"]),
        _src(fields["people.engineer_hourly_cost"]),
    )
    infra_src = _combined_source("measured", _src(fields["infra.monthly_infrastructure_cost"]))

    components = {
        "checkout_revenue": _metric(
            exp["checkout_rev"],
            _percentile(mc_checkout, 0.10),
            _percentile(mc_checkout, 0.90),
            unit,
            checkout_src,
            "max(traffic_order * d_order * conv, traffic_payment * d_payment) * (1 - cart_recovery) * AOV",
            [
                {"name": "d_order", "value": d_order, "source": "measured"},
                {"name": "d_payment", "value": d_payment, "source": "measured"},
                {"name": "traffic_order", "value": fields["traffic.order-service"]["value"] * peak, "source": _src(fields["traffic.order-service"])},
                {"name": "average_order_value", "value": round(fields["revenue.average_order_value"]["value"] * currency_mult, 2), "source": _src(fields["revenue.average_order_value"])},
                {"name": "checkout_conversion", "value": fields["revenue.checkout_conversion"]["value"], "source": _src(fields["revenue.checkout_conversion"])},
                {"name": "cart_recovery_rate", "value": fields["revenue.cart_recovery_rate"]["value"], "source": _src(fields["revenue.cart_recovery_rate"])},
            ],
        ),
        "login_revenue": _metric(
            exp["login_loss"],
            _percentile(mc_login, 0.10),
            _percentile(mc_login, 0.90),
            unit,
            login_src,
            "traffic_auth * d_auth * login_to_purchase * AOV * (1 - cart_recovery) * (1 - max(d_order, d_payment))",
            [
                {"name": "d_auth", "value": d_auth, "source": "measured"},
                {"name": "traffic_auth", "value": fields["traffic.auth-service"]["value"] * peak, "source": _src(fields["traffic.auth-service"])},
                {"name": "login_to_purchase_rate", "value": fields["revenue.login_to_purchase_rate"]["value"], "source": _src(fields["revenue.login_to_purchase_rate"])},
            ],
        ),
        "people_cost": _metric(
            exp["people_auto"],
            _percentile(mc_people_auto, 0.10),
            _percentile(mc_people_auto, 0.90),
            unit,
            people_src,
            "engineers_autosre * engineer_hourly_cost / 60",
            [
                {"name": "engineers_autosre", "value": fields["people.engineers_autosre_incident"]["value"], "source": _src(fields["people.engineers_autosre_incident"])},
                {"name": "engineer_hourly_cost", "value": round(fields["people.engineer_hourly_cost"]["value"] * currency_mult, 2), "source": _src(fields["people.engineer_hourly_cost"])},
            ],
        ),
        "infrastructure_waste": _metric(
            exp["infra_waste"],
            _percentile(mc_infra, 0.10),
            _percentile(mc_infra, 0.90),
            unit,
            infra_src,
            "(monthly_infra_cost / 43200) * share_of_degraded_capacity",
            [
                {"name": "degraded_capacity_share", "value": round(degraded_share, 4), "source": "measured"},
                {"name": "monthly_infrastructure_cost", "value": round(fields["infra.monthly_infrastructure_cost"]["value"] * currency_mult, 2), "source": _src(fields["infra.monthly_infrastructure_cost"])},
            ],
        ),
    }

    burn_rate = _metric(
        exp["burn_auto"],
        _percentile(mc_burn_auto, 0.10),
        _percentile(mc_burn_auto, 0.90),
        unit,
        "derived",
        "checkout_revenue + login_revenue + people_cost + infrastructure_waste",
        [
            {"name": "lost_orders_per_min", "value": round(exp["lost_orders"], 2), "source": "derived"},
            {"name": "degraded_capacity_share", "value": round(degraded_share, 4), "source": "measured"},
        ],
    )

    return {
        "active": active,
        "burn_rate": burn_rate,
        "components": components,
        "manual_burn_rate": {
            "value": round(exp["burn_manual"], 2),
            "low": round(_percentile(mc_burn_manual_sorted, 0.10), 2),
            "high": round(_percentile(mc_burn_manual_sorted, 0.90), 2),
            "_mc_samples": mc_burn_manual,
        },
        "lost_orders_per_min": round(exp["lost_orders"], 2),
    }


def evaluate_counterfactual_and_savings(
    profile: Dict[str, Any],
    burn_eval: Dict[str, Any],
    actual_loss: float,
    actual_loss_low: float,
    actual_loss_high: float,
    actual_duration_minutes: float,
    cumulative_downtime_minutes_month: float = 0.0,
    currency_mult: float = 1.0,
) -> Dict[str, Any]:
    """Compute counterfactual manual loss, Monte Carlo P10-P90 savings, time saved, SLA exposure, and optional ROI."""
    fields = profile["fields"]
    company = profile["company"]
    currency = company.get("currency", "USD")

    mttr_spec = fields["counterfactual.manual_mttr_minutes"]
    man_mttr = float(mttr_spec["value"])

    mb = burn_eval["manual_burn_rate"]
    cf_val = mb["value"] * man_mttr

    rng = random.Random(MC_SEED + 1)
    mb_samples: List[float] = mb.get("_mc_samples") or [mb["value"]] * MC_SAMPLES
    mttr_samples: List[float] = [_sample_field(rng, mttr_spec) for _ in range(len(mb_samples))]
    cf_samples = sorted(b * m for b, m in zip(mb_samples, mttr_samples))
    cf_lo = _percentile(cf_samples, 0.10)
    cf_hi = _percentile(cf_samples, 0.90)

    sav_val = max(0.0, cf_val - actual_loss)
    sav_samples = sorted(max(0.0, c - actual_loss) for c in cf_samples)
    sav_lo = _percentile(sav_samples, 0.10)
    sav_hi = _percentile(sav_samples, 0.90)

    mttr_sorted = sorted(mttr_samples)
    time_saved = max(0.0, man_mttr - actual_duration_minutes)

    contract_val = float(fields["sla.monthly_contract_value"]["value"]) * currency_mult
    avail_target = float(fields["sla.availability_target"]["value"])
    credit_pct = float(fields["sla.credit_percent_per_breach"]["value"])
    allowed_downtime_min = max(0.0, (1.0 - avail_target) * 43200.0)
    sla_breached = contract_val > 0.0 and (cumulative_downtime_minutes_month + actual_duration_minutes) > allowed_downtime_min
    sla_credit = (contract_val * credit_pct) if sla_breached else 0.0

    monthly_autosre_cost = company.get("monthly_autosre_cost")
    roi: Optional[Dict[str, Any]] = None
    if monthly_autosre_cost is not None and float(monthly_autosre_cost) > 0.0:
        cost_disp = float(monthly_autosre_cost) * currency_mult
        roi_pct = ((sav_val - cost_disp) / cost_disp) * 100.0
        roi = _metric(
            roi_pct,
            ((sav_lo - cost_disp) / cost_disp) * 100.0,
            ((sav_hi - cost_disp) / cost_disp) * 100.0,
            "%",
            "derived",
            "(savings - monthly_autosre_cost) / monthly_autosre_cost * 100",
            [{"name": "monthly_autosre_cost", "value": round(cost_disp, 2), "source": "input"}],
        )

    return {
        "actual_loss": _metric(
            actual_loss,
            actual_loss_low,
            actual_loss_high,
            currency,
            "derived",
            "trapezoid_integral(burn_rate_samples_5s)",
            [{"name": "duration_minutes", "value": round(actual_duration_minutes, 3), "source": "measured"}],
        ),
        "counterfactual_manual_loss": _metric(
            cf_val,
            cf_lo,
            cf_hi,
            currency,
            _combined_source("derived", _src(mttr_spec)),
            "manual_burn_rate * manual_mttr_minutes",
            [{"name": "manual_mttr_minutes", "value": man_mttr, "source": _src(mttr_spec)}],
        ),
        "savings": _metric(
            sav_val,
            sav_lo,
            sav_hi,
            currency,
            "derived",
            "counterfactual_manual_loss - actual_loss",
            [
                {"name": "counterfactual_manual_loss", "value": round(cf_val, 2), "source": _src(mttr_spec)},
                {"name": "actual_loss", "value": round(actual_loss, 2), "source": "derived"},
            ],
        ),
        "time_saved_minutes": _metric(
            time_saved,
            max(0.0, _percentile(mttr_sorted, 0.10) - actual_duration_minutes),
            max(0.0, _percentile(mttr_sorted, 0.90) - actual_duration_minutes),
            "min",
            _combined_source("measured", _src(mttr_spec)),
            "manual_mttr_minutes - actual_duration_minutes",
            [{"name": "actual_duration_minutes", "value": round(actual_duration_minutes, 3), "source": "measured"}],
        ),
        "sla_exposure": {
            "applicable": contract_val > 0.0,
            "breached": sla_breached,
            "credit_at_risk": round(sla_credit, 2),
            "allowed_downtime_minutes": round(allowed_downtime_min, 2),
            "unit": currency,
        },
        "roi": roi,
    }


def integrate_samples_trapezoid(
    samples: List[Dict[str, Any]],
    incident_start_epoch: Optional[float] = None,
    target_duration_minutes: Optional[float] = None,
) -> Dict[str, float]:
    """Integrate 5s burn-rate samples via trapezoid rule, including pre-sample detection gap."""
    if not samples:
        return {"value": 0.0, "low": 0.0, "high": 0.0, "approval_wait_cost": 0.0, "duration_minutes": 0.0}

    total_v = 0.0
    total_lo = 0.0
    total_hi = 0.0
    wait_v = 0.0

    # Integrate gap between incident detection and first 5s sample using first sample's burn
    if incident_start_epoch is not None and float(samples[0]["ts_epoch"]) > float(incident_start_epoch):
        pre_min = max(0.0, (float(samples[0]["ts_epoch"]) - float(incident_start_epoch)) / 60.0)
        s0 = samples[0]
        seg_v = float(s0.get("burn_rate") or 0.0) * pre_min
        total_v += seg_v
        total_lo += float(s0.get("burn_low") or 0.0) * pre_min
        total_hi += float(s0.get("burn_high") or 0.0) * pre_min
        if s0.get("approval_waiting"):
            wait_v += seg_v

    if len(samples) == 1 and incident_start_epoch is None:
        dt_min = 5.0 / 60.0
        s0 = samples[0]
        v = float(s0.get("burn_rate") or 0.0) * dt_min
        lo = float(s0.get("burn_low") or v) * dt_min
        hi = float(s0.get("burn_high") or v) * dt_min
        wait = v if s0.get("approval_waiting") else 0.0
        return {"value": round(v, 4), "low": round(lo, 4), "high": round(hi, 4), "approval_wait_cost": round(wait, 4), "duration_minutes": round(dt_min, 4)}

    for i in range(1, len(samples)):
        a, b = samples[i - 1], samples[i]
        dt_min = max(0.0, (float(b["ts_epoch"]) - float(a["ts_epoch"])) / 60.0)
        v_mid = 0.5 * (float(a.get("burn_rate") or 0.0) + float(b.get("burn_rate") or 0.0))
        lo_mid = 0.5 * (float(a.get("burn_low") or 0.0) + float(b.get("burn_low") or 0.0))
        hi_mid = 0.5 * (float(a.get("burn_high") or 0.0) + float(b.get("burn_high") or 0.0))
        seg_v = v_mid * dt_min
        total_v += seg_v
        total_lo += lo_mid * dt_min
        total_hi += hi_mid * dt_min
        if a.get("approval_waiting") or b.get("approval_waiting"):
            wait_v += seg_v

    start_ref = float(incident_start_epoch) if incident_start_epoch is not None else float(samples[0]["ts_epoch"])
    dur_min = max(0.0, (float(samples[-1]["ts_epoch"]) - start_ref) / 60.0)

    # If verified MTTR duration is slightly larger than sample span, integrate tail gap using last non-zero burn
    if target_duration_minutes is not None and target_duration_minutes > dur_min:
        tail_min = target_duration_minutes - dur_min
        last_nz = next((s for s in reversed(samples) if float(s.get("burn_rate") or 0.0) > 0.0), samples[-1])
        seg_v = float(last_nz.get("burn_rate") or 0.0) * tail_min
        total_v += seg_v
        total_lo += float(last_nz.get("burn_low") or 0.0) * tail_min
        total_hi += float(last_nz.get("burn_high") or 0.0) * tail_min
        dur_min = float(target_duration_minutes)

    return {
        "value": round(total_v, 4),
        "low": round(total_lo, 4),
        "high": round(total_hi, 4),
        "approval_wait_cost": round(wait_v, 4),
        "duration_minutes": round(dur_min, 4),
    }
