"""Low-memory Hugging Face embedding service preferring ONNX Runtime with lazy initialization."""

from __future__ import annotations

import gc
import logging
import os
import platform
from functools import lru_cache
from pathlib import Path
from threading import Lock
from typing import TYPE_CHECKING, List, Optional, Tuple

from app.core.config import get_settings

if TYPE_CHECKING:
    import numpy as np

logger = logging.getLogger(__name__)


def _onnx_candidate_filenames() -> Tuple[str, ...]:
    """Return preferred ONNX model filenames ordered for current CPU architecture."""
    arch = platform.machine().lower()
    if "arm" in arch or "aarch64" in arch:
        return ("onnx/model_qint8_arm64.onnx", "onnx/model.onnx", "model.onnx")
    return (
        "onnx/model_quint8_avx2.onnx",
        "onnx/model_qint8_avx512.onnx",
        "onnx/model.onnx",
        "model.onnx",
    )


def _mean_pool_and_normalize(
    hidden_states: "np.ndarray",
    attention_mask: "np.ndarray",
) -> "np.ndarray":
    """Apply attention-masked mean pooling and L2 normalization in float32."""
    import numpy as np

    mask = np.expand_dims(attention_mask, axis=-1).astype(np.float32)
    summed = (hidden_states * mask).sum(axis=1)
    counts = np.clip(mask.sum(axis=1), a_min=1e-9, a_max=None)
    pooled = summed / counts
    norms = np.linalg.norm(pooled, axis=1, keepdims=True)
    return (pooled / np.clip(norms, a_min=1e-9, a_max=None)).astype(np.float32)


