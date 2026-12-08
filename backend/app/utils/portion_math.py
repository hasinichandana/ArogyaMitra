"""Normalized food portion conversion and gram-accurate nutrition calculator."""

import re
from typing import Any, Dict, List, Optional, Tuple

from app.database.models import FoodItem


def parse_grams_from_serving_size(serving_size: str) -> Optional[float]:
    """Extract verified gram/ml mass from a serving string such as '1 piece (182g)' or '200ml'."""
    if not serving_size:
        return None
    # Match combined quantities e.g. '3 idlis + 150ml' or '1 piece (182g)'
    matches = re.findall(r"(\d+(?:\.\d+)?)\s*(?:g|grams?|ml)\b", serving_size.lower())
    if not matches:
        return None
    return round(sum(float(m) for m in matches), 1)


def infer_base_unit_from_serving(serving_size: str) -> Tuple[float, str]:
    """Infer human-readable default amount + unit ('2', 'pieces' or '1', 'cup')."""
    if not serving_size:
        return 1.0, "serving"
    s = serving_size.strip()
    m = re.match(r"^(\d+(?:\.\d+)?)\s*([a-zA-Z]+)", s)
    if m:
        amt = float(m.group(1))
        unit = m.group(2).lower()
        # Normalize plural display slightly or keep canonical singular for multipliers
        if unit in {"g", "gram", "grams"}:
            return amt, "g"
        if unit in {"ml", "milliliter", "milliliters"}:
            return amt, "ml"
        if unit in {"piece", "pieces", "apple", "banana", "orange", "egg", "eggs", "idli", "idlis", "roti", "rotis", "vada", "vadas", "dosa", "dosas", "paratha", "parathas", "chilla", "chillas", "slice", "slices"}:
            return amt, "piece" if amt == 1 else "pieces"
        if unit in {"cup", "cups", "bowl", "bowls", "plate", "plates", "glass", "glasses", "tbsp", "tsp", "scoop", "scoops", "thali", "serving", "servings"}:
            return amt, unit
    return 1.0, "serving"


def build_default_serving_options(
    serving_size: str,
    serving_grams: Optional[float] = None,
) -> List[Dict[str, Any]]:
    """Build standard serving unit choices without inventing unverified gram weights."""
    grams = serving_grams if serving_grams is not None else parse_grams_from_serving_size(serving_size)
    amt, base_unit = infer_base_unit_from_serving(serving_size)

    options: List[Dict[str, Any]] = []
    # Primary default unit represents '1 unit' cleanly
    if base_unit in {"g", "ml"}:
        options.append({
            "unit": base_unit,
            "label": f"{base_unit} ({'grams' if base_unit == 'g' else 'milliliters'})",
            "grams": 1.0,
            "default_quantity": amt,
        })
        if amt > 0:
            options.append({
                "unit": "serving",
                "label": f"standard serving ({serving_size})",
                "grams": amt,
                "default_quantity": 1.0,
            })
    else:
        grams_per_one = round(grams / max(amt, 1e-6), 2) if grams else None
        singular_unit = base_unit.rstrip("s") if base_unit.endswith("s") and base_unit not in {"glass"} else base_unit
        if singular_unit == "piece" or "piece" in base_unit:
            singular_unit = "piece"
        label = (
            f"{singular_unit} (~{grams_per_one:g}g)"
            if grams_per_one
            else f"{singular_unit} ({serving_size})"
        )
        options.append({
            "unit": singular_unit,
            "label": label,
            "grams": grams_per_one,
            "default_quantity": amt if amt != 1.0 and base_unit in {"pieces", "rotis", "eggs", "idlis", "vadas"} else 1.0,
        })
        if grams_per_one:
            unit_type = "ml" if "ml" in serving_size.lower() and "g" not in serving_size.lower().split("ml")[0] else "g"
            options.append({
                "unit": unit_type,
                "label": f"{unit_type} ({'milliliters' if unit_type == 'ml' else 'grams'})",
                "grams": 1.0,
                "default_quantity": grams_per_one,
            })

    return options


