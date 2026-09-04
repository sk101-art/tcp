"""Unit tests for Validation module."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))

from transport.validation import validate_incident_event
from tests.transport.test_incident_contract import make_valid_event


def test_validation_returns_empty_list_for_valid_event() -> None:
    event = make_valid_event()
    assert validate_incident_event(event) == []


def test_validation_schema_version_mismatch() -> None:
    event = make_valid_event()
    event["schema_version"] = "2.0"
    errors = validate_incident_event(event)
    assert len(errors) > 0
    assert any("schema_version" in e for e in errors)


def test_validation_event_type_mismatch() -> None:
    event = make_valid_event()
    event["event_type"] = "invalid.event.type"
    errors = validate_incident_event(event)
    assert len(errors) > 0
    assert any("event_type" in e for e in errors)
