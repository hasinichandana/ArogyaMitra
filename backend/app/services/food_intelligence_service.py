"""Smart calorie tracking, AI food image analysis, and voice food logging service."""

import base64
import json
import logging
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import httpx
from fastapi import status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.database.models import FoodImageAnalysis, FoodItem, FoodLog, User, VoiceFoodLog
from app.repositories.nutrition_repository import NutritionRepository
from app.repositories.user_repository import UserRepository
from app.services.groq_service import GroqService
from app.utils.nutrition_math import compute_profile_nutrition_metrics
from app.utils.portion_math import (
    compute_portion_nutrition,
    resolve_food_serving_options,
)
from app.utils.responses import AppError

logger = logging.getLogger(__name__)

NUMBER_WORDS = {
    "a": 1.0,
    "an": 1.0,
    "one": 1.0,
    "half": 0.5,
    "two": 2.0,
    "three": 3.0,
    "four": 4.0,
    "five": 5.0,
    "six": 6.0,
}


def _normalize_vision_confidence(raw_value: Any, fallback: str = "medium") -> str:
    if isinstance(raw_value, (int, float)):
        val = float(raw_value)
        if val >= 0.8:
            return "high"
        if val >= 0.5:
            return "medium"
        return "low"
    s = str(raw_value or "").strip().lower()
    if s in {"high", "medium", "low"}:
        return s
    try:
        val = float(s)
        if val >= 0.8:
            return "high"
        if val >= 0.5:
            return "medium"
        return "low"
    except ValueError:
        return fallback


def compute_meal_nutrition_score(
    calories: float,
    protein: float,
    carbs: float,
    fats: float,
    fiber: float,
) -> Tuple[int, str, List[str]]:
    """Compute a transparent 0-100 meal nutrition score with clear explanation and swaps."""
    if calories <= 0:
        return 50, "No calorie data detected to evaluate meal balance.", []

    protein_pct = (protein * 4.0 / calories) * 100.0
    fat_pct = (fats * 9.0 / calories) * 100.0
    fiber_per_500 = fiber * (500.0 / max(calories, 100.0))

    score = 55
    reasons: List[str] = []
    suggestions: List[str] = []

    if protein_pct >= 20:
        score += 20
        reasons.append(f"strong protein share ({protein_pct:.0f}% of calories)")
    elif protein_pct >= 14:
        score += 12
        reasons.append(f"moderate protein share ({protein_pct:.0f}% of calories)")
    else:
        score -= 8
        reasons.append(f"low protein density ({protein_pct:.0f}% of calories)")
        suggestions.append("Add a lean protein side such as boiled eggs, curd, paneer, or moong dal.")

    if fiber_per_500 >= 6:
        score += 15
        reasons.append(f"high dietary fiber ({fiber:.1f}g)")
    elif fiber_per_500 >= 3:
        score += 8
        reasons.append(f"adequate dietary fiber ({fiber:.1f}g)")
    else:
        score -= 5
        reasons.append(f"low fiber ({fiber:.1f}g)")
        suggestions.append("Include a bowl of cucumber-tomato salad or seasonal vegetables for fiber.")

    if 15 <= fat_pct <= 35:
        score += 10
        reasons.append("balanced fat proportion")
    elif fat_pct > 45:
        score -= 10
        reasons.append(f"elevated fat share ({fat_pct:.0f}% of calories)")
        suggestions.append("Reduce excess oil, ghee, or fried sides to balance meal energy density.")

    if calories > 900:
        score -= 6
        suggestions.append("Consider splitting large portions or pairing half the rice/roti with extra vegetables.")

    bounded = max(15, min(98, int(round(score))))
    explanation = (
        f"Score {bounded}/100 based on " + ", ".join(reasons) + ". "
        "Values are estimates derived from detected portions and verified food catalog entries."
    )
    if not suggestions:
        suggestions.append("Well-balanced meal; pair with adequate water intake.")
    return bounded, explanation, suggestions


def _singularize(token: str) -> str:
    if len(token) > 3 and token.endswith("ies"):
        return token[:-3] + "y"
    if len(token) > 3 and token.endswith("es") and not token.endswith(("ses", "ches", "shes")):
        return token[:-2]
    if len(token) > 3 and token.endswith("s") and not token.endswith("ss"):
        return token[:-1]
    return token


def extract_meal_type_from_text(text: str, default: str = "snack") -> Tuple[str, str]:
    """Detect spoken meal category ('for breakfast', 'for lunch', etc.) and strip it for food matching."""
    match = re.search(
        r"\b(?:for|at|during)\s+(breakfast|lunch|dinner|snack|pre[\s_-]?workout|post[\s_-]?workout)\b",
        text,
        flags=re.IGNORECASE,
    )
    if match:
        detected = match.group(1).lower().replace("-", "_").replace(" ", "_")
        cleaned = (text[: match.start()] + text[match.end() :]).strip(" ,.")
        return detected, cleaned
    return default, text


