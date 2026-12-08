"""CPU-friendly domain fine-tuning pipeline for ArogyaMitra embeddings with MLflow tracking.

This pipeline fine-tunes a separate local copy of sentence-transformers/all-MiniLM-L6-v2
using MultipleNegativesRanking (InfoNCE contrastive) loss on ArogyaMitra's verified
nutrition and exercise query-passage dataset, logs parameters/metrics/artifacts to MLflow,
and leaves the live production RAG model untouched until explicitly promoted.
"""

import argparse
import json
from pathlib import Path
import random
import sys
from typing import Dict, List

import numpy as np
import torch
import torch.nn.functional as F

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from ml.prepare_dataset import OUT_DIR, generate_dataset  # noqa: E402


def _set_seed(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)


def evaluate_retrieval(model, val_rows: List[Dict[str, str]]) -> Dict[str, float]:
    """Evaluate Recall@1, Recall@5, Mean Reciprocal Rank, and positive cosine margin."""
    queries = [r["query"] for r in val_rows]
    passages = list(dict.fromkeys(r["passage"] for r in val_rows))
    passage_to_idx = {p: i for i, p in enumerate(passages)}
    targets = [passage_to_idx[r["passage"]] for r in val_rows]

    q_emb = model.encode(
        queries,
        convert_to_numpy=True,
        normalize_embeddings=True,
        show_progress_bar=False,
    )
    p_emb = model.encode(
        passages,
        convert_to_numpy=True,
        normalize_embeddings=True,
        show_progress_bar=False,
    )

    sim_matrix = np.matmul(q_emb, p_emb.T)
    hits_at_1 = 0
    hits_at_5 = 0
    mrr_sum = 0.0
    pos_sims: List[float] = []

    for row_idx, target_col in enumerate(targets):
        scores = sim_matrix[row_idx]
        pos_sims.append(float(scores[target_col]))
        ranked = np.argsort(-scores)
        rank = int(np.where(ranked == target_col)[0][0]) + 1
        if rank == 1:
            hits_at_1 += 1
        if rank <= 5:
            hits_at_5 += 1
        mrr_sum += 1.0 / rank

    n = max(1, len(val_rows))
    return {
        "recall_at_1": round(hits_at_1 / n, 4),
        "recall_at_5": round(hits_at_5 / n, 4),
        "mrr": round(mrr_sum / n, 4),
        "mean_positive_cosine": round(float(np.mean(pos_sims)), 4),
    }


def _train_contrastive_epochs(
    model,
    train_rows: List[Dict[str, str]],
    epochs: int,
    batch_size: int,
    learning_rate: float,
    seed: int,
) -> List[float]:
    """Train SentenceTransformer weights directly with symmetric InfoNCE contrastive loss."""
    optimizer = torch.optim.AdamW(model.parameters(), lr=learning_rate, weight_decay=0.01)
    rng = random.Random(seed)
    scale = 20.0
    epoch_losses: List[float] = []

    model.train()
    for _epoch in range(epochs):
        shuffled = list(train_rows)
        rng.shuffle(shuffled)
        total_loss = 0.0
        steps = 0

        for idx in range(0, len(shuffled), batch_size):
            batch = shuffled[idx : idx + batch_size]
            if len(batch) < 2:
                continue
            queries = [r["query"] for r in batch]
            passages = [r["passage"] for r in batch]

            q_feat = model.tokenize(queries)
            p_feat = model.tokenize(passages)
            q_emb = F.normalize(model(q_feat)["sentence_embedding"], p=2, dim=1)
            p_emb = F.normalize(model(p_feat)["sentence_embedding"], p=2, dim=1)

            logits = torch.matmul(q_emb, p_emb.T) * scale
            labels = torch.arange(len(batch), device=logits.device)
            loss = 0.5 * (
                F.cross_entropy(logits, labels) + F.cross_entropy(logits.T, labels)
            )

            optimizer.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()

            total_loss += float(loss.detach().cpu().item())
            steps += 1

        epoch_losses.append(round(total_loss / max(1, steps), 4))

    model.eval()
    return epoch_losses


