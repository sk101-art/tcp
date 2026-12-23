"""Idempotent ledger recomputation: normalize outcomes & null savings for non-RECOVERED runs."""
from __future__ import annotations

import json
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List


def normalize_outcome(raw: str | None, recovered: bool | None = None) -> str:
    s = str(raw or "").strip().upper()
    if s in ("RECOVERED", "VERIFIED") or (s == "COMPLETED" and recovered is True):
        return "RECOVERED"
    if s in ("VETOED", "BLOCKED"):
        return "VETOED"
    if s == "REJECTED":
        return "REJECTED"
    if s in ("IN_PROGRESS", "RUNNING", "PENDING"):
        return "IN_PROGRESS"
    return "FAILED"


def recompute_ledgers(
    ledgers_dir: Path | str = Path("runtime/business/ledgers"),
    backup_dir: Path | str = Path("runtime/backup"),
) -> Dict[str, Any]:
    ldir = Path(ldir_str := str(ledgers_dir))
    if not ldir.exists():
        return {"total": 0, "changed": 0, "changed_runs": []}

    files = sorted(ldir.glob("*.json"))
    if not files:
        return {"total": 0, "changed": 0, "changed_runs": []}

    ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    bdir = Path(backup_dir)
    bdir.mkdir(parents=True, exist_ok=True)
    backup_bundle: Dict[str, Any] = {}
    changed_runs: List[str] = []

    for f in files:
        try:
            data = json.loads(f.read_text(encoding="utf-8"))
        except Exception:
            continue
        backup_bundle[f.name] = data
        orig = json.dumps(data, sort_keys=True)

        norm = normalize_outcome(data.get("outcome"), data.get("recovered"))
        data["outcome"] = norm
        if norm != "RECOVERED":
            data["savings"] = None
            if isinstance(data.get("counterfactual"), dict):
                data["counterfactual"]["savings"] = None

        if json.dumps(data, sort_keys=True) != orig:
            f.write_text(json.dumps(data, indent=2), encoding="utf-8")
            changed_runs.append(data.get("run_id") or f.stem)

    if changed_runs:
        (bdir / f"ledgers_{ts}.json").write_text(json.dumps(backup_bundle, indent=2), encoding="utf-8")

    return {"total": len(files), "changed": len(changed_runs), "changed_runs": changed_runs}


if __name__ == "__main__":
    print(json.dumps(recompute_ledgers(), indent=2))
