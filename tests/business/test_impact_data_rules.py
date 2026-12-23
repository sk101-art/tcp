import json
from pathlib import Path
from scripts.recompute_ledgers import normalize_outcome, recompute_ledgers


def test_normalize_outcome():
    assert normalize_outcome("COMPLETED", True) == "RECOVERED"
    assert normalize_outcome("RECOVERED") == "RECOVERED"
    assert normalize_outcome("BLOCKED") == "VETOED"
    assert normalize_outcome("FAILED") == "FAILED"
    assert normalize_outcome("REJECTED") == "REJECTED"


def test_recompute_ledgers_idempotent(tmp_path: Path):
    ldir = tmp_path / "ledgers"
    ldir.mkdir()
    (ldir / "run-fail.json").write_text(
        json.dumps({"run_id": "run-fail", "outcome": "FAILED", "savings": 25894.0}),
        encoding="utf-8",
    )
    (ldir / "run-ok.json").write_text(
        json.dumps({"run_id": "run-ok", "outcome": "COMPLETED", "recovered": True, "savings": 12000.0}),
        encoding="utf-8",
    )

    res1 = recompute_ledgers(ldir, tmp_path / "backup")
    assert res1["changed"] == 2
    res2 = recompute_ledgers(ldir, tmp_path / "backup")
    assert res2["changed"] == 0

    fail_data = json.loads((ldir / "run-fail.json").read_text(encoding="utf-8"))
    assert fail_data["savings"] is None
    ok_data = json.loads((ldir / "run-ok.json").read_text(encoding="utf-8"))
    assert ok_data["outcome"] == "RECOVERED"
    assert ok_data["savings"] == 12000.0
