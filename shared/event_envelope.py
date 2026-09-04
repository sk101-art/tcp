"""Unified EventEnvelope Contract for Auto-SRE Cross-Laptop Transport."""
from __future__ import annotations

import uuid
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any

from transport.canonical_json import canonicalize_json, compute_payload_hash
from shared.telemetry import sanitize_value


@dataclass
class EventSource:
    engine: str = "laptop1"
    git_sha: str | None = None
    version: str = "1.0.0"


@dataclass
class EventIntegrity:
    payload_sha256: str = ""
    sanitized: bool = True


@dataclass
class EventEnvelope:
    event_id: str
    parent_event_id: str | None
    root_event_id: str
    correlation_id: str
    incident_id: str
    phase: str
    component: str
    event_type: str
    status: str
    timestamp: str
    source: dict[str, Any]
    payload: dict[str, Any]
    metrics: dict[str, Any] = field(default_factory=dict)
    integrity: dict[str, Any] = field(default_factory=dict)
    schema_version: str = "1.0"

    def to_dict(self) -> dict[str, Any]:
        """Convert dataclass to sanitized Python dictionary representation."""
        raw = asdict(self)
        return sanitize_value(raw)

    def to_canonical_json(self) -> bytes:
        """Convert to canonical JSON bytes for signature and transport consistency."""
        return canonicalize_json(self.to_dict())


def build_event_envelope(
    event_type: str,
    incident_id: str,
    phase: str,
    component: str,
    payload: dict[str, Any],
    correlation_id: str | None = None,
    root_event_id: str | None = None,
    parent_event_id: str | None = None,
    status: str = "SUCCESS",
    metrics: dict[str, Any] | None = None,
    git_sha: str | None = None,
    engine: str = "laptop1",
) -> EventEnvelope:
    """Builder for constructing valid EventEnvelope instances with strict lineage and sanitization."""
    current_event_id = f"evt_{uuid.uuid4().hex}"
    resolved_root = root_event_id or current_event_id
    resolved_corr = correlation_id or f"corr_{uuid.uuid4().hex}"
    timestamp = datetime.now(timezone.utc).isoformat()

    sanitized_payload = sanitize_value(payload)
    payload_hash = compute_payload_hash(sanitized_payload)

    source = {
        "engine": engine,
        "git_sha": git_sha,
        "version": "1.0.0",
    }

    integrity = {
        "payload_sha256": payload_hash,
        "sanitized": True,
    }

    return EventEnvelope(
        event_id=current_event_id,
        parent_event_id=parent_event_id,
        root_event_id=resolved_root,
        correlation_id=resolved_corr,
        incident_id=incident_id,
        phase=phase,
        component=component,
        event_type=event_type,
        status=status,
        timestamp=timestamp,
        source=source,
        payload=sanitized_payload,
        metrics=metrics or {},
        integrity=integrity,
        schema_version="1.0",
    )
