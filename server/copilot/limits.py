"""Per-provider RPM, TPM, and persistent daily budget enforcement."""
from __future__ import annotations

import json
import os
import time
from collections import deque
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Deque, Dict, Optional, Tuple
from zoneinfo import ZoneInfo

import yaml

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_LIMITS_PATH = PROJECT_ROOT / "config" / "llm_limits.yaml"
DEFAULT_USAGE_PATH = PROJECT_ROOT / "runtime" / "copilot" / "usage.json"


@dataclass
class ProviderLimits:
    rpm: int
    rpd: int
    tpm: int
    max_concurrency: int
    reset_timezone: str
    default_model: str


def _default_limits() -> Dict[str, ProviderLimits]:
    return {
        "gemini": ProviderLimits(rpm=5, rpd=100, tpm=125000, max_concurrency=1, reset_timezone="America/Los_Angeles", default_model="gemini-3.5-flash-lite"),
        "gemini_backup": ProviderLimits(rpm=5, rpd=100, tpm=125000, max_concurrency=1, reset_timezone="America/Los_Angeles", default_model="gemini-2.5-flash-lite"),
        "ollama": ProviderLimits(rpm=0, rpd=0, tpm=0, max_concurrency=1, reset_timezone="UTC", default_model="qwen2.5:3b"),
    }


def load_limits_config(path: Optional[Path] = None) -> Dict[str, ProviderLimits]:
    limits = _default_limits()
    cfg_path = path or DEFAULT_LIMITS_PATH
    if cfg_path.is_file():
        with open(cfg_path, "r", encoding="utf-8") as f:
            raw = yaml.safe_load(f) or {}
        for name, cfg in (raw.get("providers") or {}).items():
            if not isinstance(cfg, dict):
                continue
            base = limits.get(name, ProviderLimits(5, 100, 50000, 1, "UTC", ""))
            limits[name] = ProviderLimits(
                rpm=int(cfg.get("rpm", base.rpm)),
                rpd=int(cfg.get("rpd", base.rpd)),
                tpm=int(cfg.get("tpm", base.tpm)),
                max_concurrency=int(cfg.get("max_concurrency", base.max_concurrency)),
                reset_timezone=str(cfg.get("reset_timezone", base.reset_timezone)),
                default_model=str(cfg.get("default_model", base.default_model)),
            )

    # Allow env overrides (e.g. COPILOT_GEMINI_RPM, COPILOT_GEMINI_RPD, COPILOT_GEMINI_TPM)
    for name, lim in limits.items():
        prefix = f"COPILOT_{name.upper()}_"
        for field_name in ("rpm", "rpd", "tpm"):
            raw_val = os.environ.get(prefix + field_name.upper(), "").strip()
            if raw_val.isdigit():
                setattr(lim, field_name, int(raw_val))
    return limits


