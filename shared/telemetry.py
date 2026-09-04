"""Telemetry and Secret Sanitization Utility for Laptop 1 and Laptop 2."""
from __future__ import annotations

import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Sensitive pattern matching for secret sanitization
SECRET_KEY_RE = re.compile(r"(?i)(bearer|token|password|secret|pwd|auth_key|private_key|api_key)\s*[:=]\s*['\"]?([^\s'\";,]+)['\"]?")
PRIVATE_KEY_RE = re.compile(r"-----BEGIN\s+(?:RSA|EC|OPENSSH|DSA|PRIVATE)\s+KEY-----[\s\S]+?-----END\s+(?:RSA|EC|OPENSSH|DSA|PRIVATE)\s+KEY-----")

SENSITIVE_KEYS = {
    "password", "pass", "pwd", "secret", "token", "auth_token", "access_token",
    "bearer_token", "private_key", "api_key", "credentials", "auth_header", "authorization"
}


def sanitize_value(val: Any) -> Any:
    """Recursively sanitize dictionary or string values to strip sensitive secrets."""
    if isinstance(val, dict):
        sanitized = {}
        for k, v in val.items():
            if str(k).lower() in SENSITIVE_KEYS:
                sanitized[k] = "[REDACTED]"
            else:
                sanitized[k] = sanitize_value(v)
        return sanitized
    elif isinstance(val, list):
        return [sanitize_value(item) for item in val]
    elif isinstance(val, str):
        cleaned = PRIVATE_KEY_RE.sub("[REDACTED_PRIVATE_KEY]", val)
        cleaned = SECRET_KEY_RE.sub(r"\1: [REDACTED]", cleaned)
        return cleaned
    return val


class TelemetryLogger:
    """Structured JSON logger writing logs to console, local disk log, and optional telemetry stream."""

    def __init__(self, log_file: Path | str = "runtime/laptop1_telemetry.jsonl"):
        self.log_file = Path(log_file)
        self.log_file.parent.mkdir(parents=True, exist_ok=True)

    def log(
        self,
        level: str,
        message: str,
        correlation_id: str | None = None,
        incident_id: str | None = None,
        phase: str | None = None,
        component: str | None = None,
        extra: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        timestamp = datetime.now(timezone.utc).isoformat()
        log_entry = {
            "timestamp": timestamp,
            "level": level.upper(),
            "message": sanitize_value(message),
            "correlation_id": correlation_id,
            "incident_id": incident_id,
            "phase": phase,
            "component": component or "laptop1",
        }
        if extra:
            log_entry["extra"] = sanitize_value(extra)

        log_json = json.dumps(log_entry)
        print(log_json, file=sys.stderr if level.upper() in ("ERROR", "FATAL") else sys.stdout)

        try:
            with open(self.log_file, "a", encoding="utf-8") as f:
                f.write(log_json + "\n")
        except Exception:
            pass

        return log_entry


def create_metric_record(
    metric_name: str,
    value: float | int,
    unit: str,
    correlation_id: str | None = None,
    incident_id: str | None = None,
    phase: str | None = None,
    component: str = "laptop1",
    tags: dict[str, Any] | None = None,
) -> dict[str, Any]:
    return {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "metric_name": metric_name,
        "value": value,
        "unit": unit,
        "correlation_id": correlation_id,
        "incident_id": incident_id,
        "phase": phase,
        "component": component,
        "tags": sanitize_value(tags or {}),
    }
