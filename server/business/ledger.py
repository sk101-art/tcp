"""Per-run impact ledger storage, recomputation, and Knowledge Engine ingestion."""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from server.business.model import (
    evaluate_burn_rate,
    evaluate_counterfactual_and_savings,
    integrate_samples_trapezoid,
)

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_LEDGER_DIR = PROJECT_ROOT / "runtime" / "business" / "ledger"


def _ledger_path(run_id: str, ledger_dir: Path = DEFAULT_LEDGER_DIR) -> Path:
    safe_id = "".join(c if c.isalnum() or c in "-_." else "_" for c in run_id)
    return ledger_dir / f"{safe_id}.json"


def ingest_ledger_into_knowledge(ledger: Dict[str, Any], knowledge_store: Any) -> None:
    """Write an L2 'impact' page and L3 'impact_sample' evidence rows into rke.db."""
    if knowledge_store is None:
        return
    run_id = str(ledger.get("run_id") or "")
    if not run_id:
        return
    svc = str(ledger.get("target_service") or "system")
    actual = ledger.get("accumulated_loss") or {}
    cf = ledger.get("counterfactual_manual_loss") or {}
    sav = ledger.get("savings") or {}
    unit = str(ledger.get("currency") or "USD")
    wait_cost = float(ledger.get("approval_wait_cost") or 0.0)
    dur = float(ledger.get("duration_minutes") or 0.0)
    preset = str(ledger.get("preset") or "smb_ecommerce")

    summary_md = (
        f"Actual loss: {unit} {actual.get('value', 0):.2f} "
        f"(range {unit} {actual.get('low', 0):.2f}–{actual.get('high', 0):.2f}). "
        f"Counterfactual manual loss: {unit} {cf.get('value', 0):.2f}. "
        f"Net savings: {unit} {sav.get('value', 0):.2f} over {dur:.2f} min "
        f"(approval wait cost: {unit} {wait_cost:.2f}; preset: {preset})."
    )
    now_iso = str(ledger.get("recorded_at") or datetime.now(timezone.utc).isoformat())

    def _ev_id(tag: str) -> str:
        return "ev_" + hashlib.sha256(f"{run_id}:impact:{tag}".encode("utf-8")).hexdigest()[:20]

    ev_rows = [
        {
            "evidence_id": _ev_id("total"),
            "run_id": run_id,
            "kind": "impact_sample",
            "ts": now_iso,
            "service": svc,
            "text": summary_md,
            "baseline_noise": 0,
            "source": "business_ledger",
            "payload": {"actual_loss": actual, "counterfactual_manual_loss": cf, "savings": sav},
        },
        {
            "evidence_id": _ev_id("approval_wait"),
            "run_id": run_id,
            "kind": "impact_sample",
            "ts": now_iso,
            "service": svc,
            "text": f"Approval wait cost accrued at NEEDS_APPROVAL: {unit} {wait_cost:.2f}",
            "baseline_noise": 0,
            "source": "business_ledger",
            "payload": {"approval_wait_cost": wait_cost},
        },
    ]

    try:
        conn = knowledge_store.connect()
        try:
            conn.execute(
                """
                INSERT OR IGNORE INTO runs(run_id, scenario_id, mode, target_service, outcome_class, final_state, ingested_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    run_id,
                    str(ledger.get("scenario") or ""),
                    str(ledger.get("mode") or "live"),
                    svc,
                    str(ledger.get("outcome") or "COMPLETED"),
                    str(ledger.get("outcome") or "COMPLETED"),
                    now_iso,
                ),
            )
            page_id = f"{run_id}:impact"
            conn.execute(
                """
                INSERT INTO pages(page_id, layer, run_id, concept, title, body_layman, body_dev, facts_json, ts_start, ts_end, token_estimate, created_at)
                VALUES (?, 2, ?, 'impact', 'Business Impact & Savings', ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(page_id) DO UPDATE SET
                    title = excluded.title,
                    body_layman = excluded.body_layman,
                    body_dev = excluded.body_dev,
                    facts_json = excluded.facts_json,
                    created_at = excluded.created_at
                """,
                (
                    page_id,
                    run_id,
                    summary_md,
                    summary_md,
                    json.dumps(
                        {
                            "currency": unit,
                            "actual_loss": actual,
                            "counterfactual_manual_loss": cf,
                            "savings": sav,
                            "approval_wait_cost": wait_cost,
                            "duration_minutes": dur,
                            "preset": preset,
                            "profile_hash": ledger.get("profile_hash"),
                        }
                    ),
                    now_iso,
                    now_iso,
                    max(20, len(summary_md) // 4),
                    now_iso,
                ),
            )
            for row in ev_rows:
                conn.execute(
                    """
                    INSERT INTO evidence(evidence_id, run_id, kind, ts, service, container, text, data_json, source, source_ref)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(evidence_id) DO UPDATE SET
                        text = excluded.text,
                        data_json = excluded.data_json
                    """,
                    (
                        row["evidence_id"],
                        row["run_id"],
                        row["kind"],
                        row["ts"],
                        row["service"],
                        row["service"],
                        row["text"],
                        json.dumps(row["payload"]),
                        row["source"],
                        f"ledger:{run_id}",
                    ),
                )
            conn.commit()
        finally:
            conn.close()
    except Exception:
        pass


def _outcome_class(ledger: Dict[str, Any]) -> str:
    """One outcome vocabulary everywhere: RECOVERED | FAILED | VETOED | REJECTED | IN_PROGRESS."""
    s = str(ledger.get("outcome") or "").strip().upper()
    if s in ("RECOVERED", "VERIFIED") or (s == "COMPLETED" and ledger.get("recovered") is not False):
        return "RECOVERED"
    if s in ("VETOED", "BLOCKED"):
        return "VETOED"
    if s == "REJECTED":
        return "REJECTED"
    if s in ("IN_PROGRESS", "RUNNING", "PENDING"):
        return "IN_PROGRESS"
    return "FAILED"


def _savings_value(ledger: Dict[str, Any], key: str = "value") -> float:
    """Savings only exist for runs that actually recovered."""
    if _outcome_class(ledger) != "RECOVERED":
        return 0.0
    return float((ledger.get("savings") or {}).get(key) or 0.0)


def save_ledger(
    ledger: Dict[str, Any],
    ledger_dir: Path = DEFAULT_LEDGER_DIR,
    knowledge_store: Any = None,
) -> Path:
    ledger_dir.mkdir(parents=True, exist_ok=True)
    ledger = dict(ledger)
    ledger["outcome_class"] = _outcome_class(ledger)
    if ledger["outcome_class"] != "RECOVERED" and ledger.get("savings") is not None:
        # A run that did not recover saved nothing; keep the estimate for audit only.
        ledger["savings_if_recovered"] = ledger.get("savings")
        ledger["savings"] = None
    path = _ledger_path(str(ledger["run_id"]), ledger_dir=ledger_dir)
    path.write_text(json.dumps(ledger, indent=2), encoding="utf-8")
    if knowledge_store is not None:
        ingest_ledger_into_knowledge(ledger, knowledge_store)
    return path


def load_ledger(run_id: str, ledger_dir: Path = DEFAULT_LEDGER_DIR) -> Optional[Dict[str, Any]]:
    path = _ledger_path(run_id, ledger_dir=ledger_dir)
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def list_ledgers(
    limit: int = 20,
    include_replay: bool = False,
    ledger_dir: Path = DEFAULT_LEDGER_DIR,
) -> List[Dict[str, Any]]:
    if not ledger_dir.is_dir():
        return []
    rows: List[Dict[str, Any]] = []
    for p in ledger_dir.glob("*.json"):
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            continue
        if not include_replay:
            if data.get("replayed") or str(data.get("mode") or "").lower() in ("replay", "test"):
                continue
        rows.append(data)
    rows.sort(key=lambda r: str(r.get("recorded_at") or ""), reverse=True)
    return rows[: max(1, limit)]


def recompute_ledger(
    ledger: Dict[str, Any],
    new_profile: Dict[str, Any],
    ledger_dir: Path = DEFAULT_LEDGER_DIR,
) -> Dict[str, Any]:
    """Recompute a stored ledger with a new profile, keeping original_summary intact."""
    samples = ledger.get("samples") or []
    currency = new_profile["company"].get("currency", "USD")
    mult = float(new_profile["company"].get("inr_per_usd") or 83.0) if currency == "INR" else 1.0

    re_samples: List[Dict[str, Any]] = []
    for s in samples:
        svc_d = s.get("effective_d_by_service") or {}
        sigs = {
            "services": {k: {"effective_d": v} for k, v in svc_d.items()},
            "active_incident": {"run_id": ledger.get("run_id")},
        }
        be = evaluate_burn_rate(new_profile, sigs, currency_mult=mult)
        re_samples.append({
            "ts_epoch": s["ts_epoch"],
            "burn_rate": be["burn_rate"]["value"],
            "burn_low": be["burn_rate"]["low"],
            "burn_high": be["burn_rate"]["high"],
            "approval_waiting": bool(s.get("approval_waiting")),
        })

    integ = integrate_samples_trapezoid(re_samples)
    dur_min = max(float(ledger.get("duration_minutes") or 0.0), integ["duration_minutes"])
    last_sigs = {
        "services": {k: {"effective_d": v} for k, v in (samples[0].get("effective_d_by_service") or {}).items()} if samples else {},
        "active_incident": {"run_id": ledger.get("run_id"), "state": "RUNNING"},
    }
    be_ref = evaluate_burn_rate(new_profile, last_sigs, currency_mult=mult)
    cf = evaluate_counterfactual_and_savings(
        new_profile,
        be_ref,
        integ["value"],
        integ["low"],
        integ["high"],
        dur_min,
        currency_mult=mult,
    )

    if "original_summary" not in ledger:
        ledger["original_summary"] = {
            "profile_hash": ledger.get("profile_hash"),
            "preset": ledger.get("preset"),
            "currency": ledger.get("currency"),
            "accumulated_loss": ledger.get("accumulated_loss"),
            "counterfactual_manual_loss": ledger.get("counterfactual_manual_loss"),
            "savings": ledger.get("savings"),
            "approval_wait_cost": ledger.get("approval_wait_cost"),
        }

    ledger["recomputed_summary"] = {
        "recomputed_at": datetime.now(timezone.utc).isoformat(),
        "profile_hash": new_profile["profile_hash"],
        "preset": new_profile["company"]["preset"],
        "currency": currency,
        "accumulated_loss": cf["actual_loss"],
        "counterfactual_manual_loss": cf["counterfactual_manual_loss"],
        "savings": cf["savings"],
        "approval_wait_cost": round(integ["approval_wait_cost"], 2),
    }
    save_ledger(ledger, ledger_dir=ledger_dir)
    return ledger


def summarize_ledgers(window: str = "7d", ledger_dir: Path = DEFAULT_LEDGER_DIR) -> Dict[str, Any]:
    days = 7
    if window.endswith("d"):
        try:
            days = max(1, int(window[:-1]))
        except ValueError:
            days = 7
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    all_rows = list_ledgers(limit=500, include_replay=False, ledger_dir=ledger_dir)

    filtered: List[Dict[str, Any]] = []
    for r in all_rows:
        ts_raw = r.get("recorded_at")
        if ts_raw:
            try:
                dt = datetime.fromisoformat(str(ts_raw).replace("Z", "+00:00"))
                if dt < cutoff:
                    continue
            except Exception:
                pass
        filtered.append(r)

    tot_actual = sum(float((r.get("accumulated_loss") or {}).get("value") or 0.0) for r in filtered)
    tot_cf = sum(float((r.get("counterfactual_manual_loss") or {}).get("value") or 0.0) for r in filtered)
    recovered = [r for r in filtered if _outcome_class(r) == "RECOVERED"]
    tot_sav = sum(_savings_value(r) for r in recovered)
    avg_dur = (sum(float(r.get("duration_minutes") or 0.0) for r in filtered) / len(filtered)) if filtered else 0.0

    trend_points = [
        {
            "run_id": r.get("run_id"),
            "recorded_at": r.get("recorded_at"),
            "scenario": r.get("scenario"),
            "actual_loss": float((r.get("accumulated_loss") or {}).get("value") or 0.0),
            "savings": _savings_value(r),
            "outcome": _outcome_class(r),
            "duration_minutes": float(r.get("duration_minutes") or 0.0),
        }
        for r in reversed(filtered)
    ]

    return {
        "window": window,
        "run_count": len(filtered),
        "total_actual_loss": round(tot_actual, 2),
        "total_counterfactual_loss": round(tot_cf, 2),
        "total_savings": round(tot_sav, 2),
        "recovered_run_count": len(recovered),
        "excluded_run_count": len(filtered) - len(recovered),
        "avg_duration_minutes": round(avg_dur, 2),
        "trend_points": trend_points,
    }


def monthly_summary(months: int = 6, ledger_dir: Path = DEFAULT_LEDGER_DIR) -> Dict[str, Any]:
    """Aggregate ledgers by YYYY-MM, separating live from replay/test."""
    all_rows = list_ledgers(limit=500, include_replay=True, ledger_dir=ledger_dir)
    live_rows = [r for r in all_rows if not r.get("replayed") and str(r.get("mode") or "live").lower() not in ("replay", "test")]
    other_rows = [r for r in all_rows if r not in live_rows]

    by_month: Dict[str, Dict[str, Any]] = {}
    for r in live_rows:
        ts = str(r.get("recorded_at") or "")
        ym = ts[:7] if len(ts) >= 7 else datetime.now(timezone.utc).strftime("%Y-%m")
        b = by_month.setdefault(ym, {
            "month": ym,
            "incidents": 0,
            "dur_sum": 0.0,
            "actual_loss": 0.0,
            "actual_low": 0.0,
            "actual_high": 0.0,
            "savings": 0.0,
            "savings_low": 0.0,
            "savings_high": 0.0,
            "approval_wait_cost": 0.0,
            "services": {},
            "currency": r.get("currency") or "USD",
        })
        b["incidents"] += 1
        b["dur_sum"] += float(r.get("duration_minutes") or 0.0)
        act = r.get("accumulated_loss") or {}
        sav = (r.get("savings") or {}) if _outcome_class(r) == "RECOVERED" else {}
        b["actual_loss"] += float(act.get("value") or 0.0)
        b["actual_low"] += float(act.get("low") or 0.0)
        b["actual_high"] += float(act.get("high") or 0.0)
        b["savings"] += float(sav.get("value") or 0.0)
        b["savings_low"] += float(sav.get("low") or 0.0)
        b["savings_high"] += float(sav.get("high") or 0.0)
        b["approval_wait_cost"] += float(r.get("approval_wait_cost") or 0.0)
        svc = str(r.get("target_service") or "unknown")
        b["services"][svc] = b["services"].get(svc, 0) + 1

    summary_list: List[Dict[str, Any]] = []
    for ym in sorted(by_month.keys(), reverse=True)[: max(1, months)]:
        b = by_month[ym]
        n = max(1, b["incidents"])
        avg_mttr = round(b["dur_sum"] / n, 2)
        summary_list.append({
            "month": ym,
            "incidents": b["incidents"],
            "avgMTTR": avg_mttr,
            "actual_loss": round(b["actual_loss"], 2),
            "actual_range": [round(b["actual_low"], 2), round(b["actual_high"], 2)],
            "savings": round(b["savings"], 2),
            "savings_range": [round(b["savings_low"], 2), round(b["savings_high"], 2)],
            "approval_wait_cost": round(b["approval_wait_cost"], 2),
            "top_services": sorted(b["services"].items(), key=lambda x: x[1], reverse=True),
            "currency": b["currency"],
            "roiPercent": 0.0,
            "uptime": round(max(0.0, 100.0 - (b["dur_sum"] / 43200.0) * 100.0), 4),
            "simulated": False,
        })

    return {
        "summary": summary_list,
        "live_runs": live_rows[:50],
        "excluded_replay_test_count": len(other_rows),
    }


def generate_pdf_report(run_id: Optional[str] = None, ledger_dir: Path = DEFAULT_LEDGER_DIR) -> bytes:
    """Render an Atelier-styled PDF report (per-run or monthly summary) using reportlab."""
    import io
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=44, rightMargin=44, topMargin=44, bottomMargin=44)
    styles = getSampleStyleSheet()
    title_st = ParagraphStyle("AtelierTitle", parent=styles["Title"], textColor=colors.HexColor("#18212F"), fontSize=20, spaceAfter=6)
    sub_st = ParagraphStyle("AtelierSub", parent=styles["Normal"], textColor=colors.HexColor("#5B6472"), fontSize=10, spaceAfter=14)
    h2_st = ParagraphStyle("AtelierH2", parent=styles["Heading2"], textColor=colors.HexColor("#3D5BBF"), fontSize=13, spaceBefore=10, spaceAfter=6)
    body_st = ParagraphStyle("AtelierBody", parent=styles["Normal"], textColor=colors.HexColor("#18212F"), fontSize=10, leading=14)

    story: List[Any] = []
    if run_id:
        ldg = load_ledger(run_id, ledger_dir=ledger_dir)
        if not ldg:
            raise FileNotFoundError(f"Ledger not found for {run_id}")
        cur = ldg.get("currency") or "USD"
        act = ldg.get("accumulated_loss") or {}
        cf = ldg.get("counterfactual_manual_loss") or {}
        sav = ldg.get("savings") or {}
        story.append(Paragraph(f"Auto-SRE Incident Report: {ldg['run_id']}", title_st))
        story.append(Paragraph(f"Service: {ldg.get('target_service')} | Scenario: {ldg.get('scenario')} | Outcome: {ldg.get('outcome')} | Recorded: {ldg.get('recorded_at')}", sub_st))
        tbl_data = [
            ["Metric", "Expected", "P10 - P90 Range", "Provenance"],
            ["Duration (MTTR)", f"{ldg.get('duration_minutes')} min", "-", "Measured"],
            ["Actual Auto-SRE Loss", f"{cur} {act.get('value', 0):.2f}", f"{cur} {act.get('low', 0):.2f} - {act.get('high', 0):.2f}", "Derived (5s integral)"],
            ["Manual Counterfactual", f"{cur} {cf.get('value', 0):.2f}", f"{cur} {cf.get('low', 0):.2f} - {cf.get('high', 0):.2f}", f"Assumed ({ldg.get('preset')})"],
            ["Net Savings", f"{cur} {sav.get('value', 0):.2f}", f"{cur} {sav.get('low', 0):.2f} - {sav.get('high', 0):.2f}", "Derived"],
            ["Approval Wait Cost", f"{cur} {ldg.get('approval_wait_cost', 0):.2f}", "-", "Measured"],
        ]
    else:
        ms = monthly_summary(months=12, ledger_dir=ledger_dir)
        story.append(Paragraph("Auto-SRE Monthly Impact Report", title_st))
        story.append(Paragraph(f"Generated {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} | Excluded replay/test runs: {ms['excluded_replay_test_count']}", sub_st))
        tbl_data = [["Month", "Incidents", "Avg MTTR", "Actual Loss", "Net Savings", "Approval Wait"]]
        for m in ms["summary"]:
            cur = m.get("currency", "USD")
            tbl_data.append([
                m["month"],
                str(m["incidents"]),
                f"{m['avgMTTR']} min",
                f"{cur} {m['actual_loss']:.2f}",
                f"{cur} {m['savings']:.2f}",
                f"{cur} {m['approval_wait_cost']:.2f}",
            ])
        if len(tbl_data) == 1:
            tbl_data.append(["No live ledgers", "0", "-", "-", "-", "-"])

    t = Table(tbl_data, hAlign="LEFT")
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E9EDF2")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#18212F")),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#C7D1DD")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F5F6F8")]),
        ("PADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(t)
    story.append(Spacer(1, 14))
    story.append(Paragraph("Methodology Note", h2_st))
    story.append(Paragraph("Measured telemetry (container health, latency, duration) is combined with your business profile or labelled industry preset. Counterfactual manual MTTR is an assumption; P10-P90 ranges reflect 2,000-sample Monte Carlo uncertainty.", body_st))
    doc.build(story)
    return buf.getvalue()
