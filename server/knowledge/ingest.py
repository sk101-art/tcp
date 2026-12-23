"""Idempotent & incremental Run Knowledge Engine ingestor (Phase K2).

Usage:
    python -m server.knowledge.ingest --backfill
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import yaml

from server.knowledge.store import KnowledgeStore, make_evidence_id
from server.knowledge.summarize import build_timeline_and_pages, classify_outcome, refresh_global_pages

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
REPORT_PATH = PROJECT_ROOT / "runtime" / "knowledge" / "ingest_report.json"

_RE_USER_PATH = re.compile(r"[A-Za-z]:\\Users\\[^\\\s\"']+", re.IGNORECASE)
_RE_POSIX_HOME = re.compile(r"/home/[^/\s\"']+")
_RE_KEY = re.compile(r"(AIza[0-9A-Za-z_-]{20,}|xai-[0-9A-Za-z]{20,}|Bearer\s+[A-Za-z0-9._-]{16,})")


def redact_text(text: str) -> str:
    if not text:
        return ""
    s = _RE_USER_PATH.sub("<LOCAL_USER>", text)
    s = _RE_POSIX_HOME.sub("<LOCAL_USER>", s)
    s = _RE_KEY.sub("<REDACTED_SECRET>", s)
    return s


def redact_obj(obj: Any) -> Any:
    if isinstance(obj, str):
        return redact_text(obj)
    if isinstance(obj, list):
        return [redact_obj(x) for x in obj]
    if isinstance(obj, dict):
        return {k: redact_obj(v) for k, v in obj.items()}
    return obj


def _load_scenarios_meta() -> Dict[str, Dict[str, Any]]:
    path = PROJECT_ROOT / "demo" / "scenarios.yaml"
    if not path.is_file():
        return {}
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
        return {str(s["id"]): s for s in (raw.get("scenarios") or []) if isinstance(s, dict) and s.get("id")}
    except Exception:
        return {}


def _parse_jsonl(path: Path, skipped: List[Dict[str, str]]) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    try:
        for idx, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
                if isinstance(obj, dict):
                    rows.append(obj)
            except Exception as exc:
                skipped.append({"file": redact_text(str(path)), "line": str(idx), "reason": str(exc)})
    except Exception as exc:
        skipped.append({"file": redact_text(str(path)), "line": "0", "reason": str(exc)})
    return rows


def _infer_scenario_id(run_id: Optional[str], fallback: Optional[str] = None) -> Optional[str]:
    if fallback:
        return fallback
    if not run_id:
        return None
    m = re.search(r"(?:^|-)(s[123])(?:-|$)", str(run_id), re.IGNORECASE)
    return m.group(1).lower() if m else None


def _build_evidence_from_recording_and_audit(
    run_id: str,
    rec_rows: List[Dict[str, Any]],
    audit_rows: List[Dict[str, Any]],
    rec_path: Optional[Path],
    audit_path: Optional[Path],
) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    scenarios = _load_scenarios_meta()
    meta = next((r for r in rec_rows if r.get("type") == "meta"), {})
    res_row = next((r for r in rec_rows if r.get("type") == "result"), {})
    act_row = next((r for r in rec_rows if r.get("type") == "action"), {})

    corr_id = meta.get("correlation_id") or (audit_rows[0].get("correlation_id") if audit_rows else None)
    scenario_id = _infer_scenario_id(run_id, meta.get("scenario_id"))
    sc_meta = scenarios.get(scenario_id or "", {})

    timestamps: List[str] = []
    evidence: List[Dict[str, Any]] = []

    def _add_ev(kind: str, ts: Optional[str], svc: Optional[str], text: str, data: Any, source: str, ref: str) -> None:
        if ts:
            timestamps.append(ts)
        c_text = redact_text(text)
        evidence.append(
            {
                "evidence_id": make_evidence_id(source, ref),
                "run_id": run_id,
                "kind": kind,
                "ts": ts,
                "service": svc,
                "container": svc,
                "text": c_text,
                "data": redact_obj(data),
                "source": redact_text(source),
                "source_ref": redact_text(ref),
            }
        )

    target_service = sc_meta.get("target")
    fault_type = sc_meta.get("fault")
    confidence: Optional[float] = None
    tier: Optional[str] = None
    policy_decision: Optional[str] = None
    safety_veto = False
    mttr_seconds: Optional[float] = None
    final_state: Optional[str] = None

    shadow_stages: Dict[str, str] = {}
    score_breakdown: Optional[Dict[str, Any]] = None
    debate_root_cause: Optional[str] = None
    skipped_stage_rows = 0

    # Parse recording events (all subjects)
    for idx, row in enumerate(rec_rows):
        if row.get("type") != "event":
            continue
        subj = str(row.get("subject") or "")
        data = row.get("data") or {}
        payload = data.get("payload") or {}
        ts = data.get("timestamp")
        svc = payload.get("target_service") or data.get("service") or target_service
        ev_ref = str(data.get("event_id") or f"{idx}:{subj}")

        if subj == "autosre.phase3.debate.turn.v1":
            st_type = payload.get("stream_type")
            if st_type == "orchestrator":
                rc = payload.get("consensus_rc") or "completed"
                if rc and rc != "completed":
                    debate_root_cause = str(rc)
                txt = f"Orchestrator consensus: {rc} (conf={payload.get('confidence')})"
            else:
                agent = payload.get("agent_name") or payload.get("agent") or "agent"
                txt = f"{agent} (iter {payload.get('iteration', 1)}): {payload.get('root_cause') or payload.get('stance') or payload.get('summary') or ''}"
            _add_ev("debate_turn", ts, svc, txt, data, str(rec_path or "recording"), ev_ref)
        elif subj == "autosre.phase4.stage.v1":
            stage = str(payload.get("stage") or payload.get("stage_name") or data.get("stage") or "").strip()
            st = str(payload.get("status") or data.get("status") or "").strip()
            if not stage or stage.lower() in ("stage", "unknown") or not st or st.upper() == "UNKNOWN":
                skipped_stage_rows += 1
                continue
            shadow_stages[stage.lower()] = st.upper()
            txt = f"Shadow stage {stage}: {st}" + (f" ({payload.get('detail')})" if payload.get("detail") else "")
            _add_ev("shadow_stage", ts, svc, txt, data, str(rec_path or "recording"), ev_ref)
        elif subj == "autosre.phase34.completed.v1":
            p3_c = payload.get("phase_3") or {}
            p3_conf = p3_c.get("confidence") or payload.get("phase3_confidence") or {}
            if isinstance(p3_conf, dict) and p3_conf:
                score_breakdown = p3_conf
                if p3_conf.get("score") is not None and confidence is None:
                    confidence = float(p3_conf["score"])
            if p3_c.get("orchestrator_decision") or payload.get("tier"):
                tier = str(p3_c.get("orchestrator_decision") or payload.get("tier"))
            if payload.get("root_cause") or p3_c.get("root_cause"):
                debate_root_cause = str(payload.get("root_cause") or p3_c.get("root_cause"))
            _add_ev("audit_entry", ts, svc, f"{subj}: status={data.get('status') or payload.get('status') or 'OK'}", data, str(rec_path or "recording"), ev_ref)
        elif subj == "autosre.phase1.started.v1":
            if payload.get("target_service"):
                target_service = payload["target_service"]
            _add_ev("chaos_event", ts, target_service, f"Phase 1 detection/fault monitoring started on {target_service}", data, str(rec_path or "recording"), ev_ref)
        elif subj in ("autosre.phase1.completed.v1", "autosre.incident.ready.v1"):
            if payload.get("target_service"):
                target_service = payload["target_service"]
            _add_ev("incident", ts, target_service, f"{subj}: incident ready for {target_service} ({data.get('incident_id') or ''})", data, str(rec_path or "recording"), ev_ref)
        elif subj == "autosre.phase4.execution.v1":
            _add_ev("execution_step", ts, svc, f"Shadow execution event: {payload.get('status') or data.get('status') or 'SUCCESS'}", data, str(rec_path or "recording"), ev_ref)
        elif subj == "autosre.phase4.verification.v1":
            _add_ev("recovery_check", ts, svc, f"Shadow verification event: {payload.get('status') or data.get('status') or 'PASSED'}", data, str(rec_path or "recording"), ev_ref)
        else:
            _add_ev("audit_entry", ts, svc, f"{subj}: status={data.get('status') or payload.get('status') or 'OK'}", data, str(rec_path or "recording"), ev_ref)

    # Parse result row if present
    if res_row:
        rd = res_row.get("data") or {}
        p3 = rd.get("phase_3") or {}
        if p3.get("confidence_score") is not None:
            confidence = float(p3["confidence_score"])
        elif (rd.get("phase3_confidence") or {}).get("score") is not None:
            confidence = float(rd["phase3_confidence"]["score"])
        tier = p3.get("orchestrator_decision") or p3.get("confidence_tier") or (rd.get("phase3_confidence") or {}).get("band") or rd.get("tier") or tier
        if isinstance(p3.get("confidence"), dict) and not score_breakdown:
            score_breakdown = p3["confidence"]
        elif isinstance(rd.get("phase3_confidence"), dict) and not score_breakdown:
            score_breakdown = rd["phase3_confidence"]
        if rd.get("root_cause") or p3.get("root_cause") or (p3.get("winning_proposal") or {}).get("root_cause"):
            debate_root_cause = str(rd.get("root_cause") or p3.get("root_cause") or (p3.get("winning_proposal") or {}).get("root_cause"))
        if rd.get("incident_id") and not target_service and "_" in str(rd["incident_id"]):
            target_service = str(rd["incident_id"]).split("_")[0]

    # Parse action row if present
    if act_row:
        ad = act_row.get("data") or {}
        dec = ad.get("decision") or {}
        rec = ad.get("recovery") or {}
        if dec.get("decision"):
            policy_decision = str(dec["decision"])
        if dec.get("veto"):
            safety_veto = True
        if rec.get("mttr_seconds") is not None:
            mttr_seconds = float(rec["mttr_seconds"])
        if rec.get("status"):
            final_state = str(rec["status"])

    # Parse authoritative audit JSONL rows
    for idx, a in enumerate(audit_rows):
        et = str(a.get("event_type") or "")
        ts = a.get("timestamp")
        p = a.get("payload") or {}
        ref = f"{a.get('correlation_id') or run_id}:{idx}:{et}"
        src = str(audit_path or "audit")

        if not target_service and p.get("incident_id") and "_" in str(p["incident_id"]):
            cand_svc = str(p["incident_id"]).split("_")[0]
            if cand_svc != "order-service" or not target_service:
                target_service = cand_svc

        if et == "autosre.policy.decision.v1":
            policy_decision = str(p.get("decision") or policy_decision or "")
            if p.get("confidence") is not None:
                confidence = float(p["confidence"])
            if p.get("tier"):
                tier = str(p["tier"])
            if p.get("veto"):
                safety_veto = True
            for step in p.get("plan") or []:
                if isinstance(step, dict) and step.get("target") and step.get("target") != "unknown":
                    target_service = step["target"]
                if isinstance(step, dict) and step.get("fault_name"):
                    fault_type = step["fault_name"]
            reasons = "; ".join(str(r) for r in (p.get("reasons") or []))
            _add_ev("policy_decision", ts, target_service, f"Policy {policy_decision}: {reasons}", a, src, ref)
            if safety_veto:
                final_state = final_state or "BLOCKED"
        elif et == "autosre.action.approved.v1":
            _add_ev("audit_entry", ts, target_service, f"Action {a.get('action_id')} approved by {p.get('operator', 'operator')}", a, src, ref)
        elif et == "autosre.action.rejected.v1":
            final_state = "REJECTED"
            _add_ev("audit_entry", ts, target_service, f"Action {a.get('action_id')} rejected", a, src, ref)
        elif et == "autosre.execution.live.v1":
            steps = p.get("steps") or p.get("results") or []
            if isinstance(steps, list) and steps:
                for s_idx, s in enumerate(steps):
                    if not isinstance(s, dict):
                        continue
                    s_txt = f"Live step {s_idx+1}: {s.get('type') or s.get('action')}({s.get('target')}) -> {s.get('status')}"
                    _add_ev("execution_step", ts, s.get("target") or target_service, s_txt, s, src, f"{ref}:step{s_idx}")
            else:
                _add_ev("execution_step", ts, target_service, f"Live execution status={p.get('status')}", a, src, ref)
        elif et in ("autosre.recovery.verified.v1", "autosre.recovery.failed.v1"):
            if p.get("mttr_seconds") is not None:
                mttr_seconds = float(p["mttr_seconds"])
            final_state = "VERIFIED" if "verified" in et else "FAILED"
            _add_ev(
                "recovery_check",
                ts,
                target_service,
                f"Recovery {final_state} (MTTR={mttr_seconds}s)",
                a,
                src,
                ref,
            )
            before_m = p.get("before") or {}
            after_m = p.get("after") or {}
            if before_m.get("actuator_health") or after_m.get("actuator_health"):
                _add_ev(
                    "health_change",
                    ts,
                    target_service,
                    f"{target_service} actuator_health {before_m.get('actuator_health')} -> {after_m.get('actuator_health')}",
                    {"before": before_m.get("actuator_health"), "after": after_m.get("actuator_health")},
                    src,
                    f"{ref}:health",
                )
            for phase_lbl, m_dict in (("before", before_m), ("after", after_m)):
                if isinstance(m_dict, dict):
                    for mk, mv in m_dict.items():
                        if isinstance(mv, (int, float)) and not isinstance(mv, bool):
                            _add_ev(
                                "metric_sample",
                                ts,
                                target_service,
                                f"{target_service} {phase_lbl} {mk}={mv}",
                                {"phase": phase_lbl, "metric": mk, "value": mv},
                                src,
                                f"{ref}:m:{phase_lbl}:{mk}",
                            )
        else:
            _add_ev("audit_entry", ts, target_service, f"{et}: {json.dumps(p, default=str)[:140]}", a, src, ref)

    # Enrich with matching processed_incidents.json log templates / samples if available
    if target_service and target_service != "not recorded":
        for inc_path in (
            PROJECT_ROOT / "laptop1" / "frontend_data" / "processed_incidents.json",
            PROJECT_ROOT / "laptop1" / "data" / "processed_incidents.json",
        ):
            if not inc_path.is_file():
                continue
            try:
                raw_inc = json.loads(inc_path.read_text(encoding="utf-8"))
                inc_items = raw_inc if isinstance(raw_inc, list) else (raw_inc.get("incidents") or raw_inc.get("data") or [])
                matched_inc = next(
                    (
                        it for it in inc_items
                        if isinstance(it, dict)
                        and ((it.get("incident_event") or {}).get("target_service") == target_service or it.get("targetService") == target_service)
                    ),
                    None,
                )
                if matched_inc:
                    telem = matched_inc.get("telemetry_evidence") or {}
                    logs = telem.get("log_samples") or telem.get("logs") or telem.get("log_clusters") or []
                    for l_idx, lg in enumerate(logs[:3]):
                        lg_txt = json.dumps(lg, default=str)[:200] if isinstance(lg, dict) else str(lg)[:200]
                        _add_ev("log_line", matched_inc.get("latest_ts"), target_service, f"Log sample: {lg_txt}", lg, str(inc_path), f"{run_id}:log:{l_idx}")
                    break
            except Exception:
                pass

    # Derive single canonical shadow_verdict from the 8 stage events
    if any(v in ("FAILED", "ATTESTATION_FAILED", "VERIFICATION_FAILED", "ERROR") for v in shadow_stages.values()):
        shadow_verdict = "FAILED"
    elif shadow_stages.get("fault_setup") == "NOT_RUN" or shadow_stages.get("verification") in ("NOT_APPLICABLE", "NOT_RUN"):
        shadow_verdict = "NOT_APPLICABLE"
    elif shadow_stages.get("verification") in ("PASSED", "VERIFIED", "SUCCESS") and shadow_stages.get("fault_setup") in ("INJECTED", "RUN", "PASSED", "SUCCESS"):
        shadow_verdict = "PASSED"
    elif shadow_stages:
        shadow_verdict = "NOT_APPLICABLE"
    else:
        shadow_verdict = "NOT_RUN"

    is_golden = bool(rec_path and "golden" in rec_path.parts)
    mode = "replay" if (is_golden or any(a.get("replayed") for a in audit_rows)) else "live"
    if not final_state:
        final_state = "BLOCKED" if safety_veto else (policy_decision or "UNKNOWN")

    outcome_class = classify_outcome(final_state, policy_decision, safety_veto)
    started_at = min(timestamps) if timestamps else None
    ended_at = max(timestamps) if timestamps else None
    sources = [redact_text(str(p)) for p in (rec_path, audit_path) if p is not None]

    content_sig = json.dumps(
        {
            "run_id": run_id,
            "final_state": final_state,
            "mttr": mttr_seconds,
            "ev_ids": [e["evidence_id"] for e in evidence],
        },
        sort_keys=True,
    )
    content_hash = hashlib.sha1(content_sig.encode("utf-8")).hexdigest()[:16]

    run_dict = {
        "run_id": run_id,
        "correlation_id": corr_id,
        "scenario_id": scenario_id,
        "scenario_title": sc_meta.get("name") or scenario_id,
        "mode": mode,
        "started_at": started_at,
        "ended_at": ended_at,
        "final_state": final_state,
        "outcome_class": outcome_class,
        "target_service": target_service,
        "fault_type": fault_type,
        "mttr_seconds": mttr_seconds,
        "confidence": confidence,
        "tier": tier,
        "policy_decision": policy_decision,
        "safety_veto": safety_veto,
        "shadow_verdict": shadow_verdict,
        "score_breakdown_json": json.dumps(score_breakdown) if score_breakdown else None,
        "debate_root_cause": debate_root_cause,
        "source_paths": sources,
        "content_hash": content_hash,
    }
    return run_dict, evidence


def ingest_single_run(
    store: KnowledgeStore,
    run_id: str,
    rec_rows: List[Dict[str, Any]],
    audit_rows: List[Dict[str, Any]],
    rec_path: Optional[Path] = None,
    audit_path: Optional[Path] = None,
) -> bool:
    """Ingest or update one run atomically. Returns True if written, False if unchanged."""
    run_dict, ev_list = _build_evidence_from_recording_and_audit(run_id, rec_rows, audit_rows, rec_path, audit_path)
    existing = store.get_run(run_id)
    if existing and existing.get("content_hash") == run_dict["content_hash"]:
        return False

    conn = store.connect()
    try:
        with conn:
            store._upsert_run_conn(conn, run_dict)
            for ev in ev_list:
                store.upsert_evidence(ev, conn=conn)
            build_timeline_and_pages(store, run_dict, ev_list, conn=conn)
        return True
    finally:
        conn.close()


def backfill_all(store: KnowledgeStore, index_embeddings: bool = False) -> Dict[str, Any]:
    """Idempotent backfill of all recordings, audit logs, and golden replays."""
    t0 = time.perf_counter()
    skipped: List[Dict[str, str]] = []
    ingested_runs = 0
    unchanged_runs = 0

    # Index audit files by correlation_id and run_id
    audit_by_corr: Dict[str, Tuple[Path, List[Dict[str, Any]]]] = {}
    audit_dir = PROJECT_ROOT / "runtime" / "audit"
    if audit_dir.is_dir():
        for ap in sorted(audit_dir.glob("corr_*.jsonl")):
            rows = _parse_jsonl(ap, skipped)
            if rows:
                cid = str(rows[0].get("correlation_id") or ap.stem)
                audit_by_corr[cid] = (ap, rows)

    seen_corrs: set[str] = set()

    # 1. Demo recordings + golden replays
    rec_files: List[Path] = []
    rec_dir = PROJECT_ROOT / "demo" / "recordings"
    if rec_dir.is_dir():
        rec_files.extend(sorted(rec_dir.glob("*.jsonl")))
        golden_dir = rec_dir / "golden"
        if golden_dir.is_dir():
            rec_files.extend(sorted(golden_dir.glob("*.jsonl")))

    for rp in rec_files:
        rec_rows = _parse_jsonl(rp, skipped)
        if not rec_rows:
            continue
        meta = next((r for r in rec_rows if r.get("type") == "meta"), {})
        is_golden = "golden" in rp.parts
        run_id = f"golden-{rp.stem}" if is_golden else str(meta.get("source_run_id") or rp.stem)
        cid = str(meta.get("correlation_id") or "")
        ap, a_rows = (None, [])
        if cid and cid in audit_by_corr and not is_golden:
            ap, a_rows = audit_by_corr[cid]
            seen_corrs.add(cid)

        if ingest_single_run(store, run_id, rec_rows, a_rows, rec_path=rp, audit_path=ap):
            ingested_runs += 1
        else:
            unchanged_runs += 1

    # 2. Remaining audit files without a recording
    for cid, (ap, a_rows) in audit_by_corr.items():
        if cid in seen_corrs:
            continue
        run_id = str(a_rows[0].get("run_id") or cid)
        if ingest_single_run(store, run_id, [], a_rows, rec_path=None, audit_path=ap):
            ingested_runs += 1
        else:
            unchanged_runs += 1

    refresh_global_pages(store)
    embedded_rows = 0
    if index_embeddings:
        from server.knowledge.embed import EmbeddingEngine, index_store_embeddings

        eng = EmbeddingEngine()
        if eng.ensure_loaded():
            embedded_rows = index_store_embeddings(store, eng)

    elapsed_s = round(time.perf_counter() - t0, 3)

    report = {
        "ran_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "ingested_runs": ingested_runs,
        "unchanged_runs": unchanged_runs,
        "skipped_records": skipped,
        "embedded_rows": embedded_rows,
        "elapsed_seconds": elapsed_s,
        "counts": store.counts(),
    }
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description="Auto-SRE Knowledge Engine Ingestor")
    parser.add_argument("--backfill", action="store_true", help="Ingest all recordings and audit trails")
    parser.add_argument("--embed", action="store_true", help="Index embeddings for all pages and evidence")
    args = parser.parse_args()
    store = KnowledgeStore()
    if args.backfill:
        res = backfill_all(store, index_embeddings=args.embed)
        print(json.dumps(res, indent=2))
        return 0
    print("Specify --backfill")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
