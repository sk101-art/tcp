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
                        incident_id TEXT PRIMARY KEY,
                        payload_hash TEXT NOT NULL,
                        event_id TEXT NOT NULL,
                        correlation_id TEXT NOT NULL,
                        published_at TEXT NOT NULL,
                        status TEXT NOT NULL
                    )
                    """
                )
        finally:
            conn.close()

    def should_publish(self, incident_id: str, payload_hash: str) -> bool:
        """Determine whether an incident with payload_hash should be published."""
        conn = sqlite3.connect(str(self.db_path))
        try:
            cursor = conn.execute(
                "SELECT payload_hash FROM published_events WHERE incident_id = ?",
                (incident_id,),
            )
            row = cursor.fetchone()
            if row is None:
                return True
            recorded_hash = row[0]
            return recorded_hash != payload_hash
        finally:
            conn.close()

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
