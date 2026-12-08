"""Database seeding utilities for food items, exercise catalog, mess menu, and packaged products."""

import json
from pathlib import Path
from sqlalchemy.orm import Session

from app.core.config import DATA_DIR
from app.database.models import ExerciseItem, FoodItem, MessMenuItem, PackagedProduct
from app.utils.portion_math import build_default_serving_options, infer_base_unit_from_serving, parse_grams_from_serving_size


def seed_reference_data(db: Session) -> dict[str, int]:
    """Seed and sync food_items, exercise_items, mess_menu, and packaged_products without overwriting user records."""
    foods_added = 0
    foods_updated = 0
    mess_added = 0
    products_added = 0
    exercises_added = 0

    foods_file: Path = DATA_DIR / "food_data" / "foods.json"
    if foods_file.exists():
        items = json.loads(foods_file.read_text(encoding="utf-8"))
        existing_foods = {
            f.name.lower(): f
            for f in db.query(FoodItem).filter(FoodItem.is_custom.is_(False)).all()
        }
        for item in items:
            key = item["name"].lower()
            ss = item.get("serving_size", "1 serving")
            grams = item.get("serving_grams") or parse_grams_from_serving_size(ss)
            base_amt, base_u = infer_base_unit_from_serving(ss)
            opts = item.get("serving_options_json") or build_default_serving_options(ss, grams)

            payload_fields = {
                "name": item["name"],
                "category": item.get("category", "General"),
                "serving_size": ss,
                "calories": item["calories"],
                "protein": item["protein"],
                "carbohydrates": item["carbohydrates"],
                "fats": item["fats"],
                "fiber": item.get("fiber", 0.0),
                "sugar": item.get("sugar", 0.0),
                "sodium_mg": item.get("sodium_mg", 0.0),
                "approximate_cost": item.get("approximate_cost", 0.0),
                "aliases": item.get("aliases"),
                "base_unit": item.get("base_unit", "serving"),
                "base_serving_amount": item.get("base_serving_amount", base_amt),
                "base_serving_unit": item.get("base_serving_unit", base_u),
                "serving_grams": grams,
                "serving_options_json": opts,
                "image_url": item.get("image_url"),
                "data_source": item.get("data_source", "ICMR-NIN / USDA FoodData Central"),
                "data_confidence": item.get("data_confidence", "verified"),
            }

            if key not in existing_foods:
                db.add(FoodItem(**payload_fields, is_custom=False))
                foods_added += 1
            else:
                existing = existing_foods[key]
                changed = False
                for col in (
                    "category",
                    "serving_size",
                    "aliases",
                    "serving_grams",
                    "serving_options_json",
                    "data_source",
                    "data_confidence",
                    "base_serving_amount",
                    "base_serving_unit",
                ):
                    new_val = payload_fields[col]
                    if new_val is not None and getattr(existing, col) != new_val:
                        setattr(existing, col, new_val)
                        changed = True
                new_img = payload_fields["image_url"]
                if getattr(existing, "image_url") != new_img:
                    existing.image_url = new_img
                    changed = True
                for num_col in ("fiber", "sugar", "sodium_mg"):
                    if (getattr(existing, num_col) or 0.0) == 0.0 and payload_fields[num_col] > 0.0:
                        setattr(existing, num_col, payload_fields[num_col])
                        changed = True
                if changed:
                    foods_updated += 1

    ex_file: Path = DATA_DIR / "exercise_data" / "exercises.json"
    if ex_file.exists():
        ex_items = json.loads(ex_file.read_text(encoding="utf-8"))
        existing_ex = {e.slug: e for e in db.query(ExerciseItem).all()}
        for ex in ex_items:
            if ex["slug"] not in existing_ex:
                db.add(ExerciseItem(**ex))
                exercises_added += 1
            else:
                ex_row = existing_ex[ex["slug"]]
                for ex_col in ("image_url", "animation_url", "instructions", "aliases"):
                    if getattr(ex_row, ex_col) != ex.get(ex_col):
                        setattr(ex_row, ex_col, ex.get(ex_col))
                        exercises_added += 1

    if db.query(MessMenuItem).count() == 0:
        mess_file: Path = DATA_DIR / "mess_menu" / "mess_menu.json"
        if mess_file.exists():
            items = json.loads(mess_file.read_text(encoding="utf-8"))
            for item in items:
                db.add(MessMenuItem(**item))
                mess_added += 1

    products_file: Path = DATA_DIR / "food_data" / "packaged_products.json"
    if products_file.exists():
        products = json.loads(products_file.read_text(encoding="utf-8"))
        existing_barcodes = {
            p.barcode: p for p in db.query(PackagedProduct).all()
        }
        for prod in products:
            if prod["barcode"] not in existing_barcodes:
                db.add(PackagedProduct(**prod))
                products_added += 1
            else:
                prod_row = existing_barcodes[prod["barcode"]]
                if prod_row.image_url and prod_row.image_url.endswith(".svg"):
                    prod_row.image_url = prod.get("image_url") if prod.get("image_url") and not str(prod.get("image_url")).endswith(".svg") else None
                    foods_updated += 1

    if foods_added or foods_updated or exercises_added or mess_added or products_added:
        db.commit()

    return {
        "food_items_added": foods_added,
        "food_items_updated": foods_updated,
        "exercises_added": exercises_added,
        "mess_menu_added": mess_added,
        "packaged_products_added": products_added,
    }
