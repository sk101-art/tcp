"""Authoritative Laptop 1 Engine Run Registry & Provenance Tracking.

Maintains durable run registry in runtime/engine/run_registry.json to track
authoritative autonomous engine run cycles.
"""
from __future__ import annotations

import json
import logging
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional

PROJECT_ROOT = Path(__file__).resolve().parent.parent
REGISTRY_FILE = PROJECT_ROOT / "runtime" / "engine" / "run_registry.json"

logger = logging.getLogger("run_registry")


def _atomic_write_json(file_path: Path, data: Dict[str, Any]) -> None:
    file_path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = file_path.with_suffix(f".tmp_{uuid.uuid4().hex}")
    import time
    try:
        with open(temp_path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, sort_keys=True)
        for attempt in range(20):
            try:
                temp_path.replace(file_path)
                return
            except (PermissionError, OSError):
                if attempt == 19:
                    raise
                time.sleep(0.05)
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass


class RunRegistry:
    """Manages authoritative engine run provenance registry."""

    def __init__(self, registry_file: Path | str = REGISTRY_FILE) -> None:
        self.registry_file = Path(registry_file)
        self.registry_file.parent.mkdir(parents=True, exist_ok=True)

    def _load(self) -> Dict[str, Any]:
        if self.registry_file.exists():
            try:
                with open(self.registry_file, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    if isinstance(data, dict) and "runs" in data:
                        return data
            except Exception as ex:
                logger.warning(f"Error loading run registry from {self.registry_file}: {ex}")
        return {"version": "1.0", "runs": {}}

    def register_run(
        self,
        correlation_id: str,
        incident_id: str,
        root_event_id: Optional[str] = None,
        origin: str = "laptop1_engine",
        environment: str = "runtime",
        created_at: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Register a new authoritative engine run cycle."""
        data = self._load()
        now_iso = created_at or datetime.now(timezone.utc).isoformat()
        entry = {
            "root_event_id": root_event_id,
            "correlation_id": correlation_id,
            "incident_id": incident_id,
            "origin": origin,
            "environment": environment,
            "created_at": now_iso,
            "terminal_status": "RUNNING",
            "terminal_event_id": None,
        }
        data["runs"][correlation_id] = entry
        _atomic_write_json(self.registry_file, data)
        logger.info(f"Registered authoritative run correlation '{correlation_id}' for incident '{incident_id}'")
        return entry

    def update_terminal_status(
        self,
        correlation_id: str,
        terminal_status: str,
        terminal_event_id: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        """Update terminal status ('COMPLETED'/'FAILED') of a registered run."""
        data = self._load()
        if correlation_id not in data.get("runs", {}):
            logger.warning(f"Cannot update terminal status: Correlation '{correlation_id}' not found in registry")
            return None

        entry = data["runs"][correlation_id]
        entry["terminal_status"] = terminal_status
        if terminal_event_id:
            entry["terminal_event_id"] = terminal_event_id
        entry["updated_at"] = datetime.now(timezone.utc).isoformat()

        _atomic_write_json(self.registry_file, data)
        logger.info(f"Updated run registry correlation '{correlation_id}' terminal_status -> {terminal_status}")
        return entry

    def is_registered_run(self, correlation_id: str) -> bool:
        """Check if correlation_id is admitted by the authoritative run registry."""
        if not correlation_id:
            return False
        data = self._load()
        return correlation_id in data.get("runs", {})

    def get_run(self, correlation_id: str) -> Optional[Dict[str, Any]]:
        """Fetch metadata for a registered run."""
        data = self._load()
        return data.get("runs", {}).get(correlation_id)
