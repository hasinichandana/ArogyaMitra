"""CLI script to initialize or rebuild the ArogyaMitra RAG fitness knowledge index."""

import argparse
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.services.rag_service import RAGService  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description="Index fitness knowledge documents for RAG.")
    parser.add_argument(
        "--rebuild",
        action="store_true",
        help="Clear and rebuild the vector index from scratch.",
    )
    args = parser.parse_args()

    rag = RAGService()
    count = rag.index_knowledge_base(force_rebuild=args.rebuild)
    if count == 0 and not args.rebuild and rag.vector_store.is_initialized():
        print("Knowledge base is already indexed. Use --rebuild to re-index.")
    else:
        print(f"Indexed {count} chunks using {rag.settings.VECTOR_STORE} vector store.")


if __name__ == "__main__":
    main()
