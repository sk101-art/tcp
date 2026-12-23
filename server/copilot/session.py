"""In-memory per-session conversation state with 30-minute TTL (Phase §2)."""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any, Dict, Optional


@dataclass
class SessionState:
    focus_run_id: Optional[str] = None
    last_intent: Optional[str] = None
    last_concept: Optional[str] = None
    last_depth: int = 1
    shown_timeline_at_turn: Optional[int] = None
    turn_count: int = 0
    last_answer_summary: str = ""
    proof_drill_level: int = 0
    updated_at: float = field(default_factory=time.time)


def _trim_words(text: str, max_words: int = 40) -> str:
    words = (text or "").strip().split()
    if len(words) <= max_words:
        return " ".join(words)
    return " ".join(words[:max_words]) + "..."


class CopilotSessionMemory:
    """Stores focus_run_id, last_topic, timeline turn, and <=40-word summary per session."""

    def __init__(self, ttl_seconds: float = 1800.0) -> None:
        self.ttl_seconds = ttl_seconds
        self._sessions: Dict[str, SessionState] = {}

    def _prune(self) -> None:
        now = time.time()
        expired = [sid for sid, st in self._sessions.items() if (now - st.updated_at) > self.ttl_seconds]
        for sid in expired:
            self._sessions.pop(sid, None)

    def get(self, session_id: str) -> SessionState:
        self._prune()
        st = self._sessions.get(session_id)
        if st is None:
            st = SessionState()
            self._sessions[session_id] = st
        return st

    def update(
        self,
        session_id: str,
        *,
        focus_run_id: Optional[str] = None,
        intent: Optional[str] = None,
        concept: Optional[str] = None,
        depth: Optional[int] = None,
        answer_text: Optional[str] = None,
        showed_timeline: bool = False,
        increment_proof: bool = False,
    ) -> SessionState:
        st = self.get(session_id)
        st.turn_count += 1
        if focus_run_id:
            st.focus_run_id = focus_run_id
        if intent:
            st.last_intent = intent
        if concept is not None:
            st.last_concept = concept
        if depth is not None:
            st.last_depth = depth
        if answer_text is not None:
            st.last_answer_summary = _trim_words(answer_text, 40)
        if showed_timeline:
            st.shown_timeline_at_turn = st.turn_count
        if increment_proof:
            st.proof_drill_level = (st.proof_drill_level % 3) + 1
        elif intent != "evidence_request":
            st.proof_drill_level = 0
        st.updated_at = time.time()
        return st
