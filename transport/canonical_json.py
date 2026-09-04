"""Canonical JSON representation and SHA-256 payload hashing."""
from __future__ import annotations

import json
import hashlib
from typing import Any


def canonicalize_json(data: dict[str, Any]) -> bytes:
    """Produce deterministic UTF-8 encoded canonical JSON bytes.

    Keys are sorted recursively, formatting is compact with no extra whitespace.
    """
    return json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def compute_payload_hash(payload: dict[str, Any]) -> str:
    """Compute hex SHA-256 over canonical payload bytes."""
    canonical_bytes = canonicalize_json(payload)
    return hashlib.sha256(canonical_bytes).hexdigest()