def run_training(
    config_path: Path | None = None,
    epochs_override: int | None = None,
    max_train_samples: int | None = None,
) -> Dict[str, object]:
    import mlflow
    from sentence_transformers import SentenceTransformer

    from app.core.config import get_settings

    ml_dir = Path(__file__).resolve().parent
    cfg_file = config_path or (ml_dir / "config.json")
    cfg = json.loads(cfg_file.read_text(encoding="utf-8"))
    if epochs_override is not None:
        cfg["epochs"] = epochs_override

    seed = int(cfg["seed"])
    _set_seed(seed)

    train_rows, val_rows, dataset_summary = generate_dataset(
        val_fraction=float(cfg["val_fraction"]),
        seed=seed,
    )
    if max_train_samples is not None and max_train_samples > 0:
        train_rows = train_rows[:max_train_samples]

    model_name = cfg["base_model"]
    model = SentenceTransformer(model_name, device="cpu")
    model.max_seq_length = int(cfg["max_seq_length"])

    baseline_metrics = evaluate_retrieval(model, val_rows)

    artifact_dir = (ml_dir / cfg["artifact_dir"]).resolve()
    artifact_dir.mkdir(parents=True, exist_ok=True)

    settings = get_settings()
    raw_uri = (settings.MLFLOW_TRACKING_URI or "").strip()
    if "://" in raw_uri:
        tracking_uri = raw_uri
    else:
        tracking_uri = f"sqlite:///{(Path(raw_uri).resolve() / 'mlflow.db').as_posix()}" if raw_uri else f"sqlite:///{(BACKEND_DIR / 'mlflow.db').as_posix()}"
    mlflow.set_tracking_uri(tracking_uri)
    mlflow.set_experiment(cfg.get("experiment_name") or settings.MLFLOW_EXPERIMENT_NAME)

    with mlflow.start_run(run_name="all-minilm-l6-v2-domain-finetune") as run:
        mlflow.log_params(
            {
                "base_model": model_name,
                "loss": cfg["loss"],
                "epochs": int(cfg["epochs"]),
                "batch_size": int(cfg["batch_size"]),
                "learning_rate": float(cfg["learning_rate"]),
                "max_seq_length": int(cfg["max_seq_length"]),
                "seed": seed,
                "train_pairs": len(train_rows),
                "val_pairs": dataset_summary["val_pairs"],
                "device": "cpu",
            }
        )

        epoch_losses = _train_contrastive_epochs(
            model=model,
            train_rows=train_rows,
            epochs=int(cfg["epochs"]),
            batch_size=int(cfg["batch_size"]),
            learning_rate=float(cfg["learning_rate"]),
            seed=seed,
        )

        finetuned_metrics = evaluate_retrieval(model, val_rows)
        model.save(str(artifact_dir))

        deltas = {
            "recall_at_1_delta": round(
                finetuned_metrics["recall_at_1"] - baseline_metrics["recall_at_1"], 4
            ),
            "recall_at_5_delta": round(
                finetuned_metrics["recall_at_5"] - baseline_metrics["recall_at_5"], 4
            ),
            "mrr_delta": round(finetuned_metrics["mrr"] - baseline_metrics["mrr"], 4),
            "final_train_loss": epoch_losses[-1] if epoch_losses else 0.0,
        }

        mlflow.log_metrics(
            {
                **{f"baseline_{k}": v for k, v in baseline_metrics.items()},
                **{f"finetuned_{k}": v for k, v in finetuned_metrics.items()},
                **deltas,
            }
        )

        report = {
            "mlflow_run_id": run.info.run_id,
            "tracking_uri": tracking_uri,
            "config": cfg,
            "dataset": {**dataset_summary, "effective_train_pairs": len(train_rows)},
            "epoch_losses": epoch_losses,
            "baseline_metrics": baseline_metrics,
            "finetuned_metrics": finetuned_metrics,
            "deltas": deltas,
            "artifact_path": str(artifact_dir),
        }
        report_path = artifact_dir / "evaluation_report.json"
        report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

        mlflow.log_artifact(str(report_path))
        mlflow.log_artifact(str(cfg_file))
        mlflow.log_artifact(str(OUT_DIR / "dataset_summary.json"))

    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Fine-tune ArogyaMitra domain embeddings with MLflow."
    )
    parser.add_argument(
        "--epochs", type=int, default=None, help="Override epochs from ml/config.json"
    )
    parser.add_argument(
        "--max-train-samples",
        type=int,
        default=None,
        help="Optional cap on training pairs for fast verification runs",
    )
    args = parser.parse_args()
    result = run_training(
        epochs_override=args.epochs, max_train_samples=args.max_train_samples
    )
    print(json.dumps(result, indent=2))
