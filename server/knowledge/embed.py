"""Local embedding helper (all-MiniLM-L6-v2, 384-dim) with graceful BM25 fallback."""
from __future__ import annotations

import logging
import os
import threading
from typing import Any, List, Optional, Tuple

logger = logging.getLogger("knowledge.embed")

DEFAULT_MODEL_NAME = "sentence-transformers/all-MiniLM-L6-v2"


class EmbeddingEngine:
    """Lazy, thread-safe local SentenceTransformer wrapper with graceful fallback."""

    def __init__(self, model_name: str = DEFAULT_MODEL_NAME) -> None:
        self.model_name = model_name
        self._model: Any = None
        self._failed = False
        self._lock = threading.Lock()

    def is_ready(self) -> bool:
        return self._model is not None and not self._failed

    def ensure_loaded(self) -> bool:
        if os.environ.get("RKE_DISABLE_EMBEDDINGS") == "1":
            self._failed = True
            return False
        if self._model is not None:
            return True
        if self._failed:
            return False
        with self._lock:
            if self._model is not None:
                return True
            if self._failed:
                return False
            try:
                from sentence_transformers import SentenceTransformer  # type: ignore

                self._model = SentenceTransformer(self.model_name, device="cpu")
                return True
            except Exception as exc:
                logger.warning(f"[knowledge.embed] Could not load {self.model_name}; degrading to BM25+graph: {exc}")
                self._failed = True
                return False

    def start_background_load(self) -> None:
        if self._model is not None or self._failed or os.environ.get("RKE_DISABLE_EMBEDDINGS") == "1":
            return
        t = threading.Thread(target=self.ensure_loaded, daemon=True)
        t.start()

    def encode(self, texts: List[str]) -> Optional[Any]:
        if not texts or not self.ensure_loaded():
            return None
        try:
            import numpy as np

            vecs = self._model.encode(texts, normalize_embeddings=True, show_progress_bar=False)
            return np.asarray(vecs, dtype=np.float32)
        except Exception as exc:
            logger.warning(f"[knowledge.embed] Encode failed: {exc}")
            return None

    def encode_one(self, text: str) -> Optional[Any]:
        arr = self.encode([text[:1024]])
        if arr is None or len(arr) == 0:
            return None
        return arr[0]


def cosine_top_k(
    query_vec: Any,
    matrix: Any,
    ids: List[str],
    k: int = 10,
) -> List[Tuple[str, float]]:
    if matrix.size == 0 or not ids:
        return []
    scores = matrix @ query_vec
    top_idx = np.argsort(-scores)[:k]
    return [(ids[int(i)], float(scores[int(i)])) for i in top_idx if float(scores[int(i)]) > 0.0]


def index_store_embeddings(store: Any, embedder: EmbeddingEngine) -> int:
    """Encode and store float32 normalized vectors for pages & evidence missing embeddings."""
    if not embedder.ensure_loaded():
        return 0
    conn = store.connect()
    try:
        existing = {r["owner_id"] for r in conn.execute("SELECT owner_id FROM embeddings").fetchall()}
        p_rows = conn.execute(
            "SELECT page_id, title, body_layman, body_dev FROM pages"
        ).fetchall()
        to_encode: List[Tuple[str, str, str]] = []
        for r in p_rows:
            if r["page_id"] not in existing:
                txt = f"{r['title']} {r['body_layman']} {r['body_dev']}"[:1024]
                to_encode.append((r["page_id"], "page", txt))
        e_rows = conn.execute("SELECT evidence_id, text FROM evidence").fetchall()
        for r in e_rows:
            if r["evidence_id"] not in existing:
                to_encode.append((r["evidence_id"], "evidence", (r["text"] or "")[:1024]))
        if not to_encode:
            return 0
        vecs = embedder.encode([x[2] for x in to_encode])
        if vecs is None:
            return 0
        with conn:
            for (oid, otype, _), vec in zip(to_encode, vecs):
                conn.execute(
                    "INSERT OR REPLACE INTO embeddings(owner_id, owner_type, dim, vector, model) VALUES (?,?,?,?,?)",
                    (oid, otype, int(vec.shape[0]), vec.tobytes(), embedder.model_name),
                )
        return len(to_encode)
    finally:
        conn.close()