def match_food_in_catalog(
    db: Session,
    user_id: int,
    food_name: str,
) -> Optional[FoodItem]:
    """Match a detected or spoken food phrase against the verified SQLite food_items table."""
    cleaned = re.sub(r"[^a-zA-Z0-9\s]", " ", food_name).strip().lower()
    if not cleaned:
        return None

    all_foods = NutritionRepository.search_foods(db, query="", user_id=user_id, limit=500)
    singular_cleaned = " ".join(_singularize(t) for t in cleaned.split())

    # 1. Exact or substring match across name & regional aliases
    for f in all_foods:
        fname = f.name.lower()
        alias_str = (f.aliases or "").lower()
        if cleaned == fname or singular_cleaned == fname:
            return f
        if alias_str and any(
            cleaned == a.strip() or singular_cleaned == a.strip()
            for a in alias_str.split(",")
        ):
            return f
    for f in all_foods:
        fname = f.name.lower()
        alias_str = (f.aliases or "").lower()
        if cleaned in fname or singular_cleaned in fname or cleaned in alias_str or singular_cleaned in alias_str:
            return f

    # 2. Token overlap scoring
    tokens = [
        _singularize(t)
        for t in cleaned.split()
        if len(t) > 2 and t not in {"with", "and", "bowl", "cup", "plate", "grams", "gram", "piece", "pieces"}
    ]
    if not tokens:
        tokens = [_singularize(t) for t in cleaned.split()]

    best_item: Optional[FoodItem] = None
    best_score = 0.0
    for f in all_foods:
        combined = f"{f.name} {f.aliases or ''}".lower()
        fname_tokens = {_singularize(ft) for ft in re.sub(r"[^a-zA-Z0-9\s]", " ", combined).split()}
        if not fname_tokens:
            continue
        overlap = sum(1 for t in tokens if any(t in ft or ft in t for ft in fname_tokens))
        if overlap > 0:
            score = overlap / max(len(tokens), 1)
            if score > best_score:
                best_score = score
                best_item = f

    return best_item if best_score >= 0.45 else None


