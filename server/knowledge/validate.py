"""JSON schema, ref-only evidence, number grounding, and slot-coverage validator."""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional, Tuple


def _extract_numbers(text: str) -> List[str]:
    return re.findall(r"\b\d+(?:\.\d+)?\b", text or "")


def validate_llm_json(
    raw_text: str,
    evidence_items: List[Dict[str, Any]],
    bundle_text: str = "",
    expected_verdict: Optional[str] = None,
    forbidden_phrases: Optional[List[str]] = None,
) -> Tuple[bool, Optional[Dict[str, Any]], List[str]]:
    """Parse and verify LLM JSON (supports both compact §7 {answer,refs,followups} and legacy K5 schema)."""
    errors: List[str] = []
    txt = (raw_text or "").strip()
    if txt.startswith("```"):
        txt = re.sub(r"^```(?:json)?\s*|\s*```$", "", txt, flags=re.IGNORECASE | re.DOTALL).strip()

    try:
        data = json.loads(txt)
    except Exception as exc:
        return False, None, [f"Invalid JSON: {exc}"]

    if not isinstance(data, dict):
        return False, None, ["Root JSON value must be an object"]

    ev_by_ref = {e["ref"]: e for e in evidence_items if e.get("ref")}
    is_compact = isinstance(data.get("answer"), str)

    if is_compact:
        if not str(data.get("answer") or "").strip():
            errors.append("Missing or empty 'answer'")
        refs = data.get("refs") or []
        if not isinstance(refs, list):
            errors.append("'refs' must be a list")
        else:
            for idx, ref in enumerate(refs):
                if str(ref) not in ev_by_ref:
                    errors.append(f"refs[{idx}] '{ref}' does not exist in bundle")
        # Also validate any inline [E#] refs inside answer
        for inline_ref in re.findall(r"\[(E\d+)\]", data.get("answer") or ""):
            if inline_ref not in ev_by_ref:
                errors.append(f"Inline ref '[{inline_ref}]' does not exist in bundle")
        prose = str(data.get("answer") or "")
    else:
        for req in ("mode", "introduction", "explanation", "reasoning"):
            if not isinstance(data.get(req), str) or not str(data.get(req)).strip():
                errors.append(f"Missing or empty '{req}'")
        if data.get("mode") not in ("proof", "walkthrough", "brief"):
            errors.append("mode must be one of proof|walkthrough|brief")
        ev_list = data.get("evidence") or []
        if not isinstance(ev_list, list):
            errors.append("'evidence' must be a list")
        else:
            for idx, item in enumerate(ev_list):
                if not isinstance(item, dict):
                    errors.append(f"evidence[{idx}] must be an object")
                    continue
                ref = str(item.get("ref") or "")
                if ref not in ev_by_ref:
                    errors.append(f"evidence[{idx}].ref '{ref}' does not exist in bundle")
        prose = f"{data.get('introduction', '')} {data.get('explanation', '')} {data.get('reasoning', '')}"

    # Number grounding: numbers in prose must appear in bundle_text (or be 85 threshold / footnote index)
    if bundle_text:
        allowed_nums = set(_extract_numbers(bundle_text)) | {"85", "85.0", "1", "2", "3", "4", "5", "6"}
        for num in _extract_numbers(prose):
            if num not in allowed_nums:
                if not any(abs(float(num) - float(a)) <= 1.0 for a in allowed_nums):
                    errors.append(f"Unverified number '{num}' not found in evidence bundle")

    if expected_verdict:
        verdict_prose = prose.lower()
        exp_low = expected_verdict.lower()
        if exp_low.startswith("safe to approve") or exp_low.startswith("safe; eligible"):
            if "not safe" in verdict_prose or "unsafe" in verdict_prose or "do not approve" in verdict_prose:
                errors.append(f"Verdict contradicts fixed safety verdict '{expected_verdict}'")
        elif exp_low == "not safe":
            if "safe to approve" in verdict_prose or "eligible for automatic execution" in verdict_prose:
                errors.append(f"Verdict contradicts fixed safety verdict '{expected_verdict}'")
        elif exp_low.startswith("needs caution"):
            if "eligible for automatic execution" in verdict_prose or (
                "safe to approve" in verdict_prose and "not verified" not in verdict_prose and "caution" not in verdict_prose
            ):
                errors.append(f"Verdict contradicts fixed safety verdict '{expected_verdict}'")

    if forbidden_phrases:
        p_low = prose.lower()
        for fp in forbidden_phrases:
            if fp.lower() in p_low:
                errors.append(f"Contradictory/forbidden causation phrase '{fp}'")

    if errors:
        return False, None, errors
    return True, data, []


def check_slot_coverage(
    intent: str,
    prose_text: str,
    required_slots: Dict[str, str],
) -> Tuple[List[str], List[str]]:
    """Return (covered_keys, missing_keys) for required intent slots."""
    if not required_slots:
        return [], []
    low = (prose_text or "").lower()
    covered: List[str] = []
    missing: List[str] = []
    for key, val in required_slots.items():
        val_low = str(val).lower()
        tokens = [t for t in re.findall(r"[a-z0-9_.-]+", val_low) if len(t) >= 2]
        if any(t in low for t in tokens[:4]):
            covered.append(key)
        else:
            missing.append(key)
    return covered, missing