def resolve_food_serving_options(food: FoodItem) -> List[Dict[str, Any]]:
    """Return stored serving options or derive clean defaults from food metadata."""
    if isinstance(food.serving_options_json, list) and len(food.serving_options_json) > 0:
        return food.serving_options_json
    grams = food.serving_grams or parse_grams_from_serving_size(food.serving_size)
    return build_default_serving_options(food.serving_size, grams)


def compute_portion_nutrition(
    food: FoodItem,
    quantity: float,
    unit: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Calculate accurate scaled calories, macros, sugar, sodium, and estimated weight
    from a human-readable quantity and serving unit without altering the user's entered quantity.
    """
    qty = max(0.05, float(quantity))
    options = resolve_food_serving_options(food)
    base_grams = food.serving_grams or parse_grams_from_serving_size(food.serving_size)

    chosen_opt: Optional[Dict[str, Any]] = None
    if unit:
        u_clean = unit.strip().lower()
        for opt in options:
            opt_u = str(opt.get("unit") or "").lower()
            if opt_u == u_clean or opt_u.rstrip("s") == u_clean.rstrip("s"):
                chosen_opt = opt
                break

    if chosen_opt is None and options:
        chosen_opt = options[0]

    unit_used = (chosen_opt.get("unit") if chosen_opt else None) or unit or food.base_serving_unit or "serving"
    opt_grams = chosen_opt.get("grams") if chosen_opt else None

    # Compute exact scaling ratio
    estimated_grams: Optional[float] = None
    is_estimated_weight = food.data_confidence != "verified"

    if unit and unit.strip().lower() in {"g", "gram", "grams", "ml", "milliliter"}:
        unit_used = "ml" if "ml" in unit.strip().lower() else "g"
        estimated_grams = round(qty, 1)
        if base_grams and base_grams > 0:
            ratio = qty / base_grams
        else:
            # No reliable gram weight stored -> scale safely relative to 100g baseline with estimate flag
            ratio = qty / 100.0
            is_estimated_weight = True
    elif opt_grams is not None and base_grams and base_grams > 0:
        estimated_grams = round(qty * float(opt_grams), 1)
        ratio = estimated_grams / base_grams
    else:
        # Serving-count scaling relative to food.base_serving_amount
        base_amt = food.base_serving_amount if getattr(food, "base_serving_amount", None) else 1.0
        if base_amt <= 0:
            base_amt = 1.0
        ratio = qty / base_amt
        if base_grams:
            estimated_grams = round(ratio * base_grams, 1)
        else:
            is_estimated_weight = True

    display_qty = int(qty) if float(qty).is_integer() else round(qty, 2)
    unit_plural = unit_used
    if display_qty != 1 and unit_used not in {"g", "ml", "tbsp", "tsp"} and not unit_used.endswith("s"):
        unit_plural = f"{unit_used}s"
    formatted_serving = f"{display_qty} {unit_plural}"
    if estimated_grams is not None and unit_used not in {"g", "ml"}:
        formatted_serving = f"{display_qty} {unit_plural} (~{estimated_grams:g}g)"

    return {
        "quantity": display_qty,
        "unit": unit_used,
        "formatted_serving": formatted_serving,
        "servings_count": round(ratio, 4),
        "estimated_grams": estimated_grams,
        "is_estimated_weight": is_estimated_weight,
        "calories": round(food.calories * ratio, 1),
        "protein": round(food.protein * ratio, 1),
        "carbohydrates": round(food.carbohydrates * ratio, 1),
        "fats": round(food.fats * ratio, 1),
        "fiber": round(food.fiber * ratio, 1),
        "sugar": round((food.sugar or 0.0) * ratio, 1),
        "sodium_mg": round((food.sodium_mg or 0.0) * ratio, 1),
    }
