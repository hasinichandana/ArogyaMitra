"""Configurable persistent vector store using ChromaDB (primary) and FAISS (optional)."""

from __future__ import annotations

import json
from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any, Dict, List, Optional

if TYPE_CHECKING:
    import numpy as np


@dataclass
class KnowledgeChunk:
    """Single indexed chunk of fitness/nutrition/wellness knowledge."""

    chunk_id: str
    source: str
    content: str
    topic: str = "general"
    chunk_index: int = 0
    score: float = 0.0


class BaseVectorStore(ABC):
    """Abstract vector store interface."""

    @abstractmethod
    def is_initialized(self) -> bool:
        """Return True if vector index data exists on disk or in memory."""

    @abstractmethod
    def clear(self) -> None:
        """Remove existing vector store data."""

    @abstractmethod
    def add_chunks(self, chunks: List[KnowledgeChunk], embeddings: np.ndarray) -> None:
        """Persist chunks and their corresponding normalized embeddings."""

    @abstractmethod
    def search(
        self,
        query_embedding: np.ndarray,
        top_k: int = 4,
        where: Optional[Dict[str, Any]] = None,
    ) -> List[KnowledgeChunk]:
        """Search for top_k most relevant chunks with optional metadata filtering."""


class ChromaVectorStore(BaseVectorStore):
    """Persistent ChromaDB vector store for ArogyaMitra RAG knowledge."""

    COLLECTION_NAME = "arogyamitra_fitness_knowledge"

    def __init__(self, store_dir: Path) -> None:
        self.store_dir = store_dir / "chromadb"
        self._client = None

    def _get_client(self):
        if self._client is None:
            import chromadb
            from chromadb.config import Settings as ChromaSettings

            self.store_dir.mkdir(parents=True, exist_ok=True)
            self._client = chromadb.PersistentClient(
                path=str(self.store_dir),
                settings=ChromaSettings(anonymized_telemetry=False),
            )
        return self._client

    def _get_collection(self):
        client = self._get_client()
        return client.get_or_create_collection(
            name=self.COLLECTION_NAME,
            metadata={"hnsw:space": "cosine"},
            embedding_function=None,
        )

    def is_initialized(self) -> bool:
        if not self.store_dir.exists():
            return False
        try:
            col = self._get_collection()
            return col.count() > 0
        except Exception:
            return False

    def count(self) -> int:
        if not self.store_dir.exists():
            return 0
        try:
            return self._get_collection().count()
        except Exception:
            return 0

    def clear(self) -> None:
        try:
            client = self._get_client()
            client.delete_collection(self.COLLECTION_NAME)
        except Exception:
            pass

    def add_chunks(self, chunks: List[KnowledgeChunk], embeddings: np.ndarray) -> None:
        if not chunks or embeddings.size == 0:
            return
        col = self._get_collection()
        col.upsert(
            ids=[c.chunk_id for c in chunks],
            documents=[c.content for c in chunks],
            metadatas=[
                {
                    "source": c.source,
                    "topic": c.topic,
                    "chunk_index": int(c.chunk_index),
                }
                for c in chunks
            ],
            embeddings=embeddings.tolist(),
        )

    def search(
        self,
        query_embedding: np.ndarray,
        top_k: int = 4,
        where: Optional[Dict[str, Any]] = None,
    ) -> List[KnowledgeChunk]:
        if not self.is_initialized():
            return []
        col = self._get_collection()
        total = col.count()
        if total == 0:
            return []

        query_kwargs: Dict[str, Any] = {
            "query_embeddings": [query_embedding.tolist()],
            "n_results": min(top_k, total),
            "include": ["documents", "metadatas", "distances"],
        }
        if where:
            query_kwargs["where"] = where

        res = col.query(**query_kwargs)
        ids = res.get("ids", [[]])[0]
        docs = res.get("documents", [[]])[0]
        metas = res.get("metadatas", [[]])[0]
        distances = res.get("distances", [[]])[0]

        results: List[KnowledgeChunk] = []
        for cid, doc, meta, dist in zip(ids, docs, metas, distances):
            meta_dict = meta or {}
            similarity = max(0.0, 1.0 - float(dist))
            results.append(
                KnowledgeChunk(
                    chunk_id=cid,
                    source=meta_dict.get("source", "fitness_knowledge"),
                    topic=meta_dict.get("topic", "general"),
                    chunk_index=int(meta_dict.get("chunk_index", 0)),
                    content=doc,
                    score=similarity,
                )
            )
        return results


