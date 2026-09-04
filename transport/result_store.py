"""SQLite persistent result store for Laptop1 receiving Laptop2 phase34 results."""
from __future__ import annotations

import datetime
import sqlite3
from enum import Enum
from pathlib import Path
from typing import Any

from transport.canonical_json import canonicalize_json

DEFAULT_RESULT_DB_PATH = Path(__file__).resolve().parent.parent / "runtime" / "laptop1_results.db"


class ResultStoreOutcome(Enum):
    STORED = "STORED"
    EXACT_DUPLICATE = "EXACT_DUPLICATE"
    SEMANTIC_DUPLICATE = "SEMANTIC_DUPLICATE"


class ResultStore:
    def __init__(self, db_path: Path | str = DEFAULT_RESULT_DB_PATH) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_db()

    def _init_db(self) -> None:
        conn = sqlite3.connect(str(self.db_path))
        try:
            with conn:
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS phase34_results (
                        event_id TEXT PRIMARY KEY,
                        parent_event_id TEXT NOT NULL,
                        correlation_id TEXT NOT NULL,
                        incident_id TEXT NOT NULL,
                        input_payload_hash TEXT NOT NULL,
                        report_hash TEXT NOT NULL,
                        event_log_hash TEXT NOT NULL,
                        phase3_status TEXT NOT NULL,
                        phase3_confidence REAL,
                        rl_status TEXT,
                        rl_operating_mode TEXT,
                        rl_decision TEXT,
                        phase4_status TEXT NOT NULL,
                        attestation_status TEXT,
                        execution_status TEXT,
                        verification_status TEXT,
                        rollback_status TEXT,
                        laptop2_commit TEXT,
                        received_at TEXT NOT NULL,
                        status TEXT NOT NULL,
                        raw_event_json TEXT NOT NULL
                    )
                    """
                )
                conn.execute(
                    """
                    CREATE INDEX IF NOT EXISTS idx_parent_report
                    ON phase34_results (parent_event_id, report_hash)
                    """
                )
        finally:
            conn.close()

    def persist_result(self, event: dict[str, Any]) -> ResultStoreOutcome:
        """Transactionally persist result event following deduplication rules."""
        event_id = str(event["event_id"])
        parent_event_id = str(event["parent_event_id"])
        correlation_id = str(event["correlation_id"])
        incident_id = str(event["incident_id"])

        integrity = event.get("integrity", {})
        input_payload_hash = str(integrity.get("input_payload_sha256", ""))
        report_hash = str(integrity.get("report_hash", ""))
        event_log_hash = str(integrity.get("events_log_hash", ""))

        phase_3 = event.get("phase_3", {})
        phase3_status = str(phase_3.get("status", ""))
        phase3_confidence = phase_3.get("confidence_score")
        if phase3_confidence is not None:
            phase3_confidence = float(phase3_confidence)

        rl = event.get("rl_advisory", {})
        rl_status = rl.get("status")
        rl_operating_mode = rl.get("operating_mode")
        rl_decision = rl.get("advisory_decision")

        phase_4 = event.get("phase_4", {})
        phase4_status = str(phase_4.get("status", ""))
        attestation_status = phase_4.get("attestation_status")
        execution_status = phase_4.get("execution_status")
        verification_status = phase_4.get("verification_status")
        rollback_status = phase_4.get("rollback_status")

        source = event.get("source", {})
        laptop2_commit = source.get("git_sha")

        received_at = datetime.datetime.now(datetime.timezone.utc).isoformat()
        raw_event_json = canonicalize_json(event).decode("utf-8")

        conn = sqlite3.connect(str(self.db_path))
        try:
            with conn:
                # Rule 1: Same event_id already persisted -> EXACT_DUPLICATE
                cur = conn.execute(
                    "SELECT event_id FROM phase34_results WHERE event_id = ?",
                    (event_id,),
                )
                if cur.fetchone() is not None:
                    return ResultStoreOutcome.EXACT_DUPLICATE

                # Rule 2: Different event_id but same parent_event_id + report_hash -> SEMANTIC_DUPLICATE
                cur = conn.execute(
                    "SELECT event_id FROM phase34_results WHERE parent_event_id = ? AND report_hash = ?",
                    (parent_event_id, report_hash),
                )
                if cur.fetchone() is not None:
                    return ResultStoreOutcome.SEMANTIC_DUPLICATE

                # Rule 3: Insert new result record (including changed report_hash as new version)
                conn.execute(
                    """
                    INSERT INTO phase34_results (
                        event_id, parent_event_id, correlation_id, incident_id,
                        input_payload_hash, report_hash, event_log_hash,
                        phase3_status, phase3_confidence, rl_status, rl_operating_mode, rl_decision,
                        phase4_status, attestation_status, execution_status, verification_status, rollback_status,
                        laptop2_commit, received_at, status, raw_event_json
                    ) VALUES (
                        ?, ?, ?, ?,
                        ?, ?, ?,
                        ?, ?, ?, ?, ?,
                        ?, ?, ?, ?, ?,
                        ?, ?, ?, ?
                    )
                    """,
                    (
                        event_id, parent_event_id, correlation_id, incident_id,
                        input_payload_hash, report_hash, event_log_hash,
                        phase3_status, phase3_confidence, rl_status, rl_operating_mode, rl_decision,
                        phase4_status, attestation_status, execution_status, verification_status, rollback_status,
                        laptop2_commit, received_at, "STORED", raw_event_json,
                    ),
                )
                return ResultStoreOutcome.STORED
        finally:
            conn.close()

    def get_result_by_event_id(self, event_id: str) -> dict[str, Any] | None:
        """Fetch result record by event_id."""
        conn = sqlite3.connect(str(self.db_path))
        try:
            conn.row_factory = sqlite3.Row
            cur = conn.execute("SELECT * FROM phase34_results WHERE event_id = ?", (event_id,))
            row = cur.fetchone()
            if row is None:
                return None
            return dict(row)
        finally:
            conn.close()

    def get_result_by_parent_event_id(self, parent_event_id: str) -> list[dict[str, Any]]:
        """Fetch all result records for parent_event_id."""
        conn = sqlite3.connect(str(self.db_path))
        try:
            conn.row_factory = sqlite3.Row
            cur = conn.execute(
                "SELECT * FROM phase34_results WHERE parent_event_id = ? ORDER BY received_at ASC",
                (parent_event_id,),
            )
            return [dict(row) for row in cur.fetchall()]
        finally:
            conn.close()
