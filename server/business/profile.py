"""Business profile loading, validation, preset fallback, and provenance."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import yaml

from server.business.presets import PRESETS, get_preset

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_PROFILE_PATH = PROJECT_ROOT / "config" / "business_profile.yaml"
EXAMPLE_PROFILE_PATH = PROJECT_ROOT / "config" / "business_profile.example.yaml"

FRACTION_FIELDS = {
    "revenue.checkout_conversion",
    "revenue.cart_recovery_rate",
    "revenue.login_to_purchase_rate",
    "sla.availability_target",
    "sla.credit_percent_per_breach",
}

POSITIVE_FIELDS = {
    "traffic.api-gateway",
    "traffic.order-service",
    "traffic.payment-service",
    "traffic.auth-service",
    "revenue.average_order_value",
    "people.engineer_hourly_cost",
    "people.engineers_manual_incident",
    "people.engineers_autosre_incident",
    "infra.monthly_infrastructure_cost",
    "sla.monthly_contract_value",
    "counterfactual.manual_mttr_minutes",
    "latency.abandonment_k_per_sec",
}


def _default_raw_profile() -> Dict[str, Any]:
    return {
        "company": {
            "preset": "smb_ecommerce",
            "currency": "USD",
            "inr_per_usd": 83.0,
            "business_hours_peak_factor": 1.0,
            "monthly_autosre_cost": None,
        },
        "traffic": {
            "api-gateway": None,
            "order-service": None,
            "payment-service": None,
            "auth-service": None,
        },
        "revenue": {
            "average_order_value": None,
            "checkout_conversion": None,
            "cart_recovery_rate": None,
            "login_to_purchase_rate": None,
        },
        "people": {
            "engineer_hourly_cost": None,
            "engineers_manual_incident": None,
            "engineers_autosre_incident": None,
        },
        "infra": {
            "monthly_infrastructure_cost": None,
        },
        "sla": {
            "monthly_contract_value": None,
            "availability_target": None,
            "credit_percent_per_breach": None,
        },
        "counterfactual": {
            "manual_mttr_minutes": None,
        },
        "latency": {
            "abandonment_k_per_sec": None,
        },
    }


def _get_nested(data: Dict[str, Any], dotted_key: str) -> Any:
    section, key = dotted_key.split(".", 1)
    sec = data.get(section)
    if not isinstance(sec, dict):
        return None
    return sec.get(key)


def _set_nested(data: Dict[str, Any], dotted_key: str, val: Any) -> None:
    section, key = dotted_key.split(".", 1)
    sec = data.setdefault(section, {})
    if isinstance(sec, dict):
        sec[key] = val


def validate_profile(raw: Dict[str, Any]) -> Tuple[List[str], List[str]]:
    """Return (errors, warnings) for a raw profile dictionary."""
    errors: List[str] = []
    warnings: List[str] = []

    if not isinstance(raw, dict):
        return ["Profile payload must be an object"], []

    company = raw.get("company") or {}
    if not isinstance(company, dict):
        errors.append("company must be an object")
    else:
        preset = str(company.get("preset") or "smb_ecommerce").strip().lower()
        if preset not in PRESETS:
            errors.append(f"company.preset '{preset}' is invalid; choose from {sorted(PRESETS.keys())}")
        currency = str(company.get("currency") or "USD").strip().upper()
        if currency not in ("USD", "INR"):
            errors.append(f"company.currency '{currency}' must be USD or INR")
        for opt_pos in ("inr_per_usd", "business_hours_peak_factor", "monthly_autosre_cost"):
            v = company.get(opt_pos)
            if v is not None:
                try:
                    fv = float(v)
                except (TypeError, ValueError):
                    errors.append(f"company.{opt_pos} must be numeric")
                    continue
                if fv <= 0:
                    errors.append(f"company.{opt_pos} must be > 0")
                elif opt_pos == "business_hours_peak_factor" and fv > 10:
                    warnings.append("company.business_hours_peak_factor > 10 is unusually high")

    for field in sorted(FRACTION_FIELDS):
        val = _get_nested(raw, field)
        if val is None or val == "":
            continue
        try:
            fv = float(val)
        except (TypeError, ValueError):
            errors.append(f"{field} must be numeric")
            continue
        if fv < 0.0 or fv > 1.0:
            errors.append(f"{field} must be between 0 and 1 (got {fv})")

    for field in sorted(POSITIVE_FIELDS):
        val = _get_nested(raw, field)
        if val is None or val == "":
            continue
        try:
            fv = float(val)
        except (TypeError, ValueError):
            errors.append(f"{field} must be numeric")
            continue
        if fv < 0.0:
            errors.append(f"{field} must be >= 0 (got {fv})")
        elif field == "revenue.average_order_value" and fv > 100000:
            warnings.append(f"{field}={fv} is unusually large")
        elif field == "counterfactual.manual_mttr_minutes" and fv > 1440:
            warnings.append(f"{field}={fv} exceeds 24 hours")

    return errors, warnings


def resolve_effective_profile(raw: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Merge raw user inputs with selected preset and attach per-field provenance."""
    merged = _default_raw_profile()
    if isinstance(raw, dict):
        for sec_name, sec_val in raw.items():
            if isinstance(sec_val, dict) and isinstance(merged.get(sec_name), dict):
                for k, v in sec_val.items():
                    merged[sec_name][k] = v

    company = merged["company"]
    preset_id = str(company.get("preset") or "smb_ecommerce").strip().lower()
    preset = get_preset(preset_id)
    currency = str(company.get("currency") or "USD").strip().upper()
    if currency not in ("USD", "INR"):
        currency = "USD"
    inr_per_usd = float(company.get("inr_per_usd") or 83.0)
    peak_factor = float(company.get("business_hours_peak_factor") or 1.0)
    monthly_autosre_cost = company.get("monthly_autosre_cost")
    monthly_autosre_cost = float(monthly_autosre_cost) if monthly_autosre_cost not in (None, "") else None

    fields_resolved: Dict[str, Dict[str, Any]] = {}
    assumed_fields: List[str] = []
    input_fields: List[str] = []

    for dotted_key, p_spec in preset["fields"].items():
        user_val = _get_nested(merged, dotted_key)
        is_user = user_val is not None and user_val != ""
        if is_user:
            fv = float(user_val)
            # For user-supplied fields, low/high collapse to value (exact input)
            fields_resolved[dotted_key] = {
                "value": fv,
                "low": fv,
                "high": fv,
                "source": "input",
                "preset_value": p_spec["expected"],
                "preset_low": p_spec["low"],
                "preset_high": p_spec["high"],
                "preset_id": preset["id"],
                "preset_label": preset["label"],
            }
            input_fields.append(dotted_key)
        else:
            fields_resolved[dotted_key] = {
                "value": p_spec["expected"],
                "low": p_spec["low"],
                "high": p_spec["high"],
                "source": "preset",
                "preset_value": p_spec["expected"],
                "preset_low": p_spec["low"],
                "preset_high": p_spec["high"],
                "preset_id": preset["id"],
                "preset_label": preset["label"],
            }
            assumed_fields.append(dotted_key)

    canonical_str = json.dumps(
        {
            "preset": preset["id"],
            "currency": currency,
            "peak_factor": peak_factor,
            "monthly_autosre_cost": monthly_autosre_cost,
            "values": {k: fields_resolved[k]["value"] for k in sorted(fields_resolved)},
        },
        sort_keys=True,
    )
    profile_hash = hashlib.sha256(canonical_str.encode("utf-8")).hexdigest()[:12]

    return {
        "company": {
            "preset": preset["id"],
            "preset_label": preset["label"],
            "currency": currency,
            "inr_per_usd": inr_per_usd,
            "business_hours_peak_factor": peak_factor,
            "monthly_autosre_cost": monthly_autosre_cost,
        },
        "raw": merged,
        "fields": fields_resolved,
        "assumed_fields": assumed_fields,
        "input_fields": input_fields,
        "assumed_count": len(assumed_fields),
        "input_count": len(input_fields),
        "calibration_band": preset["calibration_band"],
        "profile_hash": profile_hash,
    }


def load_profile(path: Path = DEFAULT_PROFILE_PATH) -> Dict[str, Any]:
    """Load profile from YAML (or example fallback) and resolve with preset."""
    target = path if path.exists() else (EXAMPLE_PROFILE_PATH if EXAMPLE_PROFILE_PATH.exists() else None)
    raw: Optional[Dict[str, Any]] = None
    if target is not None:
        loaded = yaml.safe_load(target.read_text(encoding="utf-8"))
        if isinstance(loaded, dict):
            raw = loaded
    return resolve_effective_profile(raw)


def save_profile(raw: Dict[str, Any], path: Path = DEFAULT_PROFILE_PATH) -> Tuple[Optional[Dict[str, Any]], List[str], List[str]]:
    """Validate and persist profile YAML; returns (resolved_profile, errors, warnings)."""
    errors, warnings = validate_profile(raw)
    if errors:
        return None, errors, warnings
    resolved = resolve_effective_profile(raw)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(yaml.safe_dump(resolved["raw"], sort_keys=False), encoding="utf-8")
    return resolved, [], warnings