class EmbeddingService:
    """Lazily loads an ONNX Runtime (primary) or PyTorch fallback embedding model."""

    def __init__(self, model_name: Optional[str] = None) -> None:
        settings = get_settings()
        self.model_name = model_name or settings.EMBEDDING_MODEL
        self._model = None
        self._tokenizer = None
        self._onnx_input_names: set[str] = set()
        self._backend: str = ""
        self._load_lock = Lock()

    def _load_onnx_session(self) -> None:
        import onnxruntime as ort
        from tokenizers import Tokenizer

        local_dir = Path(self.model_name)
        candidates = _onnx_candidate_filenames()
        is_local = local_dir.is_dir()

        if is_local:
            tok_file = local_dir / "tokenizer.json"
            if not tok_file.is_file():
                raise FileNotFoundError(f"Missing tokenizer.json in {local_dir}")
            tok_path = str(tok_file)
        else:
            from huggingface_hub import hf_hub_download

            tok_path = hf_hub_download(repo_id=self.model_name, filename="tokenizer.json")

        tokenizer = Tokenizer.from_file(tok_path)
        pad_id = tokenizer.token_to_id("[PAD]")
        tokenizer.enable_truncation(max_length=256)
        tokenizer.enable_padding(
            pad_id=pad_id if pad_id is not None else 0,
            pad_token="[PAD]",
        )

        sess_opts = ort.SessionOptions()
        sess_opts.intra_op_num_threads = 1
        sess_opts.inter_op_num_threads = 1
        sess_opts.enable_cpu_mem_arena = False
        sess_opts.enable_mem_pattern = False

        last_exc: Optional[Exception] = None
        for rel_name in candidates:
            try:
                if is_local:
                    candidate = local_dir / rel_name
                    if not candidate.is_file():
                        continue
                    onnx_path = str(candidate)
                else:
                    onnx_path = hf_hub_download(repo_id=self.model_name, filename=rel_name)

                session = ort.InferenceSession(
                    onnx_path,
                    sess_options=sess_opts,
                    providers=["CPUExecutionProvider"],
                )
                self._tokenizer = tokenizer
                self._model = session
                self._onnx_input_names = {inp.name for inp in session.get_inputs()}
                self._backend = "onnx"
                return
            except Exception as exc:
                last_exc = exc

        raise FileNotFoundError(
            f"Unable to initialize ONNX Runtime session for '{self.model_name}': {last_exc}"
        )

    def _load_model(self) -> None:
        if self._model is not None:
            return
        with self._load_lock:
            if self._model is not None:
                return
            os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
            os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")

            try:
                self._load_onnx_session()
                gc.collect()
                return
            except Exception as onnx_exc:
                logger.info(
                    "ONNX Runtime path unavailable for %s (%s); falling back to PyTorch loader.",
                    self.model_name,
                    onnx_exc,
                )

            import torch

            torch.set_num_threads(1)
            try:
                torch.set_num_interop_threads(1)
            except RuntimeError:
                pass

            try:
                from transformers import AutoModel, AutoTokenizer

                tokenizer = AutoTokenizer.from_pretrained(self.model_name)
                try:
                    model = AutoModel.from_pretrained(self.model_name, low_cpu_mem_usage=True)
                except Exception:
                    model = AutoModel.from_pretrained(self.model_name)
                model.eval()
                self._tokenizer = tokenizer
                self._model = model
                self._backend = "transformers"
            except Exception as exc:
                logger.warning("Falling back to SentenceTransformer loader for %s: %s", self.model_name, exc)
                from sentence_transformers import SentenceTransformer

                self._model = SentenceTransformer(self.model_name, device="cpu")
                self._backend = "sentence_transformers"
            gc.collect()

    def embed_texts(self, texts: List[str], batch_size: int = 8) -> "np.ndarray":
        """Return L2-normalized float32 embeddings of shape (N, D)."""
        import numpy as np

        if not texts:
            return np.empty((0, 0), dtype=np.float32)

        self._load_model()
        if self._backend == "onnx":
            all_vectors: List["np.ndarray"] = []
            for start in range(0, len(texts), max(1, batch_size)):
                batch = texts[start : start + batch_size]
                encodings = self._tokenizer.encode_batch(batch)
                attention_mask = np.array([enc.attention_mask for enc in encodings], dtype=np.int64)
                feed = {
                    "input_ids": np.array([enc.ids for enc in encodings], dtype=np.int64),
                    "attention_mask": attention_mask,
                }
                if "token_type_ids" in self._onnx_input_names:
                    feed["token_type_ids"] = np.array([enc.type_ids for enc in encodings], dtype=np.int64)
                hidden_states = self._model.run(None, feed)[0]
                all_vectors.append(_mean_pool_and_normalize(hidden_states, attention_mask))
            return np.vstack(all_vectors) if len(all_vectors) > 1 else all_vectors[0]

        if self._backend == "transformers":
            import torch

            all_vectors = []
            with torch.inference_mode():
                for start in range(0, len(texts), max(1, batch_size)):
                    batch = texts[start : start + batch_size]
                    encoded = self._tokenizer(
                        batch,
                        padding=True,
                        truncation=True,
                        max_length=256,
                        return_tensors="pt",
                    )
                    outputs = self._model(**encoded)
                    hidden = outputs.last_hidden_state
                    mask = encoded["attention_mask"].unsqueeze(-1).expand(hidden.size()).float()
                    pooled = (hidden * mask).sum(dim=1) / torch.clamp(mask.sum(dim=1), min=1e-9)
                    normalized = torch.nn.functional.normalize(pooled, p=2, dim=1)
                    all_vectors.append(normalized.cpu().numpy().astype(np.float32))
            return np.vstack(all_vectors) if len(all_vectors) > 1 else all_vectors[0]

        vectors = self._model.encode(
            texts,
            batch_size=batch_size,
            convert_to_numpy=True,
            normalize_embeddings=True,
            show_progress_bar=False,
        )
        return np.asarray(vectors, dtype=np.float32)

    @lru_cache(maxsize=256)
    def _embed_query_cached(self, query_text: str) -> bytes:
        import numpy as np

        vectors = self.embed_texts([query_text])
        return np.asarray(vectors[0], dtype=np.float32).tobytes()

    def embed_query(self, query: str) -> "np.ndarray":
        """Return a 1D normalized float32 embedding for a search query (cached)."""
        import numpy as np

        raw = self._embed_query_cached(query.strip())
        return np.frombuffer(raw, dtype=np.float32).copy()