class FaissVectorStore(BaseVectorStore):
    """FAISS-backed local vector store (optional alternative backend)."""

    def __init__(self, store_dir: Path) -> None:
        self.store_dir = store_dir / "faiss"
        self.index_path = self.store_dir / "index.faiss"
        self.meta_path = self.store_dir / "chunks.json"
        self._index = None
        self._chunks: List[KnowledgeChunk] = []

    def is_initialized(self) -> bool:
        return self.index_path.exists() and self.meta_path.exists()

    def clear(self) -> None:
        self._index = None
        self._chunks = []
        if self.index_path.exists():
            self.index_path.unlink()
        if self.meta_path.exists():
            self.meta_path.unlink()

    def add_chunks(self, chunks: List[KnowledgeChunk], embeddings: np.ndarray) -> None:
        if not chunks or embeddings.size == 0:
            return
        import numpy as np
        import faiss

        self.store_dir.mkdir(parents=True, exist_ok=True)
        dim = int(embeddings.shape[1])
        index = faiss.IndexFlatIP(dim)
        index.add(np.ascontiguousarray(embeddings, dtype=np.float32))

        faiss.write_index(index, str(self.index_path))
        self.meta_path.write_text(
            json.dumps([asdict(c) for c in chunks], ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        self._index = index
        self._chunks = list(chunks)

    def _ensure_loaded(self) -> bool:
        if self._index is not None and self._chunks:
            return True
        if not self.is_initialized():
            return False
        import numpy as np
        import faiss

        self._index = faiss.read_index(str(self.index_path))
        raw = json.loads(self.meta_path.read_text(encoding="utf-8"))
        self._chunks = [KnowledgeChunk(**item) for item in raw]
        return len(self._chunks) > 0

    def search(
        self,
        query_embedding: np.ndarray,
        top_k: int = 4,
        where: Optional[Dict[str, Any]] = None,
    ) -> List[KnowledgeChunk]:
        if not self._ensure_loaded():
            return []
        import numpy as np

        q = np.ascontiguousarray(query_embedding.reshape(1, -1), dtype=np.float32)
        k = len(self._chunks) if where else min(top_k, len(self._chunks))
        scores, indices = self._index.search(q, k)

        results: List[KnowledgeChunk] = []
        for score, idx in zip(scores[0], indices[0]):
            if idx < 0 or idx >= len(self._chunks):
                continue
            chunk = self._chunks[idx]
            if where:
                if "topic" in where and chunk.topic != where["topic"]:
                    continue
                if "source" in where and chunk.source != where["source"]:
                    continue
            results.append(
                KnowledgeChunk(
                    chunk_id=chunk.chunk_id,
                    source=chunk.source,
                    topic=chunk.topic,
                    chunk_index=chunk.chunk_index,
                    content=chunk.content,
                    score=float(score),
                )
            )
            if len(results) >= top_k:
                break
        return results


def create_vector_store(backend: str, store_dir: str | Path) -> BaseVectorStore:
    """Factory returning the configured vector store (ChromaDB primary, FAISS optional)."""
    path = Path(store_dir)
    normalized = backend.strip().lower()
    if normalized == "chromadb":
        return ChromaVectorStore(path)
    if normalized == "faiss":
        return FaissVectorStore(path)
    raise ValueError(f"Unsupported VECTOR_STORE '{backend}'. Use 'chromadb' or 'faiss'.")