class ProviderBudgetManager:
    """Enforces RPM token-bucket, sliding 60s TPM, and persistent daily RPD budgets."""

    def __init__(
        self,
        limits_path: Optional[Path] = None,
        usage_path: Optional[Path] = None,
    ) -> None:
        self.limits = load_limits_config(limits_path)
        self.usage_path = usage_path or DEFAULT_USAGE_PATH
        self._tokens: Dict[str, float] = {}
        self._last_refill: Dict[str, float] = {}
        self._rpm_window: Dict[str, Deque[float]] = {}
        self._tpm_window: Dict[str, Deque[Tuple[float, int]]] = {}
        self._daily: Dict[str, Dict[str, Any]] = {}
        self._load_usage()

    def _current_day_key(self, tz_name: str, now_dt: Optional[datetime] = None) -> str:
        dt = now_dt or datetime.now(timezone.utc)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        try:
            tz = ZoneInfo(tz_name)
        except Exception:
            tz = timezone.utc
        return dt.astimezone(tz).strftime("%Y-%m-%d")

    def _load_usage(self) -> None:
        if not self.usage_path.is_file():
            return
        try:
            with open(self.usage_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict):
                self._daily = data.get("daily", {}) if isinstance(data.get("daily"), dict) else {}
        except Exception:
            self._daily = {}

    def _save_usage(self) -> None:
        self.usage_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.usage_path.with_suffix(".tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump({"daily": self._daily}, f, indent=2)
        tmp.replace(self.usage_path)

    def _ensure_day(self, provider: str, now_dt: Optional[datetime] = None) -> Dict[str, Any]:
        lim = self.limits.get(provider) or ProviderLimits(0, 0, 0, 1, "UTC", "")
        day_key = self._current_day_key(lim.reset_timezone, now_dt=now_dt)
        entry = self._daily.get(provider)
        if not isinstance(entry, dict) or entry.get("day") != day_key:
            entry = {"day": day_key, "requests": 0, "tokens": 0}
            self._daily[provider] = entry
            self._save_usage()
        return entry

    def _refill_bucket(self, provider: str, now_mono: float) -> float:
        lim = self.limits.get(provider)
        if not lim or lim.rpm <= 0:
            return 1.0
        if provider not in self._tokens:
            self._tokens[provider] = float(lim.rpm)
            self._last_refill[provider] = now_mono
            return self._tokens[provider]
        elapsed = max(0.0, now_mono - self._last_refill[provider])
        rate_per_sec = float(lim.rpm) / 60.0
        self._tokens[provider] = min(float(lim.rpm), self._tokens[provider] + elapsed * rate_per_sec)
        self._last_refill[provider] = now_mono
        return self._tokens[provider]

    def _prune_windows(self, provider: str, now_mono: float) -> None:
        rpm_q = self._rpm_window.setdefault(provider, deque())
        while rpm_q and now_mono - rpm_q[0] >= 60.0:
            rpm_q.popleft()
        tpm_q = self._tpm_window.setdefault(provider, deque())
        while tpm_q and now_mono - tpm_q[0][0] >= 60.0:
            tpm_q.popleft()

    def can_consume(
        self,
        provider: str,
        estimated_tokens: int = 0,
        now_mono: Optional[float] = None,
        now_dt: Optional[datetime] = None,
    ) -> Tuple[bool, Optional[str]]:
        lim = self.limits.get(provider)
        if not lim:
            return False, f"unknown provider {provider}"
        mono = time.monotonic() if now_mono is None else now_mono
        day_entry = self._ensure_day(provider, now_dt=now_dt)
        if lim.rpd > 0 and int(day_entry.get("requests", 0)) >= lim.rpd:
            return False, f"{provider} daily budget exhausted ({day_entry['requests']}/{lim.rpd})"

        self._prune_windows(provider, mono)
        if lim.rpm > 0:
            tokens_avail = self._refill_bucket(provider, mono)
            rpm_used = len(self._rpm_window.get(provider, ()))
            if tokens_avail < 1.0 or rpm_used >= lim.rpm:
                return False, f"{provider} RPM budget reached ({rpm_used}/{lim.rpm})"

        if lim.tpm > 0:
            tpm_used = sum(t for _, t in self._tpm_window.get(provider, ()))
            if tpm_used + max(0, estimated_tokens) > lim.tpm:
                return False, f"{provider} TPM budget reached ({tpm_used}/{lim.tpm})"

        return True, None

    def record_request(
        self,
        provider: str,
        total_tokens: int = 0,
        now_mono: Optional[float] = None,
        now_dt: Optional[datetime] = None,
    ) -> None:
        lim = self.limits.get(provider)
        mono = time.monotonic() if now_mono is None else now_mono
        if lim and lim.rpm > 0:
            avail = self._refill_bucket(provider, mono)
            self._tokens[provider] = max(0.0, avail - 1.0)
            self._rpm_window.setdefault(provider, deque()).append(mono)
        if lim and lim.tpm > 0 and total_tokens > 0:
            self._tpm_window.setdefault(provider, deque()).append((mono, int(total_tokens)))

        day_entry = self._ensure_day(provider, now_dt=now_dt)
        day_entry["requests"] = int(day_entry.get("requests", 0)) + 1
        day_entry["tokens"] = int(day_entry.get("tokens", 0)) + max(0, int(total_tokens))
        self._save_usage()

    def get_status(
        self,
        provider: str,
        now_mono: Optional[float] = None,
        now_dt: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        lim = self.limits.get(provider)
        mono = time.monotonic() if now_mono is None else now_mono
        self._prune_windows(provider, mono)
        day_entry = self._ensure_day(provider, now_dt=now_dt)
        rpm_used = len(self._rpm_window.get(provider, ()))
        tpm_used = sum(t for _, t in self._tpm_window.get(provider, ()))
        return {
            "requests_today": int(day_entry.get("requests", 0)),
            "daily_budget": lim.rpd if lim else 0,
            "rpm_used": rpm_used,
            "rpm_limit": lim.rpm if lim else 0,
            "tpm_used": tpm_used,
            "tpm_limit": lim.tpm if lim else 0,
            "reset_timezone": lim.reset_timezone if lim else "UTC",
            "day": day_entry.get("day"),
        }
