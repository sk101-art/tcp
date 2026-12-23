"""WP8 Replay Manager: save live correlation recordings and replay golden runs offline."""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_RECORDINGS_DIR = PROJECT_ROOT / "demo" / "recordings"
DEFAULT_GOLDEN_DIR = DEFAULT_RECORDINGS_DIR / "golden"

_SENSITIVE_PATH_RE = re.compile(
    r"(?:[A-Za-z]:(?:\\\\|\\|/)Users(?:\\\\|\\|/)[^\\\"'/\s]+(?:(?:\\\\|\\|/)Downloads(?:\\\\|\\|/)[^\\\"'/\s]+)?|/(?:home|Users)/[^/'\"\s]+)",
    re.IGNORECASE,
)


def sanitize_recording_data(obj: Any) -> Any:
    """Recursively redact local machine user paths from recording frames before persisting."""
    if isinstance(obj, str):
        return _SENSITIVE_PATH_RE.sub("<LOCAL_REPO>", obj)
    if isinstance(obj, list):
        return [sanitize_recording_data(item) for item in obj]
    if isinstance(obj, dict):
        return {k: sanitize_recording_data(v) for k, v in obj.items()}
    return obj


def _parse_ts_ms(ts_str: Optional[str]) -> Optional[float]:
    if not ts_str:
        return None
    try:
        dt = datetime.fromisoformat(str(ts_str).replace("Z", "+00:00"))
        return dt.timestamp() * 1000.0
    except Exception:
        return None


def save_run_recording(
    *,
    events: List[Dict[str, Any]],
    scenario_id: str,
    run_id: str,
    correlation_id: Optional[str] = None,
    result: Optional[Dict[str, Any]] = None,
    action: Optional[Dict[str, Any]] = None,
    recordings_dir: Optional[Path] = None,
) -> Path:
    """Save all events for a run with relative offset_ms timestamps to demo/recordings/<scenario>-<date>.jsonl."""
    out_dir = Path(recordings_dir) if recordings_dir else DEFAULT_RECORDINGS_DIR
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    safe_scen = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in scenario_id)
    out_path = out_dir / f"{safe_scen}-{stamp}.jsonl"

    write_recording_file(
        out_path=out_path,
        events=events,
        scenario_id=scenario_id,
        run_id=run_id,
        correlation_id=correlation_id,
        result=result,
        action=action,
    )
    return out_path


