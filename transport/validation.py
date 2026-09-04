"""Validation layer for outbound Laptop1 transport events."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import jsonschema

from transport.canonical_json import compute_payload_hash

CANONICAL_BLOCKS = (
    "system_context",
    "incident_event",
    "infrastructure_topology",
    "service_health_status",
    "telemetry_evidence",
    "injected_chaos_context",
)

SCHEMA_PATH = Path(__file__).resolve().parent.parent / "shared" / "contracts" / "incident_ready_v1.schema.json"


def load_schema() -> dict[str, Any]:
    with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


_SCHEMA_CACHE: dict[str, Any] | None = None


def get_schema() -> dict[str, Any]:
    global _SCHEMA_CACHE
    if _SCHEMA_CACHE is None:
        _SCHEMA_CACHE = load_schema()
    return _SCHEMA_CACHE


def validate_incident_event(event: dict[str, Any]) -> list[str]:
    """Validate transport event against JSON Schema and semantic rules.

    Returns a list of error strings. An empty list indicates a valid event.
    Does NOT mutate the input event.
    """
    errors: list[str] = []

    # 1. JSON Schema validation
    schema = get_schema()
    validator = jsonschema.Draft202012Validator(schema)
    for error in sorted(validator.iter_errors(event), key=lambda e: e.path):
        path_str = ".".join(str(p) for p in error.path) if error.path else "root"
        errors.append(f"Schema error at '{path_str}': {error.message}")

    # If schema validation fails basic structure, return schema errors early
    if errors:
        return errors

    # 2. Required six canonical blocks check
    payload = event.get("payload", {})
    if not isinstance(payload, dict):
        errors.append("Payload must be an object")
        return errors

    for block in CANONICAL_BLOCKS:
        if block not in payload or payload[block] is None:
            errors.append(f"Payload missing required canonical block: '{block}'")
        elif not isinstance(payload[block], dict):
            errors.append(f"Payload canonical block '{block}' must be an object")

    # 3. incident_event.incident_id check
    incident_event = payload.get("incident_event", {})
    payload_incident_id = incident_event.get("incident_id") if isinstance(incident_event, dict) else None
    if not payload_incident_id or not isinstance(payload_incident_id, str):
        errors.append("payload.incident_event must contain a non-empty string 'incident_id'")

    # 4. Top-level incident_id equals payload incident ID
    top_level_incident_id = event.get("incident_id")
    if top_level_incident_id != payload_incident_id:
        errors.append(
            f"Semantic error: top-level incident_id '{top_level_incident_id}' "
            f"does not match payload.incident_event.incident_id '{payload_incident_id}'"
        )

    # 5. Recomputed payload SHA-256 check
    transport_info = event.get("transport", {})
    expected_hash = transport_info.get("payload_sha256") if isinstance(transport_info, dict) else None
    actual_hash = compute_payload_hash(payload)
    if expected_hash != actual_hash:
        errors.append(
            f"Semantic error: transport.payload_sha256 '{expected_hash}' "
            f"does not match recomputed hash '{actual_hash}'"
        )

    return errors
