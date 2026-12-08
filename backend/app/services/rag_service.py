"""Retrieval-Augmented Generation (RAG) indexing and retrieval service."""

import gc
import logging
from pathlib import Path
from threading import Lock
from typing import Any, Dict, List, Optional

from app.core.config import DATA_DIR, get_settings
from app.services.embedding_service import EmbeddingService
from app.services.vector_store_service import (
    BaseVectorStore,
    KnowledgeChunk,
    create_vector_store,
)

logger = logging.getLogger(__name__)

DOCUMENT_TOPICS = {
    "exercise_instructions.md": "workout",
    "workout_fundamentals.md": "workout",
    "nutrition_basics.md": "nutrition",
    "fitness_terminology.md": "terminology",
    "recovery_and_wellness.md": "wellness",
}


def chunk_text(text: str, chunk_size: int = 500, overlap: int = 80) -> List[str]:
    """Split text into overlapping character-bounded chunks preferring paragraph/line boundaries."""
    cleaned = text.strip()
    if not cleaned:
        return []

    paragraphs = [p.strip() for p in cleaned.split("\n\n") if p.strip()]
    chunks: List[str] = []
    current = ""

    for para in paragraphs:
        if len(para) > chunk_size:
            if current:
                chunks.append(current.strip())
                current = ""
            start = 0
            step = max(1, chunk_size - overlap)
            while start < len(para):
                end = start + chunk_size
                chunks.append(para[start:end].strip())
                start += step
            continue

        candidate = f"{current}\n\n{para}".strip() if current else para
        if len(candidate) <= chunk_size:
            current = candidate
        else:
            if current:
                chunks.append(current.strip())
            tail = current[-overlap:] if overlap > 0 and len(current) > overlap else ""
            current = f"{tail}\n\n{para}".strip() if tail else para

    if current:
        chunks.append(current.strip())
    return chunks


class RAGService:
    """Manages fitness knowledge indexing and semantic retrieval."""

    def __init__(
        self,
        embedding_service: Optional[EmbeddingService] = None,
        vector_store: Optional[BaseVectorStore] = None,
        knowledge_dir: Optional[Path] = None,
    ) -> None:
        settings = get_settings()
        self.settings = settings
        self.knowledge_dir = knowledge_dir or (DATA_DIR / "fitness_knowledge")
        self._embedding_service = embedding_service
        self._vector_store = vector_store
        self._prop_lock = Lock()
        self._index_lock = Lock()

    @property
    def embedding_service(self) -> EmbeddingService:
        if self._embedding_service is None:
            with self._prop_lock:
                if self._embedding_service is None:
                    self._embedding_service = EmbeddingService()
        return self._embedding_service

    @property
    def vector_store(self) -> BaseVectorStore:
        if self._vector_store is None:
            with self._prop_lock:
                if self._vector_store is None:
                    self._vector_store = create_vector_store(
                        self.settings.VECTOR_STORE, self.settings.VECTOR_STORE_DIR
                    )
        return self._vector_store

    def load_knowledge_chunks(self) -> List[KnowledgeChunk]:
        """Read and chunk all markdown/text files in the fitness knowledge directory."""
        if not self.knowledge_dir.exists():
            return []

        all_chunks: List[KnowledgeChunk] = []
        files = sorted(
            [p for p in self.knowledge_dir.iterdir() if p.is_file() and p.suffix.lower() in {".md", ".txt"}]
        )
        for file_path in files:
            content = file_path.read_text(encoding="utf-8")
            topic = DOCUMENT_TOPICS.get(file_path.name, "general")
            parts = chunk_text(
                content,
                chunk_size=self.settings.RAG_CHUNK_SIZE,
                overlap=self.settings.RAG_CHUNK_OVERLAP,
            )
            for idx, part in enumerate(parts):
                all_chunks.append(
                    KnowledgeChunk(
                        chunk_id=f"{file_path.stem}_{idx}",
                        source=file_path.name,
                        topic=topic,
                        chunk_index=idx,
                        content=part,
                    )
                )
        return all_chunks

    def index_knowledge_base(self, force_rebuild: bool = False) -> int:
        """Index knowledge documents into the configured vector store. Returns chunk count."""
        with self._index_lock:
            if self.vector_store.is_initialized() and not force_rebuild:
                return 0

            chunks = self.load_knowledge_chunks()
            if not chunks:
                logger.warning("No fitness knowledge documents found in %s", self.knowledge_dir)
                return 0

            if force_rebuild:
                self.vector_store.clear()

            embeddings = self.embedding_service.embed_texts([c.content for c in chunks])
            self.vector_store.add_chunks(chunks, embeddings)
            chunk_count = len(chunks)
            del embeddings, chunks
            gc.collect()
            logger.info("Indexed %d fitness knowledge chunks into %s", chunk_count, self.settings.VECTOR_STORE)
            return chunk_count

    def retrieve(
        self,
        query: str,
        top_k: Optional[int] = None,
        topic: Optional[str] = None,
        source: Optional[str] = None,
    ) -> List[Dict[str, object]]:
        """Retrieve relevant knowledge chunks with optional topic/source metadata filtering."""
        if not query or not query.strip():
            return []

        k = top_k or self.settings.RAG_TOP_K
        where_clauses: List[Dict[str, Any]] = []
        if topic:
            where_clauses.append({"topic": topic.strip().lower()})
        if source:
            where_clauses.append({"source": source.strip()})

        where_filter: Optional[Dict[str, Any]] = None
        if len(where_clauses) == 1:
            where_filter = where_clauses[0]
        elif len(where_clauses) > 1:
            where_filter = {"$and": where_clauses}

        try:
            if not self.vector_store.is_initialized():
                self.index_knowledge_base(force_rebuild=False)
            if not self.vector_store.is_initialized():
                return []

            query_vector = self.embedding_service.embed_query(query.strip())
            matches = self.vector_store.search(query_vector, top_k=k, where=where_filter)
            return [
                {
                    "chunk_id": m.chunk_id,
                    "source": m.source,
                    "topic": m.topic,
                    "chunk_index": m.chunk_index,
                    "content": m.content,
                    "score": round(m.score, 4),
                }
                for m in matches
            ]
        except Exception as exc:
            logger.warning("RAG retrieval skipped due to error: %s", exc)
            return []


_rag_service: Optional[RAGService] = None
_rag_singleton_lock = Lock()


def get_rag_service() -> RAGService:
    """Return thread-safe singleton RAGService instance."""
    global _rag_service
    if _rag_service is None:
        with _rag_singleton_lock:
            if _rag_service is None:
                _rag_service = RAGService()
    return _rag_service
