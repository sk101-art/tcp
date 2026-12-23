"""Persistent audit trail for WP4 policy decisions, approvals, executions, and recovery."""
from __future__ import annotations

import json
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional


PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_AUDIT_DIR = PROJECT_ROOT / "runtime" / "audit"


class RemediationAuditStore:
    """Thread-safe JSONL audit store keyed by correlation_id and action_id."""

    def __init__(self, audit_dir: Optional[Path] = None) -> None:
        self.audit_dir = Path(audit_dir) if audit_dir else DEFAULT_AUDIT_DIR
        self.audit_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._entries: List[Dict[str, Any]] = []

    def record(
        self,
        *,
        event_type: str,
        correlation_id: Optional[str],
        action_id: Optional[str],
        payload: Dict[str, Any],
        run_id: Optional[str] = None,
        replayed: bool = False,
    ) -> Dict[str, Any]:
        entry = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "event_type": event_type,
            "run_id": run_id,
            "correlation_id": correlation_id,
            "action_id": action_id,
            "replayed": bool(replayed),
            "payload": payload,
        }
        with self._lock:
            self._entries.append(entry)
            key = correlation_id or run_id or "global"
            safe_key = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in key)
            path = self.audit_dir / f"{safe_key}.jsonl"
            with path.open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(entry, ensure_ascii=False) + "\n")
        return entry

    def get_by_correlation(self, correlation_id: str) -> List[Dict[str, Any]]:
        with self._lock:
            mem = [e for e in self._entries if e.get("correlation_id") == correlation_id]
        if mem:
            return list(mem)
        safe_key = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in correlation_id)
        path = self.audit_dir / f"{safe_key}.jsonl"
        if not path.is_file():
            return []
        entries: List[Dict[str, Any]] = []
        with path.open("r", encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line:
                    try:
                        entries.append(json.loads(line))
                    except json.JSONDecodeError:
                        continue
        return entries

    def get_all_recent(self, limit: int = 200) -> List[Dict[str, Any]]:
        """Return recent audit entries across all correlation files, newest first."""
        entries: List[Dict[str, Any]] = []
        if self.audit_dir.is_dir():
            for path in self.audit_dir.glob("*.jsonl"):
                try:
                    with path.open("r", encoding="utf-8") as fh:
                        for line in fh:
                            line = line.strip()
                            if line:
                                try:
                                    entries.append(json.loads(line))
                                except json.JSONDecodeError:
                                    continue
                except OSError:
                    continue
        if not entries:
            with self._lock:
                entries = list(self._entries)
        entries.sort(key=lambda e: str(e.get("timestamp") or ""), reverse=True)
        return entries[: max(1, limit)]


async def publish_envelope(publisher: Any, subject: str, envelope: Any) -> None:
    """Publish an EventEnvelope via NatsTransportClient or test publisher."""
    if publisher is None:
        return
    if hasattr(publisher, "js"):
        await publisher.publish_event(
            event_id=envelope.event_id,
            payload_bytes=envelope.to_canonical_json(),
            subject=subject,
        )
        return
    await publisher.publish_event(subject, envelope.to_dict())
