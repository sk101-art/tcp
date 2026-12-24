"""A run that did not recover must never claim savings (UI, totals, PDF, Copilot)."""
from datetime import datetime, timezone

from server.business.ledger import load_ledger, save_ledger, summarize_ledgers


def _ledger(run_id, outcome, savings, recovered=None):
    d = {
        "run_id": run_id,
        "outcome": outcome,
        "recorded_at": datetime.now(timezone.utc).isoformat(),
        "accumulated_loss": {"value": 1000.0},
        "counterfactual_manual_loss": {"value": 20000.0},
        "savings": {"value": savings, "low": savings * 0.7, "high": savings * 2},
        "duration_minutes": 4.0,
    }
    if recovered is not None:
        d["recovered"] = recovered
    return d


def test_failed_run_saves_no_money(tmp_path):
    save_ledger(_ledger("run-ok", "RECOVERED", 19000.0), ledger_dir=tmp_path)
    save_ledger(_ledger("run-bad", "FAILED", 25893.99), ledger_dir=tmp_path)
    save_ledger(_ledger("run-veto", "VETOED", 5000.0), ledger_dir=tmp_path)

    bad = load_ledger("run-bad", ledger_dir=tmp_path)
    assert bad["savings"] is None
    assert bad["savings_if_recovered"]["value"] == 25893.99
    assert bad["outcome_class"] == "FAILED"

    s = summarize_ledgers("7d", ledger_dir=tmp_path)
    assert s["total_savings"] == 19000.0
    assert s["recovered_run_count"] == 1
    assert s["excluded_run_count"] == 2
    by_run = {p["run_id"]: p for p in s["trend_points"]}
    assert by_run["run-bad"]["savings"] == 0.0


def test_completed_but_not_recovered_is_failed(tmp_path):
    save_ledger(_ledger("run-c", "COMPLETED", 9000.0, recovered=False), ledger_dir=tmp_path)
    assert load_ledger("run-c", ledger_dir=tmp_path)["savings"] is None
