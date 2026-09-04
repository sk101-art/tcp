"""Strict validation and traceability checking for Laptop2 phase34 result events."""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from transport.state_store import TransportStateStore

SCHEMA_PATH = Path(__file__).resolve().parent.parent / "shared" / "contracts" / "phase34_completed_v1.schema.json"


def _load_schema() -> dict[str, Any]:
    with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def validate_phase34_result_schema(event: dict[str, Any]) -> list[str]:
    """Validate incoming result event strictly against phase34_completed_v1 schema."""
    errors: list[str] = []

    schema = _load_schema()
    try:
        import jsonschema
        validator = jsonschema.Draft7Validator(schema)
        for err in validator.iter_errors(event):
            path_str = ".".join(str(p) for p in err.path) if err.path else "root"
            errors.append(f"Schema error at {path_str}: {err.message}")
    except ImportError:
        # Fallback manual validation if jsonschema is missing
        if not isinstance(event, dict):
            return ["Event must be a JSON object"]
        if event.get("schema_version") != "v1":
            errors.append("Field schema_version must be 'v1'")
        if event.get("event_type") != "autosre.phase34.completed":
            errors.append("Field event_type must be 'autosre.phase34.completed'")

        req_keys = [
            "schema_version", "event_id", "event_type", "incident_id",
            "parent_event_id", "correlation_id", "created_at", "source",
            "final_outcome", "phase_3", "rl_advisory", "phase_4", "integrity"
        ]
        for k in req_keys:
            if k not in event:
                errors.append(f"Missing required field: {k}")

    if errors:
        return errors

    # Additional strict regex checks
    if not re.match(r"^evt_[a-f0-9]{32}$", str(event.get("event_id"))):
        errors.append(f"Invalid event_id format: {event.get('event_id')}")
    if not re.match(r"^evt_[a-f0-9]{32}$", str(event.get("parent_event_id"))):
        errors.append(f"Invalid parent_event_id format: {event.get('parent_event_id')}")
    if not re.match(r"^corr_[a-f0-9]{32}$", str(event.get("correlation_id"))):
        errors.append(f"Invalid correlation_id format: {event.get('correlation_id')}")

    integrity = event.get("integrity", {})
    if not isinstance(integrity, dict):
        errors.append("Field integrity must be an object")
    else:
        for hash_key in ("report_hash", "events_log_hash"):
            val = integrity.get(hash_key)
            if not isinstance(val, str) or not re.match(r"^[a-f0-9]{64}$", val):
                errors.append(f"Invalid {hash_key} format: must be 64 lowercase hex characters")
        if "input_payload_sha256" in integrity and integrity["input_payload_sha256"] is not None:
            val = integrity["input_payload_sha256"]
            if not isinstance(val, str) or not re.match(r"^[a-f0-9]{64}$", val):
                errors.append("Invalid input_payload_sha256 format: must be 64 lowercase hex characters")

    return errors


def validate_traceability(event: dict[str, Any], publisher_store: TransportStateStore) -> list[str]:
    """Validate traceability of incoming result event against Laptop1 publication state DB."""
    errors: list[str] = []

    parent_event_id = event.get("parent_event_id")
    if not parent_event_id:
        return ["REJECT_TRACEABILITY: parent_event_id missing"]

    rec = publisher_store.get_published_record_by_event_id(parent_event_id)
    if rec is None:
        return [f"REJECT_TRACEABILITY: parent_event_id '{parent_event_id}' not found in Laptop1 publication state"]

    corr_id = event.get("correlation_id")
    if corr_id != rec["correlation_id"]:
        errors.append(f"REJECT_TRACEABILITY: correlation_id '{corr_id}' does not match published '{rec['correlation_id']}'")

    inc_id = event.get("incident_id")
    if inc_id != rec["incident_id"]:
        errors.append(f"REJECT_TRACEABILITY: incident_id '{inc_id}' does not match published '{rec['incident_id']}'")

    integrity = event.setdefault("integrity", {})
    input_payload_sha256 = integrity.get("input_payload_sha256")
    if input_payload_sha256:
        if input_payload_sha256 != rec["payload_hash"]:
            errors.append(f"REJECT_TRACEABILITY: input_payload_sha256 '{input_payload_sha256}' does not match published payload_hash '{rec['payload_hash']}'")
    else:
        # Populate input_payload_sha256 from publisher state DB
        integrity["input_payload_sha256"] = rec["payload_hash"]

    return errors