def write_recording_file(
    *,
    out_path: Path,
    events: List[Dict[str, Any]],
    scenario_id: str,
    run_id: str,
    correlation_id: Optional[str] = None,
    result: Optional[Dict[str, Any]] = None,
    action: Optional[Dict[str, Any]] = None,
) -> None:
    """Write a recording JSONL file with relative offset_ms timestamps."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    filtered = [
        ev for ev in events
        if not correlation_id or not ev.get("correlation_id") or ev.get("correlation_id") == correlation_id
    ]
    base_ms: Optional[float] = None
    for ev in filtered:
        ts_ms = _parse_ts_ms(ev.get("timestamp"))
        if ts_ms is not None:
            base_ms = ts_ms
            break

    lines: List[str] = []
    meta_frame = {
        "type": "meta",
        "offset_ms": 0,
        "scenario_id": scenario_id,
        "source_run_id": run_id,
        "correlation_id": correlation_id,
        "recorded_at": datetime.now(timezone.utc).isoformat(),
    }
    lines.append(json.dumps(meta_frame, ensure_ascii=False))

    last_offset = 0
    for ev in filtered:
        ts_ms = _parse_ts_ms(ev.get("timestamp"))
        if ts_ms is not None and base_ms is not None:
            offset_ms = max(last_offset, int(round(ts_ms - base_ms)))
        else:
            offset_ms = last_offset
        last_offset = offset_ms
        frame = {
            "type": "event",
            "offset_ms": offset_ms,
            "subject": ev.get("subject"),
            "data": sanitize_recording_data(ev),
        }
        lines.append(json.dumps(frame, ensure_ascii=False))

    if result is not None:
        lines.append(
            json.dumps(
                {"type": "result", "offset_ms": last_offset, "data": sanitize_recording_data(result)},
                ensure_ascii=False,
            )
        )
    if action is not None:
        lines.append(
            json.dumps(
                {"type": "action", "offset_ms": last_offset, "data": sanitize_recording_data(action)},
                ensure_ascii=False,
            )
        )

    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def promote_run_to_golden(
    run_dir: Path,
    scenario_id: str,
    *,
    golden_dir: Optional[Path] = None,
    action: Optional[Dict[str, Any]] = None,
) -> Path:
    """Promote an existing runtime/runs/<run_id> directory to demo/recordings/golden/<scenario_id>.jsonl."""
    g_dir = Path(golden_dir) if golden_dir else DEFAULT_GOLDEN_DIR
    events: List[Dict[str, Any]] = []
    ev_file = run_dir / "events.jsonl"
    if ev_file.is_file():
        for line in ev_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line:
                events.append(json.loads(line))
    meta_file = run_dir / "metadata.json"
    meta = json.loads(meta_file.read_text(encoding="utf-8")) if meta_file.is_file() else {}
    res_file = run_dir / "result.json"
    result = json.loads(res_file.read_text(encoding="utf-8")) if res_file.is_file() else None
    corr_id = next((e.get("correlation_id") for e in events if e.get("correlation_id")), None)
    out_path = g_dir / f"{scenario_id}.jsonl"
    write_recording_file(
        out_path=out_path,
        events=events,
        scenario_id=scenario_id,
        run_id=str(meta.get("run_id") or run_dir.name),
        correlation_id=corr_id,
        result=result,
        action=action,
    )
    return out_path


def resolve_recording_path(
    scenario_id: str,
    *,
    golden_dir: Optional[Path] = None,
    recordings_dir: Optional[Path] = None,
) -> Path:
    """Find golden recording for scenario_id, or latest saved recording matching scenario_id."""
    g_dir = Path(golden_dir) if golden_dir else DEFAULT_GOLDEN_DIR
    r_dir = Path(recordings_dir) if recordings_dir else DEFAULT_RECORDINGS_DIR
    golden_candidate = g_dir / f"{scenario_id}.jsonl"
    if golden_candidate.is_file():
        return golden_candidate
    if r_dir.is_dir():
        matches = sorted(r_dir.glob(f"{scenario_id}-*.jsonl"), reverse=True)
        if matches:
            return matches[0]
    raise FileNotFoundError(f"No golden or saved recording found for scenario '{scenario_id}'")


def load_recording_frames(path: Path) -> List[Dict[str, Any]]:
    """Load JSONL frames from a recording file."""
    frames: List[Dict[str, Any]] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line:
            frames.append(json.loads(line))
    return frames


def list_recordings(
    *,
    golden_dir: Optional[Path] = None,
    recordings_dir: Optional[Path] = None,
) -> Dict[str, List[Dict[str, Any]]]:
    """List available golden and saved recordings."""
    g_dir = Path(golden_dir) if golden_dir else DEFAULT_GOLDEN_DIR
    r_dir = Path(recordings_dir) if recordings_dir else DEFAULT_RECORDINGS_DIR
    golden = []
    if g_dir.is_dir():
        for p in sorted(g_dir.glob("*.jsonl")):
            golden.append({"id": p.stem, "path": str(p.relative_to(PROJECT_ROOT)), "golden": True})
    saved = []
    if r_dir.is_dir():
        for p in sorted(r_dir.glob("*.jsonl"), reverse=True)[:20]:
            saved.append({"id": p.stem, "path": str(p.relative_to(PROJECT_ROOT)), "golden": False})
    return {"golden": golden, "saved": saved}
