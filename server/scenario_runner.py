"""WP6 Demo Scenario Registry & Helpers."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import yaml

from shared.event_envelope import EventEnvelope, build_event_envelope
from shared.subjects import AUTOSRE_INCIDENT_READY

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SCENARIOS_PATH = PROJECT_ROOT / "demo" / "scenarios.yaml"


def load_scenarios(path: Optional[Path] = None) -> List[Dict[str, Any]]:
    """Load demo scenarios from demo/scenarios.yaml."""
    cfg_path = Path(path) if path else DEFAULT_SCENARIOS_PATH
    if not cfg_path.is_file():
        return []
    with cfg_path.open("r", encoding="utf-8") as fh:
        data = yaml.safe_load(fh) or {}
    scenarios = data.get("scenarios") if isinstance(data, dict) else []
    return list(scenarios) if isinstance(scenarios, list) else []


def get_scenario(scenario_id: str, path: Optional[Path] = None) -> Dict[str, Any]:
    """Return a single scenario dict by id or raise KeyError."""
    for item in load_scenarios(path):
        if str(item.get("id")) == str(scenario_id):
            return item
    raise KeyError(f"Unknown scenario '{scenario_id}'")


def resolve_phase1_python() -> str:
    """Return the Phase 1 venv python if present, else current sys.executable."""
    venv_py = PROJECT_ROOT / "laptop1" / ".venv-phase1" / "Scripts" / "python.exe"
    if venv_py.is_file():
        return str(venv_py)
    codex_py = PROJECT_ROOT / "laptop1-codex-validation" / ".venv-phase1" / "Scripts" / "python.exe"
    if codex_py.is_file():
        return str(codex_py)
    return sys.executable


def run_fresh_phase1_detection(
    python_exe: Optional[str] = None,
    telemetry_sample_seconds: float = 4.0,
) -> None:
    """Collect a fresh telemetry sample and run Phase 1 + dataset packaging."""
    py = python_exe or resolve_phase1_python()
    laptop1_dir = PROJECT_ROOT / "laptop1"

    # Brief one-shot telemetry sample in case continuous_telemetry isn't already running
    proc = subprocess.Popen(
        [py, "continuous_telemetry.py"],
        cwd=str(laptop1_dir),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        time.sleep(max(1.0, telemetry_sample_seconds))
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                proc.kill()

    subprocess.run(
        [py, "phase1_processor.py", "--reset-drain"],
        cwd=str(laptop1_dir),
        check=True,
        capture_output=True,
        text=True,
        timeout=60,
    )
    subprocess.run(
        [py, "package_ml_dataset.py"],
        cwd=str(laptop1_dir),
        check=True,
        capture_output=True,
        text=True,
        timeout=60,
    )


def build_test_case_envelope(
    scenario: Dict[str, Any],
    case_data: Dict[str, Any],
    correlation_id: str,
    run_id: str,
) -> EventEnvelope:
    """Build an autosre.incident.ready.v1 envelope for a curated test case (e.g. s3)."""
    inc_event = case_data.get("incident_event") or {}
    incident_id = str(inc_event.get("incident_id") or scenario.get("id") or "case_02_safety_veto")
    target = str(inc_event.get("target_service") or scenario.get("target") or "api-gateway")

    payload = {k: v for k, v in case_data.items() if k not in ("agent_instruction", "curated_evidence", "label", "run_id", "scenario_id")}
    payload.setdefault("phase1_summary", {"detected_service": target, "curated_test_case": True})
    payload.setdefault(
        "phase2_summary",
        {"normalized_incident": incident_id, "target_resource": target, "curated_test_case": True},
    )

    return build_event_envelope(
        event_type=AUTOSRE_INCIDENT_READY,
        incident_id=incident_id,
        phase="laptop1_handoff",
        component="scenario_runner",
        payload=payload,
        correlation_id=correlation_id,
        root_event_id=None,
        parent_event_id=None,
        git_sha=os.environ.get("GIT_SHA", "wp6-demo"),
    )
