"""Hugging Face Sentence Transformer embedding service with thread-safe lazy init and query cache."""

from functools import lru_cache
from threading import Lock
from typing import List, Optional

import numpy as np

from app.core.config import get_settings


class EmbeddingService:
    """Lazily loads a Hugging Face SentenceTransformer model to compute normalized embeddings."""

    def __init__(self, model_name: Optional[str] = None) -> None:
        settings = get_settings()
        self.model_name = model_name or settings.EMBEDDING_MODEL
        self._model = None
        self._load_lock = Lock()

    def _load_model(self):
        if self._model is None:
            with self._load_lock:
                if self._model is None:
                    from sentence_transformers import SentenceTransformer

                    self._model = SentenceTransformer(self.model_name)
        return self._model

    def embed_texts(self, texts: List[str]) -> np.ndarray:
        """Return L2-normalized float32 embeddings of shape (N, D)."""
        if not texts:
            return np.empty((0, 0), dtype=np.float32)
        model = self._load_model()
        vectors = model.encode(
            texts,
            convert_to_numpy=True,
            normalize_embeddings=True,
            show_progress_bar=False,
        )
        return np.asarray(vectors, dtype=np.float32)

    @lru_cache(maxsize=256)
    def _embed_query_cached(self, query_text: str) -> bytes:
        vectors = self.embed_texts([query_text])
        return np.asarray(vectors[0], dtype=np.float32).tobytes()

    def embed_query(self, query: str) -> np.ndarray:
        """Return a 1D normalized float32 embedding for a search query (cached)."""
        raw = self._embed_query_cached(query.strip())
        return np.frombuffer(raw, dtype=np.float32).copy()
