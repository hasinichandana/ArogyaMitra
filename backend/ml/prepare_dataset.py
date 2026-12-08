"""Build deterministic train/validation retrieval pairs from ArogyaMitra's verified nutrition and exercise catalogs."""

import json
from pathlib import Path
import random
from typing import Dict, List, Tuple

BACKEND_DIR = Path(__file__).resolve().parent.parent
FOODS_PATH = BACKEND_DIR / "app" / "data" / "food_data" / "foods.json"
EXERCISES_PATH = BACKEND_DIR / "app" / "data" / "exercise_data" / "exercises.json"
OUT_DIR = Path(__file__).resolve().parent / "data"


def _build_food_pairs() -> List[Dict[str, str]]:
    items = json.loads(FOODS_PATH.read_text(encoding="utf-8"))
    rows: List[Dict[str, str]] = []
    for item in items:
        name = item["name"]
        cat = item.get("category", "General")
        serving = item.get("serving_size", "1 serving")
        cal = item.get("calories", 0)
        protein = item.get("protein", 0)
        carbs = item.get("carbohydrates", 0)
        fats = item.get("fats", 0)
        aliases = item.get("aliases") or ""
        passage = (
            f"{name} ({cat}) serving {serving}: {cal} kcal, "
            f"{protein}g protein, {carbs}g carbs, {fats}g fat. Aliases: {aliases}."
        )
        queries = [
            f"calories and protein in {name.lower()}",
            f"indian food nutrition facts for {cat.lower()} {name.lower()}",
        ]
        if aliases:
            first_alias = aliases.split(",")[0].strip()
            if first_alias:
                queries.append(f"how many calories in {first_alias.lower()}")
        for q in queries:
            rows.append(
                {
                    "group_id": f"food:{name.lower()}",
                    "domain": "nutrition",
                    "query": q,
                    "passage": passage,
                }
            )
    return rows


def _build_exercise_pairs() -> List[Dict[str, str]]:
    raw = json.loads(EXERCISES_PATH.read_text(encoding="utf-8"))
    items = raw.get("exercises", raw) if isinstance(raw, dict) else raw
    rows: List[Dict[str, str]] = []
    for item in items:
        name = item["name"]
        cat = item.get("category", "Strength")
        muscle = item.get("target_muscle", "Full Body")
        eq = item.get("equipment", "Bodyweight")
        diff = item.get("difficulty", "beginner")
        inst = item.get("instructions", "")
        passage = (
            f"{name} ({cat}, {diff}, {eq}) targets {muscle}. Form cues: {inst}"
        )
        queries = [
            f"how to do {name.lower()} using {eq.lower()}",
            f"{diff.lower()} {muscle.lower()} workout exercise {name.lower()}",
        ]
        for q in queries:
            rows.append(
                {
                    "group_id": f"exercise:{name.lower()}",
                    "domain": "exercise",
                    "query": q,
                    "passage": passage,
                }
            )
    return rows


def generate_dataset(val_fraction: float = 0.2, seed: int = 42) -> Tuple[List[dict], List[dict], dict]:
    """Generate grouped train/val JSONL splits without cross-split item leakage."""
    all_rows = _build_food_pairs() + _build_exercise_pairs()
    groups = sorted({r["group_id"] for r in all_rows})
    rng = random.Random(seed)
    rng.shuffle(groups)

    val_count = max(1, int(round(len(groups) * val_fraction)))
    val_groups = set(groups[:val_count])

    train_rows = [r for r in all_rows if r["group_id"] not in val_groups]
    val_rows = [r for r in all_rows if r["group_id"] in val_groups]

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with (OUT_DIR / "train_pairs.jsonl").open("w", encoding="utf-8") as f:
        for row in train_rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
    with (OUT_DIR / "val_pairs.jsonl").open("w", encoding="utf-8") as f:
        for row in val_rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")

    summary = {
        "total_groups": len(groups),
        "train_groups": len(groups) - len(val_groups),
        "val_groups": len(val_groups),
        "train_pairs": len(train_rows),
        "val_pairs": len(val_rows),
        "seed": seed,
        "val_fraction": val_fraction,
        "sources": [
            "app/data/food_data/foods.json",
            "app/data/exercise_data/exercises.json",
        ],
    }
    (OUT_DIR / "dataset_summary.json").write_text(
        json.dumps(summary, indent=2), encoding="utf-8"
    )
    return train_rows, val_rows, summary


if __name__ == "__main__":
    _, _, info = generate_dataset()
    print(json.dumps(info, indent=2))
