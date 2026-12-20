"""Tests for scripts/laptop2_simulator.py (WP2)."""
from __future__ import annotations

import asyncio
import subprocess
import sys
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock

from scripts.laptop2_simulator import execute_laptop2_pipeline

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def test_simulator_refuses_to_run_without_simulate_flag():
    """Simulator must exit non-zero and refuse to run unless --simulate is passed."""
    res = subprocess.run(
        [sys.executable, str(PROJECT_ROOT / "scripts" / "laptop2_simulator.py"), "--dry-run"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert res.returncode != 0
    assert "--simulate" in res.stderr


def test_simulator_marks_every_published_event_simulated():
    """Every event published by execute_laptop2_pipeline has payload['simulated'] is True."""
    published: list[tuple[str, object]] = []

    async def _publish(subject, envelope):
        published.append((subject, envelope))
        return MagicMock(stream="AUTOSRE", seq=len(published))

    publisher = MagicMock()
    publisher.publish = AsyncMock(side_effect=_publish)

    incident_ready = {
        "event_id": "evt_11111111111111111111111111111111",
        "root_event_id": "evt_22222222222222222222222222222222",
        "correlation_id": "corr_33333333333333333333333333333333",
        "incident_id": "order-service_51",
        "payload": {
            "phase1_summary": {"detected_service": "order-service", "severity": "HIGH"},
            "phase2_summary": {"selected_diagnosis": "DB pool exhaustion"},
            "lineage_metadata": {
                "root_event_id": "evt_22222222222222222222222222222222",
                "correlation_id": "corr_33333333333333333333333333333333",
            },
        },
    }

    asyncio.run(execute_laptop2_pipeline(incident_ready, publisher, PROJECT_ROOT, dry_run=False))

    assert len(published) > 0
    for subject, envelope in published:
        if hasattr(envelope, "to_dict"):
            data = envelope.to_dict()
            assert data["payload"].get("simulated") is True, f"{subject} missing payload.simulated=True"
        elif "payload" in envelope:
            assert envelope["payload"].get("simulated") is True, f"{subject} missing payload.simulated=True"
        else:
            assert envelope.get("simulated") is True, f"{subject} missing simulated=True"
