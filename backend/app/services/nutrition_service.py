"""Nutrition search and AI Mess Assistant recommendation service."""

import json
from typing import Any, Dict, List

from fastapi import status
from sqlalchemy.orm import Session

from app.database.models import MessMenuItem, User
from app.database.schemas import MessRecommendRequest
from app.repositories.nutrition_repository import NutritionRepository
from app.repositories.user_repository import UserRepository
from app.services.groq_service import GroqService
from app.utils.portion_math import resolve_food_serving_options
from app.utils.responses import AppError


class NutritionService:
    """Handles food catalog search and grounded AI mess menu recommendations."""

    def __init__(self, groq_service: GroqService) -> None:
        self.groq_service = groq_service

    def search_foods(
        self,
        db: Session,
        query: str = "",
        category: str | None = None,
        user_id: int | None = None,
        limit: int = 250,
        offset: int = 0,
    ) -> List[Dict[str, Any]]:
        items = NutritionRepository.search_foods(
            db, query=query, category=category, user_id=user_id, limit=limit, offset=offset
        )
        return [
            {
                "id": item.id,
                "name": item.name,
                "category": item.category,
                "serving_size": item.serving_size,
                "calories": item.calories,
                "protein": item.protein,
                "carbohydrates": item.carbohydrates,
                "fats": item.fats,
                "fiber": item.fiber,
                "sugar": item.sugar or 0.0,
                "sodium_mg": item.sodium_mg or 0.0,
                "approximate_cost": item.approximate_cost,
                "aliases": item.aliases,
                "base_unit": item.base_unit,
                "base_serving_amount": item.base_serving_amount,
                "base_serving_unit": item.base_serving_unit,
                "serving_grams": item.serving_grams,
                "serving_options": resolve_food_serving_options(item),
                "image_url": item.image_url or "/images/foods/default_food.svg",
                "data_source": item.data_source,
                "data_confidence": item.data_confidence,
                "is_custom": item.is_custom,
            }
            for item in items
        ]

    def recommend_mess_meals(
        self,
        db: Session,
        user: User,
        req: MessRecommendRequest,
    ) -> Dict[str, Any]:
        profile = UserRepository.get_or_create_profile(db, user.id)
        menu_items: List[MessMenuItem] = NutritionRepository.list_mess_menu(
            db,
            available_day=req.available_day,
            meal_type=req.meal_type,
        )
        if not menu_items:
            raise AppError(
                message="No mess menu items found for the requested day or meal type.",
                status_code=status.HTTP_404_NOT_FOUND,
                errors={"mess_menu": "No matching menu items"},
            )

        catalog = [
            {
                "id": m.id,
                "food_name": m.food_name,
                "meal_type": m.meal_type,
                "serving_size": m.serving_size,
                "calories": m.calories,
                "protein": m.protein,
                "carbohydrates": m.carbohydrates,
                "fats": m.fats,
                "approximate_cost": m.approximate_cost,
                "available_day": m.available_day,
            }
            for m in menu_items
        ]
        valid_ids = {m.id: m for m in menu_items}
        valid_names = {m.food_name.lower(): m for m in menu_items}

        goal = req.fitness_goal or profile.fitness_goal or "general_fitness"
        dietary_pref = req.dietary_preference or profile.dietary_preference or "any"
        max_budget = req.max_budget or profile.daily_food_budget

        system_prompt = (
            "You are ArogyaMitra Mess Assistant. Recommend meals ONLY from the provided mess_menu catalog. "
            "NEVER invent, rename, or fabricate food items that are not in the provided catalog."
        )
        user_prompt = (
            f"User goal: {goal}\n"
            f"Dietary preference: {dietary_pref}\n"
            f"Max budget (INR): {max_budget if max_budget is not None else 'flexible'}\n\n"
            f"Available Mess Menu Catalog:\n{json.dumps(catalog, ensure_ascii=False)}\n\n"
            "Return JSON with:\n"
            '- "summary": string explaining why these choices fit the goal and dietary preference\n'
            '- "recommended_item_ids": array of integer IDs from the catalog\n'
            '- "meal_reasoning": object mapping each chosen food_name to a brief coaching note\n'
        )

        ai_out = self.groq_service.generate_json(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            temperature=0.2,
            max_tokens=1000,
        )

        # Strictly ground recommendations against existing database records
        chosen_items: List[MessMenuItem] = []
        seen_ids = set()
        for raw_id in ai_out.get("recommended_item_ids") or []:
            try:
                item_id = int(raw_id)
            except (TypeError, ValueError):
                continue
            if item_id in valid_ids and item_id not in seen_ids:
                chosen_items.append(valid_ids[item_id])
                seen_ids.add(item_id)

        # Secondary name-based grounding if model returned names instead of IDs
        if not chosen_items and isinstance(ai_out.get("meal_reasoning"), dict):
            for name in ai_out["meal_reasoning"].keys():
                match = valid_names.get(str(name).strip().lower())
                if match and match.id not in seen_ids:
                    chosen_items.append(match)
                    seen_ids.add(match.id)

        # Fallback to top menu items respecting budget if AI returned ungrounded IDs
        if not chosen_items:
            for item in menu_items:
                if max_budget is None or item.approximate_cost <= max_budget:
                    chosen_items.append(item)
                    if len(chosen_items) >= 3:
                        break

        reasoning = ai_out.get("meal_reasoning") if isinstance(ai_out.get("meal_reasoning"), dict) else {}
        recommendations = [
            {
                "id": item.id,
                "food_name": item.food_name,
                "meal_type": item.meal_type,
                "serving_size": item.serving_size,
                "calories": item.calories,
                "protein": item.protein,
                "carbohydrates": item.carbohydrates,
                "fats": item.fats,
                "approximate_cost": item.approximate_cost,
                "available_day": item.available_day,
                "reason": reasoning.get(item.food_name, "Balanced match from available mess menu."),
            }
            for item in chosen_items
        ]

        return {
            "summary": str(ai_out.get("summary") or "Recommended meals selected strictly from the available mess menu."),
            "total_calories": round(sum(i.calories for i in chosen_items), 1),
            "total_protein": round(sum(i.protein for i in chosen_items), 1),
            "total_cost": round(sum(i.approximate_cost for i in chosen_items), 2),
            "recommendations": recommendations,
        }
