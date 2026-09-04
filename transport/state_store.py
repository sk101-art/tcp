"""SQLite persistent state store for transport deduplication."""
from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Any

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "runtime" / "laptop1_transport.db"


class TransportStateStore:
    def __init__(self, db_path: Path | str = DEFAULT_DB_PATH) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_db()

    def _init_db(self) -> None:
        conn = sqlite3.connect(str(self.db_path))
        try:
            with conn:
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS published_events (
                        correlation_id TEXT PRIMARY KEY,
                        incident_id TEXT NOT NULL,
                        payload_hash TEXT NOT NULL,
                        event_id TEXT NOT NULL,
                        published_at TEXT NOT NULL,
                        status TEXT NOT NULL
                    )
                    """
                )
        finally:
            conn.close()

    def should_publish(
        self,
        arg1: str | None = None,
        arg2: str | None = None,
        arg3: str | None = None,
        *,
        correlation_id: str | None = None,
        incident_id: str | None = None,
        payload_hash: str | None = None,
    ) -> bool:
        """Determine whether an incident cycle or event should be published.

        Supports two modes:
        1. Correlation-based mode (used by engine service & 7-step lifecycle):
           Pass correlation_id (either as 1st positional arg when 3 args are given, or as correlation_id=...).
           Returns False if correlation_id has ALREADY been recorded in published_events (prevents duplicate publish on retry).
           Returns True if correlation_id is new.

        2. Legacy payload-hash mode (used by test_publisher_state.py and legacy CLI):
           Pass (incident_id, payload_hash) as 2 positional args (or kwargs).
           Returns False if incident_id was already published with the exact same payload_hash.
           Returns True if incident_id is new or payload_hash has changed.
        """
        corr_id = correlation_id
        inc_id = incident_id
        p_hash = payload_hash

        if arg1 is not None:
            if arg3 is not None:
                corr_id = corr_id or arg1
                inc_id = inc_id or arg2
                p_hash = p_hash or arg3
            elif arg2 is not None:
                if arg1.startswith("corr_"):
                    corr_id = corr_id or arg1
                    inc_id = inc_id or arg2
                else:
                    inc_id = inc_id or arg1
                    p_hash = p_hash or arg2
            else:
                if arg1.startswith("corr_"):
                    corr_id = corr_id or arg1
                else:
                    inc_id = inc_id or arg1

        if corr_id:
            conn = sqlite3.connect(str(self.db_path))
            try:
                cursor = conn.execute(
                    "SELECT correlation_id FROM published_events WHERE correlation_id = ?",
                    (corr_id,),
                )
                row = cursor.fetchone()
                return row is None
            finally:
                conn.close()

        if inc_id and p_hash:
            conn = sqlite3.connect(str(self.db_path))
            try:
                cursor = conn.execute(
                    "SELECT payload_hash FROM published_events WHERE incident_id = ?",
                    (inc_id,),
                )
                row = cursor.fetchone()
                if row is None:
                    return True
                return row[0] != p_hash
            finally:
                conn.close()

        return True

    def get_published_record(self, incident_id: str) -> dict[str, Any] | None:
        """Fetch recorded metadata for incident_id if present."""
        conn = sqlite3.connect(str(self.db_path))
        try:
            cursor = conn.execute(
                """
                SELECT incident_id, payload_hash, event_id, correlation_id, published_at, status
                FROM published_events WHERE incident_id = ?
                """,
                (incident_id,),
            )
            row = cursor.fetchone()
            if row is None:
                return None
            return {
                "incident_id": row[0],
                "payload_hash": row[1],
                "event_id": row[2],
                "correlation_id": row[3],
                "published_at": row[4],
                "status": row[5],
            }
        finally:
            conn.close()

    def get_published_record_by_event_id(self, event_id: str) -> dict[str, Any] | None:
        """Fetch recorded metadata for event_id (parent_event_id) if present."""
        conn = sqlite3.connect(str(self.db_path))
        try:
            cursor = conn.execute(
                """
                SELECT incident_id, payload_hash, event_id, correlation_id, published_at, status
                FROM published_events WHERE event_id = ?
                """,
                (event_id,),
            )
            row = cursor.fetchone()
            if row is None:
                return None
            return {
                "incident_id": row[0],
                "payload_hash": row[1],
                "event_id": row[2],
                "correlation_id": row[3],
                "published_at": row[4],
                "status": row[5],
            }
        finally:
            conn.close()

    def record_published(
        self,
        incident_id: str,
        payload_hash: str,
        event_id: str,
        correlation_id: str,
        published_at: str,
        status: str = "PUBLISHED",
    ) -> None:
        """Atomically persist publication record upon JetStream ACK."""
        conn = sqlite3.connect(str(self.db_path))
        try:
            with conn:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO published_events
                    (incident_id, payload_hash, event_id, correlation_id, published_at, status)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (incident_id, payload_hash, event_id, correlation_id, published_at, status),
                )
        finally:
            conn.close()
