from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def load_json(path: Path) -> dict[str, Any] | None:
    try:
        with path.open("r", encoding="utf-8") as f:
            value = json.load(f)
        return value if isinstance(value, dict) else None
    except (FileNotFoundError, json.JSONDecodeError, OSError):
        return None


def first(*values: Any) -> Any:
    for value in values:
        if value is not None:
            return value
    return None


def fetch_json(url: str, timeout: float = 3.0) -> tuple[dict[str, Any] | None, str | None]:
    try:
        req = urllib.request.Request(url, headers={"Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=timeout) as response:
            body = response.read().decode("utf-8")
            value = json.loads(body)
            return (value if isinstance(value, dict) else None), None
    except urllib.error.HTTPError as exc:
        try:
            detail = exc.read().decode("utf-8")
        except Exception:
            detail = ""
        return None, f"HTTP {exc.code}: {detail[:500]}"
    except Exception as exc:
        return None, str(exc)


def normalize_final_report(report: dict[str, Any]) -> dict[str, Any]:
    phase1 = report.get("phase_1") or {}
    phase2 = report.get("phase_2") or {}
    phase3 = report.get("phase_3") or {}
    phase4 = report.get("phase_4") or {}
    remediation = report.get("remediation") or {}
    transport = report.get("transport") or {}

    terminal = report.get("terminal_status")
    terminal_status = terminal.get("status") if isinstance(terminal, dict) else terminal
    terminal_event_type = terminal.get("terminal_event_type") if isinstance(terminal, dict) else None

    return {
        "schema_version": "jury-evidence.v1",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "source": "runtime/final_reports/latest.json",
        "incident": {
            "incident_id": report.get("incident_id"),
            "correlation_id": report.get("correlation_id"),
            "root_event_id": report.get("root_event_id"),
            "result_event_id": first(report.get("result_event_id"), transport.get("result_event_id")),
            "terminal_status": terminal_status,
            "terminal_event_type": first(report.get("event_type"), transport.get("event_type"), terminal_event_type),
            "final_outcome": report.get("final_outcome"),
        },
        "phase_1_detection": phase1 or None,
        "phase_2_diagnosis": phase2 or None,
        "phase_3_debate": phase3 or None,
        "rl_advisory": {
            "laptop_1": report.get("rl_laptop1"),
            "laptop_2": report.get("rl_laptop2"),
            "safety_invariant": "RL is advisory only and cannot authorize or bypass policy or Shadow gates.",
        },
        "phase_4_shadow": {
            "data": phase4 or None,
            "logical_target": first(phase2.get("target"), phase2.get("logical_target"), phase4.get("logical_target")),
            "physical_execution_target": first(
                phase4.get("physical_execution_target"),
                phase4.get("physical_target"),
                remediation.get("physical_execution_target"),
                remediation.get("physical_target"),
            ),
            "safety_invariant": "Sandbox verification is not production authorization.",
        },
        "remediation": remediation or None,
        "recovery": first(report.get("recovery"), report.get("verification")),
        "transport": transport or None,
        "integrity": report.get("integrity"),
        "latency": report.get("latency"),
        "timestamps": report.get("timestamps"),
    }


def write_json(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        json.dump(value, f, indent=2, sort_keys=False)
        f.write("\n")


def main() -> int:
    parser = argparse.ArgumentParser(description="Export jury-ready JSON evidence from real Auto-SRE engine artifacts.")
    parser.add_argument("--repo-root", default=os.environ.get("REPO_ROOT", "."))
    parser.add_argument("--output-dir", default="runtime/jury_evidence")
    parser.add_argument("--business-engine-url", default=os.environ.get("BUSINESS_ENGINE_URL"))
    args = parser.parse_args()

    repo_root = Path(args.repo_root).resolve()
    final_report_path = repo_root / "runtime" / "final_reports" / "latest.json"
    report = load_json(final_report_path)
    if report is None:
        print(f"ERROR: authoritative final report unavailable: {final_report_path}", file=sys.stderr)
        return 2

    bundle = normalize_final_report(report)
    incident_id = bundle["incident"].get("incident_id")

    business_impact: dict[str, Any] = {
        "status": "UNAVAILABLE",
        "source": None,
        "data": None,
        "error": None,
        "estimate_kind": "PROJECTED",
    }
    if args.business_engine_url and incident_id:
        base = args.business_engine_url.rstrip("/")
        data, error = fetch_json(f"{base}/api/v1/incidents/{urllib.parse.quote(str(incident_id))}/impact/latest")
        if data is not None:
            business_impact.update({"status": "AVAILABLE", "source": "business-impact-engine", "data": data})
        else:
            business_impact["error"] = error

    bundle["business_impact"] = business_impact

    output_dir = repo_root / args.output_dir
    outputs = {
        "jury_bundle.json": bundle,
        "01_detection.json": bundle["phase_1_detection"],
        "02_diagnosis.json": bundle["phase_2_diagnosis"],
        "03_debate.json": bundle["phase_3_debate"],
        "04_rl_advisory.json": bundle["rl_advisory"],
        "05_shadow_sandbox.json": bundle["phase_4_shadow"],
        "06_remediation_recovery.json": {
            "remediation": bundle["remediation"],
            "recovery": bundle["recovery"],
        },
        "07_business_impact.json": business_impact,
        "08_audit_trace.json": {
            "incident": bundle["incident"],
            "transport": bundle["transport"],
            "integrity": bundle["integrity"],
            "latency": bundle["latency"],
            "timestamps": bundle["timestamps"],
        },
    }

    for filename, value in outputs.items():
        write_json(output_dir / filename, value)

    print(f"JURY_EVIDENCE_READY={output_dir / 'jury_bundle.json'}")
    print(f"INCIDENT_ID={incident_id}")
    print(f"TERMINAL_STATUS={bundle['incident'].get('terminal_status')}")
    print(f"FINAL_OUTCOME={bundle['incident'].get('final_outcome')}")
    print(f"PHYSICAL_TARGET={bundle['phase_4_shadow'].get('physical_execution_target')}")
    print(f"BUSINESS_IMPACT={business_impact['status']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