class FoodIntelligenceService:
    """Handles smart nutrition summaries, vision food scanning, and voice food parsing."""

    def __init__(self, groq_service: GroqService) -> None:
        self.groq_service = groq_service
        self.settings = get_settings()

    # ------------------------------------------------------------------
    # MODULE 3: SMART CALORIE & MACRO TRACKER SUMMARY
    # ------------------------------------------------------------------
    def get_nutrition_summary(self, db: Session, user: User) -> Dict[str, Any]:
        profile = UserRepository.get_or_create_profile(db, user.id)
        metrics = compute_profile_nutrition_metrics(profile)

        calorie_goal = profile.daily_calorie_goal or metrics.get("recommended_calories") or 2000
        protein_goal = (
            profile.daily_protein_goal
            or metrics.get("protein_target_g")
            or (int(round(profile.weight_kg * 1.6)) if profile.weight_kg else 90)
        )
        fat_goal = metrics.get("fat_target_g") or int(round((calorie_goal * 0.25) / 9.0))
        carbs_goal = metrics.get("carbs_target_g") or max(
            100, int(round((calorie_goal - protein_goal * 4 - fat_goal * 9) / 4.0))
        )
        fiber_goal = 28

        logs = NutritionRepository.list_food_logs(db, user.id, limit=500)
        today = datetime.now(timezone.utc).date()

        today_logs = [l for l in logs if l.logged_at.date() == today]
        consumed = {
            "calories": round(sum(l.calories for l in today_logs), 1),
            "protein": round(sum(l.protein for l in today_logs), 1),
            "carbohydrates": round(sum(l.carbohydrates for l in today_logs), 1),
            "fats": round(sum(l.fats for l in today_logs), 1),
            "fiber": round(sum(l.fiber for l in today_logs), 1),
        }

        meal_wise: Dict[str, Dict[str, Any]] = {}
        for l in today_logs:
            key = (l.meal_type or "snack").strip().lower()
            bucket = meal_wise.setdefault(
                key,
                {
                    "meal_type": key,
                    "calories": 0.0,
                    "protein": 0.0,
                    "carbohydrates": 0.0,
                    "fats": 0.0,
                    "fiber": 0.0,
                    "items_count": 0,
                },
            )
            bucket["calories"] = round(bucket["calories"] + l.calories, 1)
            bucket["protein"] = round(bucket["protein"] + l.protein, 1)
            bucket["carbohydrates"] = round(bucket["carbohydrates"] + l.carbohydrates, 1)
            bucket["fats"] = round(bucket["fats"] + l.fats, 1)
            bucket["fiber"] = round(bucket["fiber"] + l.fiber, 1)
            bucket["items_count"] += 1

        # 7-day history (oldest -> today)
        weekly_history: List[Dict[str, Any]] = []
        for offset in range(6, -1, -1):
            d = today - timedelta(days=offset)
            day_logs = [l for l in logs if l.logged_at.date() == d]
            weekly_history.append(
                {
                    "date": d.isoformat(),
                    "calories": round(sum(l.calories for l in day_logs), 1),
                    "protein": round(sum(l.protein for l in day_logs), 1),
                    "carbohydrates": round(sum(l.carbohydrates for l in day_logs), 1),
                    "fats": round(sum(l.fats for l in day_logs), 1),
                    "fiber": round(sum(l.fiber for l in day_logs), 1),
                    "logs_count": len(day_logs),
                }
            )

        return {
            "date": today.isoformat(),
            "goals": {
                "calories": calorie_goal,
                "protein": protein_goal,
                "carbohydrates": carbs_goal,
                "fats": fat_goal,
                "fiber": fiber_goal,
                "biometrics_complete": metrics["has_complete_biometrics"],
            },
            "consumed": consumed,
            "remaining_calories": round(max(0.0, calorie_goal - consumed["calories"]), 1),
            "meal_wise": list(meal_wise.values()),
            "weekly_history": weekly_history,
            "weekly_average_calories": round(
                sum(d["calories"] for d in weekly_history) / 7.0, 1
            ),
        }

    # ------------------------------------------------------------------
    # MODULE 1: AI FOOD IMAGE SCANNER
    # ------------------------------------------------------------------
    def _identify_foods_via_vision(
        self,
        image_bytes: bytes,
        mime_type: str,
        meal_hint: str = "",
    ) -> Tuple[str, List[Dict[str, Any]]]:
        """Identify foods & portions from image bytes using Gemini Vision or Groq Vision."""
        b64 = base64.b64encode(image_bytes).decode("utf-8")
        prompt = (
            "Identify all visible food items in this meal photo. "
            "Return ONLY valid JSON with key 'items' as an array of objects, each having:\n"
            '- "food_name": concise common dish/food name (e.g., "Steamed White Rice", "Moong Dal", "Boiled Eggs")\n'
            '- "estimated_serving": human-readable serving estimate (e.g., "1 bowl (180g)", "2 pieces")\n'
            '- "quantity": numeric amount in the natural unit (e.g., 1, 2, 150)\n'
            '- "unit": short natural unit ("piece", "cup", "bowl", "g", "ml", or "serving")\n'
            '- "calories": estimated calories (kcal) for ONE unit/serving\n'
            '- "protein": estimated protein grams for ONE unit/serving\n'
            '- "carbohydrates": estimated carbs grams for ONE unit/serving\n'
            '- "fats": estimated fat grams for ONE unit/serving\n'
            '- "confidence": one of "high", "medium", or "low"\n'
            + (f"\nUser note about the meal: {meal_hint}" if meal_hint else "")
        )

        # 1. Try Google Gemini Vision API if configured
        if self.settings.GEMINI_API_KEY and self.settings.GEMINI_API_KEY.strip():
            url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/"
                f"{self.settings.GEMINI_VISION_MODEL}:generateContent"
            )
            payload = {
                "contents": [
                    {
                        "parts": [
                            {"text": prompt},
                            {"inline_data": {"mime_type": mime_type, "data": b64}},
                        ]
                    }
                ],
                "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2},
            }
            try:
                with httpx.Client(timeout=self.settings.GROQ_TIMEOUT_SECONDS) as client:
                    resp = client.post(
                        url,
                        params={"key": self.settings.GEMINI_API_KEY.strip()},
                        json=payload,
                    )
                if resp.status_code >= 400:
                    raise AppError(
                        message="Vision provider failed to analyze the food image.",
                        status_code=status.HTTP_502_BAD_GATEWAY,
                        errors={"vision": f"Gemini status {resp.status_code}"},
                    )
                data = resp.json()
                text = data["candidates"][0]["content"]["parts"][0]["text"]
                parsed = self.groq_service._extract_json(text)
                items = parsed.get("items") or []
                if isinstance(items, list) and items:
                    return f"gemini:{self.settings.GEMINI_VISION_MODEL}", items
            except AppError:
                raise
            except Exception as exc:
                raise AppError(
                    message="Unable to complete food image analysis.",
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    errors={"vision": str(exc)},
                ) from exc

        # 2. Try Groq Vision Model if explicitly configured
        if self.settings.GROQ_VISION_MODEL and self.settings.GROQ_VISION_MODEL.strip():
            model_name = self.settings.GROQ_VISION_MODEL.strip()
            try:
                raw = self.groq_service._post_chat_completion(
                    {
                        "model": model_name,
                        "messages": [
                            {
                                "role": "user",
                                "content": [
                                    {"type": "text", "text": prompt},
                                    {
                                        "type": "image_url",
                                        "image_url": {"url": f"data:{mime_type};base64,{b64}"},
                                    },
                                ],
                            }
                        ],
                        "temperature": 0.2,
                        "max_completion_tokens": 1200,
                    }
                )
                content = str(raw["choices"][0]["message"]["content"])
                parsed = self.groq_service._extract_json(content)
                items = parsed.get("items") or []
                if isinstance(items, list) and items:
                    return f"groq:{model_name}", items
                raise AppError(
                    message="Groq vision model analyzed the photo but detected no recognizable food items.",
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    errors={"vision": "Empty food items returned by vision model"},
                )
            except AppError:
                raise
            except Exception as exc:
                raise AppError(
                    message=f"Groq vision provider ({model_name}) failed to analyze the food image. Please verify the image and try again.",
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    errors={"vision": str(exc)},
                ) from exc

        raise AppError(
            message=(
                "Food image vision model is not configured. Set GEMINI_API_KEY (recommended) "
                "or GROQ_VISION_MODEL in backend .env to enable camera/photo recognition."
            ),
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            errors={"vision": "No vision API key/model configured"},
        )

    def _enrich_detected_items(
        self,
        db: Session,
        user_id: int,
        raw_items: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        """Ground detected food items against SQLite food_items database using clean units."""
        enriched: List[Dict[str, Any]] = []
        for idx, item in enumerate(raw_items):
            name = str(item.get("food_name") or item.get("name") or "").strip()
            if not name:
                continue

            raw_qty = item.get("quantity")
            raw_unit = item.get("unit")
            if raw_qty is None:
                raw_qty = item.get("portion_multiplier") or 1.0
            qty = max(0.05, min(2000.0, float(raw_qty)))

            matched = match_food_in_catalog(db, user_id, name)
            if matched is not None:
                # Default to human-readable unit without inventing decimal multipliers
                calc = compute_portion_nutrition(matched, quantity=qty, unit=raw_unit)
                options = resolve_food_serving_options(matched)
                base_unit_grams = None
                for opt in options:
                    if str(opt.get("unit", "")).lower().rstrip("s") == str(calc["unit"]).lower().rstrip("s"):
                        base_unit_grams = opt.get("grams")
                        break
                # Compute per-1-unit baseline macros for clean frontend live recalculation
                per_one = compute_portion_nutrition(matched, quantity=1.0, unit=calc["unit"])

                confidence = _normalize_vision_confidence(
                    item.get("confidence"),
                    fallback="high" if str(matched.data_confidence or "verified").lower() == "verified" else "medium",
                )
                enriched.append(
                    {
                        "temp_id": f"item-{idx}-{matched.id}",
                        "food_item_id": matched.id,
                        "detected_name": name,
                        "matched_name": matched.name,
                        "quantity": calc["quantity"],
                        "unit": calc["unit"],
                        "serving_size": calc["formatted_serving"],
                        "serving_options": options,
                        "serving_grams": matched.serving_grams,
                        "unit_grams": base_unit_grams,
                        "estimated_grams": calc["estimated_grams"],
                        "is_estimated_weight": calc["is_estimated_weight"],
                        "portion_multiplier": calc["quantity"],
                        "base_calories": per_one["calories"],
                        "base_protein": per_one["protein"],
                        "base_carbohydrates": per_one["carbohydrates"],
                        "base_fats": per_one["fats"],
                        "base_fiber": per_one["fiber"],
                        "base_sugar": per_one["sugar"],
                        "base_sodium_mg": per_one["sodium_mg"],
                        "calories": calc["calories"],
                        "protein": calc["protein"],
                        "carbohydrates": calc["carbohydrates"],
                        "fats": calc["fats"],
                        "fiber": calc["fiber"],
                        "sugar": calc["sugar"],
                        "sodium_mg": calc["sodium_mg"],
                        "image_url": matched.image_url or None,
                        "data_source": matched.data_source,
                        "confidence": confidence,
                        "estimation_warning": (
                            "Portion weight is estimated against standard catalog values."
                            if calc["is_estimated_weight"]
                            else "Calculated from verified gram/serving conversion."
                        ),
                        "source": "verified_food_db",
                    }
                )
            else:
                base_cal = float(item.get("calories") or 0)
                confidence = _normalize_vision_confidence(
                    item.get("confidence"),
                    fallback="medium" if base_cal > 0 else "low",
                )
                enriched.append(
                    {
                        "temp_id": f"item-{idx}-unmatched",
                        "food_item_id": None,
                        "detected_name": name,
                        "matched_name": name,
                        "quantity": qty,
                        "unit": raw_unit or "serving",
                        "serving_size": str(item.get("estimated_serving") or f"{qty:g} {raw_unit or 'serving'}"),
                        "serving_options": [],
                        "serving_grams": None,
                        "estimated_grams": None,
                        "is_estimated_weight": True,
                        "portion_multiplier": qty,
                        "base_calories": base_cal,
                        "base_protein": float(item.get("protein") or 0),
                        "base_carbohydrates": float(item.get("carbohydrates") or 0),
                        "base_fats": float(item.get("fats") or 0),
                        "base_fiber": float(item.get("fiber") or 0),
                        "calories": round(base_cal * qty, 1),
                        "protein": round(float(item.get("protein") or 0) * qty, 1),
                        "carbohydrates": round(float(item.get("carbohydrates") or 0) * qty, 1),
                        "fats": round(float(item.get("fats") or 0) * qty, 1),
                        "fiber": round(float(item.get("fiber") or 0) * qty, 1),
                        "image_url": None,
                        "data_source": "Estimated",
                        "confidence": confidence,
                        "estimation_warning": "Not found in verified food catalog — AI estimated values; review before saving.",
                        "source": "unmatched_estimate",
                    }
                )
        return enriched

    def analyze_food_image(
        self,
        db: Session,
        user: User,
        image_bytes: bytes,
        filename: str,
        mime_type: str,
        meal_type: str = "lunch",
        meal_hint: str = "",
    ) -> Dict[str, Any]:
        """Analyze meal photo and return editable preview WITHOUT saving scan history yet."""
        provider, raw_items = self._identify_foods_via_vision(
            image_bytes=image_bytes,
            mime_type=mime_type,
            meal_hint=meal_hint,
        )
        enriched = self._enrich_detected_items(db, user.id, raw_items)
        if not enriched:
            raise AppError(
                message="No recognizable food items were detected in the image.",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                errors={"image": "No food detected"},
            )

        total_cal = round(sum(i["calories"] for i in enriched), 1)
        total_p = round(sum(i["protein"] for i in enriched), 1)
        total_c = round(sum(i["carbohydrates"] for i in enriched), 1)
        total_f = round(sum(i["fats"] for i in enriched), 1)
        total_fib = round(sum(i["fiber"] for i in enriched), 1)

        score, explanation, suggestions = compute_meal_nutrition_score(
            total_cal, total_p, total_c, total_f, total_fib
        )

        return {
            "id": None,
            "image_filename": filename[:255],
            "meal_type": meal_type,
            "vision_provider": provider,
            "detected_items": enriched,
            "total_calories": total_cal,
            "total_protein": total_p,
            "total_carbohydrates": total_c,
            "total_fats": total_f,
            "total_fiber": total_fib,
            "nutrition_score": score,
            "score_explanation": explanation,
            "suggestions": suggestions,
            "saved_to_logs": False,
            "is_estimate": True,
            "estimation_warning": (
                "AI food image nutrition & portion sizes are estimates. Review items and click Confirm & Save to record."
            ),
        }

    def confirm_image_scan_to_logs(
        self,
        db: Session,
        user: User,
        meal_type: str,
        items: List[Dict[str, Any]],
        image_filename: str = "meal.jpg",
        vision_provider: str = "gemini",
        analysis_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Save confirmed food image analysis to scan history and food_logs."""
        record: Optional[FoodImageAnalysis] = None
        if analysis_id is not None:
            record = (
                db.query(FoodImageAnalysis)
                .filter(
                    FoodImageAnalysis.id == analysis_id,
                    FoodImageAnalysis.user_id == user.id,
                )
                .first()
            )
            if record is None:
                raise AppError(
                    message="Food image analysis record not found.",
                    status_code=status.HTTP_404_NOT_FOUND,
                    errors={"analysis_id": "Not found"},
                )

        saved_logs = []
        recalculated_items = []
        for item in items:
            mult = max(0.1, min(20.0, float(item.get("portion_multiplier") or 1.0)))
            food_item_id = item.get("food_item_id")
            if food_item_id:
                catalog_item = NutritionRepository.get_food_by_id(
                    db, int(food_item_id), user_id=user.id
                )
            else:
                catalog_item = match_food_in_catalog(
                    db, user.id, str(item.get("matched_name") or item.get("detected_name") or "")
                )

            if catalog_item is not None:
                cals = round(catalog_item.calories * mult, 1)
                prot = round(catalog_item.protein * mult, 1)
                carbs = round(catalog_item.carbohydrates * mult, 1)
                fats = round(catalog_item.fats * mult, 1)
                fiber = round(catalog_item.fiber * mult, 1)
                fname = catalog_item.name
                serving = str(item.get("serving_size") or f"{mult:g} x {catalog_item.serving_size}")
                fid = catalog_item.id
            else:
                cals = round(float(item.get("base_calories") or item.get("calories") or 0) * mult, 1)
                prot = round(float(item.get("base_protein") or item.get("protein") or 0) * mult, 1)
                carbs = round(float(item.get("base_carbohydrates") or item.get("carbohydrates") or 0) * mult, 1)
                fats = round(float(item.get("base_fats") or item.get("fats") or 0) * mult, 1)
                fiber = round(float(item.get("base_fiber") or item.get("fiber") or 0) * mult, 1)
                fname = str(item.get("matched_name") or item.get("detected_name") or "Scanned Food").strip()
                serving = str(item.get("serving_size") or f"{mult:g} x 1 serving")
                fid = None

            recalculated_items.append(
                {
                    **item,
                    "food_item_id": fid,
                    "matched_name": fname,
                    "serving_size": serving,
                    "portion_multiplier": mult,
                    "calories": cals,
                    "protein": prot,
                    "carbohydrates": carbs,
                    "fats": fats,
                    "fiber": fiber,
                }
            )
            log = NutritionRepository.create_food_log(
                db,
                user.id,
                {
                    "food_item_id": fid,
                    "food_name": fname,
                    "meal_type": meal_type,
                    "serving_size": serving,
                    "servings_count": mult,
                    "calories": cals,
                    "protein": prot,
                    "carbohydrates": carbs,
                    "fats": fats,
                    "fiber": fiber,
                },
            )
            saved_logs.append(log.id)

        total_cal = round(sum(i["calories"] for i in recalculated_items), 1)
        total_p = round(sum(i["protein"] for i in recalculated_items), 1)
        total_c = round(sum(i["carbohydrates"] for i in recalculated_items), 1)
        total_f = round(sum(i["fats"] for i in recalculated_items), 1)
        total_fib = round(sum(i["fiber"] for i in recalculated_items), 1)
        score, explanation, suggestions = compute_meal_nutrition_score(
            total_cal, total_p, total_c, total_f, total_fib
        )

        if record is None:
            record = FoodImageAnalysis(
                user_id=user.id,
                image_filename=image_filename[:255],
                meal_type=meal_type,
                vision_provider=vision_provider[:60],
                detected_items_json=recalculated_items,
                total_calories=total_cal,
                total_protein=total_p,
                total_carbs=total_c,
                total_fats=total_f,
                total_fiber=total_fib,
                nutrition_score=score,
                score_explanation=explanation,
                suggestions_json=suggestions,
                saved_to_logs=True,
            )
            db.add(record)
        else:
            record.meal_type = meal_type
            record.detected_items_json = recalculated_items
            record.total_calories = total_cal
            record.total_protein = total_p
            record.total_carbs = total_c
            record.total_fats = total_f
            record.total_fiber = total_fib
            record.nutrition_score = score
            record.score_explanation = explanation
            record.suggestions_json = suggestions
            record.saved_to_logs = True

        db.commit()
        db.refresh(record)
        return {"analysis": record, "saved_food_log_ids": saved_logs}

    def save_image_analysis_to_logs(
        self,
        db: Session,
        user: User,
        analysis_id: int,
        meal_type: str,
        items: List[Dict[str, Any]],
    ) -> Dict[str, Any]:
        return self.confirm_image_scan_to_logs(
            db=db,
            user=user,
            meal_type=meal_type,
            items=items,
            analysis_id=analysis_id,
        )

    # ------------------------------------------------------------------
    # MODULE 2: VOICE-BASED FOOD LOGGING
    # ------------------------------------------------------------------
    def transcribe_audio_with_groq(self, audio_bytes: bytes, filename: str) -> str:
        """Transcribe recorded audio using Groq Whisper model."""
        self.groq_service._ensure_configured()
        url = f"{self.settings.GROQ_BASE_URL}/audio/transcriptions"
        headers = {"Authorization": f"Bearer {self.settings.GROQ_API_KEY}"}
        files = {"file": (filename or "voice.webm", audio_bytes, "audio/webm")}
        data = {"model": self.settings.GROQ_WHISPER_MODEL, "language": "en"}

        try:
            with httpx.Client(timeout=self.settings.GROQ_TIMEOUT_SECONDS) as client:
                resp = client.post(url, headers=headers, files=files, data=data)
            if resp.status_code >= 400:
                raise AppError(
                    message="Voice transcription failed.",
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    errors={"voice": f"Whisper status {resp.status_code}"},
                )
            text = str(resp.json().get("text") or "").strip()
            if not text:
                raise AppError(
                    message="Could not hear any food description in the audio.",
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    errors={"voice": "Empty transcription"},
                )
            return text
        except AppError:
            raise
        except Exception as exc:
            raise AppError(
                message="Voice transcription request failed.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                errors={"voice": str(exc)},
            ) from exc

    @staticmethod
    def _fallback_rule_parse_voice(transcript: str) -> List[Dict[str, Any]]:
        """Deterministic fallback parser for phrases like 'two idlis and one cup of sambar'."""
        cleaned = re.sub(
            r"^(i ate|i had|add|log|please log|record|breakfast|lunch|dinner)\s+",
            "",
            transcript.strip(),
            flags=re.IGNORECASE,
        )
        clauses = [c.strip() for c in re.split(r"\band\b|,", cleaned, flags=re.IGNORECASE) if c.strip()]
        parsed: List[Dict[str, Any]] = []
        for clause in clauses:
            qty = 1.0
            tokens = clause.lower().split()
            unit_word = ""
            food_tokens: List[str] = []

            idx = 0
            while idx < len(tokens):
                tok = tokens[idx]
                if idx == 0:
                    if tok in NUMBER_WORDS:
                        qty = NUMBER_WORDS[tok]
                        idx += 1
                        continue
                    # Support attached number+unit like '150g' or '200ml'
                    m_att = re.match(r"^(\d+(?:\.\d+)?)(g|grams?|ml)$", tok)
                    if m_att:
                        qty = float(m_att.group(1))
                        unit_word = "ml" if m_att.group(2) == "ml" else "g"
                        idx += 1
                        continue
                    try:
                        qty = float(tok)
                        idx += 1
                        continue
                    except ValueError:
                        pass
                if tok in {"grams", "gram", "g"}:
                    unit_word = "g"
                    idx += 1
                    continue
                if tok in {"ml", "milliliter", "milliliters"}:
                    unit_word = "ml"
                    idx += 1
                    continue
                if tok in {"cup", "cups", "bowl", "bowls", "plate", "plates", "piece", "pieces", "of", "glass", "glasses", "tbsp", "tsp", "slice", "slices"}:
                    if tok != "of" and not unit_word:
                        unit_word = tok.rstrip("s") if tok != "glass" and tok != "glasses" else "glass"
                    idx += 1
                    continue
                food_tokens.append(tok)
                idx += 1

            food_phrase = " ".join(food_tokens).strip() or clause
            if not unit_word:
                unit_word = "piece" if qty != 1.0 or any(w in food_phrase for w in ("apple", "banana", "idli", "egg", "roti", "dosa", "vada", "orange")) else "serving"

            serving_label = f"{qty:g} {unit_word}"
            parsed.append(
                {
                    "food_name": food_phrase,
                    "quantity": qty,
                    "unit": unit_word,
                    "estimated_serving": serving_label,
                    "portion_multiplier": qty,
                }
            )
        return parsed

    def parse_voice_food(
        self,
        db: Session,
        user: User,
        transcript: str,
        meal_type: str = "snack",
    ) -> VoiceFoodLog:
        detected_meal_type, cleaned_transcript = extract_meal_type_from_text(
            transcript.strip(), default=meal_type
        )
        raw_items: List[Dict[str, Any]] = []
        if self.settings.GROQ_API_KEY and self.settings.GROQ_API_KEY.strip():
            try:
                ai_parsed = self.groq_service.generate_json(
                    system_prompt=(
                        "Extract food items, exact user-spoken numeric quantity, natural unit, and meal category.\n"
                        "CRITICAL RULES:\n"
                        "- Never convert user counts into decimals like 2.35.\n"
                        "- For 'two apples' -> quantity=2, unit='piece'.\n"
                        "- For 'half apple' -> quantity=0.5, unit='piece'.\n"
                        "- For '150 grams chicken' -> quantity=150, unit='g'.\n"
                        "- For '200 ml milk' -> quantity=200, unit='ml'.\n"
                        "- For 'two idlis' -> quantity=2, unit='piece'.\n"
                        "- For 'one cup sambar' -> quantity=1, unit='cup'."
                    ),
                    user_prompt=(
                        f"Spoken food log: {transcript!r}\n"
                        "Return JSON with:\n"
                        '- "meal_type": one of "breakfast", "lunch", "dinner", "snack" if mentioned\n'
                        '- "items": array of objects with "food_name" (string), "quantity" (number), "unit" (string e.g. "piece", "cup", "bowl", "g", "ml")'
                    ),
                    temperature=0.1,
                    max_tokens=800,
                )
                if isinstance(ai_parsed.get("items"), list):
                    raw_items = ai_parsed["items"]
                if ai_parsed.get("meal_type") and detected_meal_type == meal_type:
                    cand = str(ai_parsed["meal_type"]).strip().lower()
                    if cand in {"breakfast", "lunch", "dinner", "snack"}:
                        detected_meal_type = cand
            except Exception:
                raw_items = []

        if not raw_items:
            raw_items = self._fallback_rule_parse_voice(cleaned_transcript or transcript)

        enriched = self._enrich_detected_items(db, user.id, raw_items)
        record = VoiceFoodLog(
            user_id=user.id,
            raw_transcript=transcript.strip(),
            parsed_items_json=enriched,
            meal_type=detected_meal_type,
            confirmed=False,
        )
        db.add(record)
        db.commit()
        db.refresh(record)
        return record

    def confirm_voice_log(
        self,
        db: Session,
        user: User,
        voice_log_id: int,
        meal_type: str,
        items: List[Dict[str, Any]],
    ) -> Dict[str, Any]:
        record = (
            db.query(VoiceFoodLog)
            .filter(VoiceFoodLog.id == voice_log_id, VoiceFoodLog.user_id == user.id)
            .first()
        )
        if record is None:
            raise AppError(
                message="Voice food log draft not found.",
                status_code=status.HTTP_404_NOT_FOUND,
                errors={"voice_log_id": "Not found"},
            )

        created_ids: List[int] = []
        saved_items: List[Dict[str, Any]] = []
        for item in items:
            raw_qty = item.get("quantity") if item.get("quantity") is not None else (item.get("portion_multiplier") or 1.0)
            qty = max(0.05, min(2000.0, float(raw_qty)))
            unit = item.get("unit")
            fid = item.get("food_item_id")
            catalog_item = (
                NutritionRepository.get_food_by_id(db, int(fid), user_id=user.id)
                if fid
                else match_food_in_catalog(
                    db, user.id, str(item.get("matched_name") or item.get("detected_name") or "")
                )
            )
            if catalog_item is not None:
                calc = compute_portion_nutrition(catalog_item, quantity=qty, unit=unit)
                cals = calc["calories"]
                prot = calc["protein"]
                carbs = calc["carbohydrates"]
                fats = calc["fats"]
                fiber = calc["fiber"]
                sugar = calc["sugar"]
                sod = calc["sodium_mg"]
                fname = catalog_item.name
                serving = calc["formatted_serving"]
                resolved_fid = catalog_item.id
                unit_lbl = calc["unit"]
                est_grams = calc["estimated_grams"]
                img_url = catalog_item.image_url or "/images/foods/default_food.svg"
            else:
                cals = round(float(item.get("base_calories") or item.get("calories") or 0) * qty, 1)
                prot = round(float(item.get("base_protein") or item.get("protein") or 0) * qty, 1)
                carbs = round(float(item.get("base_carbohydrates") or item.get("carbohydrates") or 0) * qty, 1)
                fats = round(float(item.get("base_fats") or item.get("fats") or 0) * qty, 1)
                fiber = round(float(item.get("base_fiber") or item.get("fiber") or 0) * qty, 1)
                sugar = 0.0
                sod = 0.0
                fname = str(item.get("matched_name") or item.get("detected_name") or "Voice Food").strip()
                unit_lbl = unit or "serving"
                serving = f"{qty:g} {unit_lbl}"
                est_grams = None
                resolved_fid = None
                img_url = "/images/foods/default_food.svg"

            log = NutritionRepository.create_food_log(
                db,
                user.id,
                {
                    "food_item_id": resolved_fid,
                    "food_name": fname,
                    "meal_type": meal_type,
                    "serving_size": serving,
                    "servings_count": qty,
                    "unit_label": unit_lbl,
                    "estimated_grams": est_grams,
                    "calories": cals,
                    "protein": prot,
                    "carbohydrates": carbs,
                    "fats": fats,
                    "fiber": fiber,
                    "sugar": sugar,
                    "sodium_mg": sod,
                    "image_url": img_url,
                },
            )
            created_ids.append(log.id)
            saved_items.append({**item, "matched_name": fname, "quantity": qty, "unit": unit_lbl, "calories": cals, "protein": prot})

        record.meal_type = meal_type
        record.parsed_items_json = saved_items
        record.confirmed = True
        db.commit()
        db.refresh(record)

        return {"voice_log": record, "saved_food_log_ids": created_ids}
