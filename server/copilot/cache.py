"""Short-TTL answer cache for Copilot queries."""
from __future__ import annotations

import re
import time
from dataclasses import dataclass
from typing import Any, Dict, Optional, Tuple


@dataclass
class _CacheEntry:
    value: Dict[str, Any]
    expires_at: float


def normalize_question(question: str) -> str:
    return re.sub(r"\s+", " ", (question or "").strip().lower())


class CopilotAnswerCache:
    """In-memory cache keyed by (normalized_question, context_version) with 60s TTL."""

    def __init__(self, ttl_seconds: float = 60.0) -> None:
        self.ttl_seconds = float(ttl_seconds)
        self._entries: Dict[Tuple[str, str], _CacheEntry] = {}

    def get(self, question: str, context_version: str, now: Optional[float] = None) -> Optional[Dict[str, Any]]:
        key = (normalize_question(question), context_version)
        entry = self._entries.get(key)
        if not entry:
            return None
        now_ts = time.monotonic() if now is None else now
        if now_ts >= entry.expires_at:
            self._entries.pop(key, None)
            return None
        return dict(entry.value)

    def set(
        self,
        question: str,
        context_version: str,
        value: Dict[str, Any],
        now: Optional[float] = None,
    ) -> None:
        now_ts = time.monotonic() if now is None else now
        key = (normalize_question(question), context_version)
        self._entries[key] = _CacheEntry(value=dict(value), expires_at=now_ts + self.ttl_seconds)
        # Prune expired entries opportunistically
        expired = [k for k, v in self._entries.items() if now_ts >= v.expires_at]
        for k in expired:
            self._entries.pop(k, None)
