"""Per-provider circuit breaker for Copilot LLM providers."""
from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Dict, Optional, Tuple


@dataclass
class _CircuitState:
    status: str = "closed"  # closed | open | disabled
    reason: Optional[str] = None
    open_until: float = 0.0
    backoff_seconds: float = 0.0


class CircuitBreaker:
    """Tracks 429/5xx backoff and 401/403 permanent disablement per provider."""

    INITIAL_BACKOFF_S = 30.0
    MAX_BACKOFF_S = 600.0

    def __init__(self) -> None:
        self._states: Dict[str, _CircuitState] = {}

    def _get(self, provider: str) -> _CircuitState:
        if provider not in self._states:
            self._states[provider] = _CircuitState()
        return self._states[provider]

    def is_available(self, provider: str, now: Optional[float] = None) -> Tuple[bool, Optional[str]]:
        st = self._get(provider)
        if st.status == "disabled":
            return False, st.reason or f"{provider}: disabled"
        now_ts = time.monotonic() if now is None else now
        if st.status == "open":
            if now_ts < st.open_until:
                rem = int(max(1, st.open_until - now_ts))
                return False, st.reason or f"{provider} cooling down ({rem}s remaining)"
            st.status = "closed"
            st.reason = None
        return True, None

    def record_success(self, provider: str) -> None:
        st = self._get(provider)
        if st.status != "disabled":
            st.status = "closed"
            st.reason = None
            st.open_until = 0.0
            st.backoff_seconds = 0.0

    def record_failure(
        self,
        provider: str,
        status_code: Optional[int] = None,
        retry_after_seconds: Optional[float] = None,
        reason: Optional[str] = None,
        now: Optional[float] = None,
    ) -> None:
        st = self._get(provider)
        now_ts = time.monotonic() if now is None else now

        if status_code in (401, 402, 403, 404):
            st.status = "disabled"
            default_msg = (
                f"{provider}: model not found (HTTP 404)"
                if status_code == 404
                else f"{provider}: authentication/credits error (HTTP {status_code})"
            )
            st.reason = reason or default_msg
            st.open_until = 0.0
            return

        if status_code == 429 or (status_code is not None and status_code >= 500) or status_code is None:
            if retry_after_seconds is not None and retry_after_seconds > 0:
                wait_s = min(float(retry_after_seconds), self.MAX_BACKOFF_S)
            else:
                wait_s = (
                    self.INITIAL_BACKOFF_S
                    if st.backoff_seconds <= 0
                    else min(st.backoff_seconds * 2.0, self.MAX_BACKOFF_S)
                )
            st.backoff_seconds = wait_s
            st.status = "open"
            st.open_until = now_ts + wait_s
            label = "rate-limited" if status_code == 429 else f"error ({status_code or 'timeout'})"
            st.reason = reason or f"{provider} {label}; cooling down {int(wait_s)}s"

    def get_status(self, provider: str, now: Optional[float] = None) -> Dict[str, object]:
        st = self._get(provider)
        now_ts = time.monotonic() if now is None else now
        if st.status == "open" and now_ts >= st.open_until:
            st.status = "closed"
            st.reason = None
        if st.status == "disabled":
            return {"state": "disabled", "reason": st.reason}
        if st.status == "open":
            rem = int(max(1, st.open_until - now_ts))
            return {"state": "cooling_down", "cooldown_seconds": rem, "reason": st.reason}
        return {"state": "enabled", "reason": None}
