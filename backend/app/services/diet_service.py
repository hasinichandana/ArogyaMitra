"""AI Budget Diet Planner service."""

import json
from typing import Any, Dict, List

from fastapi import status
from sqlalchemy.orm import Session

from app.database.models import DietPlan, User, UserProfile
from app.database.schemas import DietGenerateRequest
from app.repositories.nutrition_repository import NutritionRepository
from app.repositories.user_repository import UserRepository
from app.services.groq_service import GroqService
from app.utils.nutrition_math import compute_profile_nutrition_metrics
from app.utils.responses import AppError


def _estimate_target_calories(profile: UserProfile, fitness_goal: str, activity_level: str) -> int:
    """Compute validated calorie target using Mifflin-St Jeor, falling back safely if profile is partial."""
    metrics = compute_profile_nutrition_metrics(
        profile, fitness_goal=fitness_goal, activity_level=activity_level
    )
    if metrics["recommended_calories"] is not None:
        return int(metrics["recommended_calories"])
    goal_lower = fitness_goal.lower()
    if any(k in goal_lower for k in ["loss", "cut", "lean", "fat"]):
        return 1750
    if any(k in goal_lower for k in ["gain", "bulk", "muscle", "mass"]):
        return 2450
    return 2050


def _normalize_meal(meal: Dict[str, Any], idx: int, scale: float = 1.0) -> Dict[str, Any]:
    calories = float(meal.get("estimated_calories") or meal.get("calories") or 0) * scale
    protein = float(meal.get("protein") or 0) * scale
    carbs = float(meal.get("carbohydrates") or meal.get("carbs") or 0) * scale
    fat = float(meal.get("fat") or meal.get("fats") or 0) * scale
    cost = float(meal.get("approximate_cost") or meal.get("cost") or 0) * scale

    food_items = meal.get("food_items") or []
    if isinstance(food_items, str):
        food_items = [food_items]
    serving_sizes = meal.get("serving_sizes") or []
    if isinstance(serving_sizes, str):
        serving_sizes = [serving_sizes]
    substitutions = meal.get("substitutions") or []
    if isinstance(substitutions, str):
        substitutions = [substitutions]

    return {
        "meal_type": str(meal.get("meal_type") or f"Meal {idx}"),
        "food_items": food_items,
        "serving_sizes": serving_sizes,
        "estimated_calories": round(calories, 1),
        "protein": round(protein, 1),
        "carbohydrates": round(carbs, 1),
        "fat": round(fat, 1),
        "approximate_cost": round(cost, 2),
        "substitutions": substitutions,
        "preparation_instructions": str(
            meal.get("preparation_instructions")
            or meal.get("instructions")
            or "Prepare fresh with minimal oil and balanced spices."
        ),
    }


def _normalize_diet_plan(
    raw: Dict[str, Any],
    default_title: str,
    budget: float,
    goal: str,
    dietary_preference: str,
    plan_period: str = "daily",
    portion_scale: float = 1.0,
) -> Dict[str, Any]:
    raw_days = raw.get("weekly_plan")
    raw_meals = raw.get("meals")

    weekly_plan: List[Dict[str, Any]] = []
    if isinstance(raw_days, list) and len(raw_days) > 0:
        for d_idx, day_obj in enumerate(raw_days, start=1):
            if not isinstance(day_obj, dict):
                continue
            d_meals = [
                _normalize_meal(m, idx, scale=portion_scale)
                for idx, m in enumerate(day_obj.get("meals") or [], start=1)
                if isinstance(m, dict)
            ]
            if not d_meals:
                continue
            weekly_plan.append(
                {
                    "day": str(day_obj.get("day") or f"Day {d_idx}"),
                    "meals": d_meals,
                    "day_totals": {
                        "calories": round(sum(m["estimated_calories"] for m in d_meals), 1),
                        "protein_g": round(sum(m["protein"] for m in d_meals), 1),
                        "carbohydrates_g": round(sum(m["carbohydrates"] for m in d_meals), 1),
                        "fat_g": round(sum(m["fat"] for m in d_meals), 1),
                        "approximate_cost": round(sum(m["approximate_cost"] for m in d_meals), 2),
                    },
                }
            )
        meals = weekly_plan[0]["meals"] if weekly_plan else []
    elif isinstance(raw_meals, list) and len(raw_meals) > 0:
        meals = [
            _normalize_meal(m, idx, scale=portion_scale)
            for idx, m in enumerate(raw_meals, start=1)
            if isinstance(m, dict)
        ]
    else:
        raise AppError(
            message="Generated diet plan did not contain valid meals.",
            status_code=status.HTTP_502_BAD_GATEWAY,
            errors={"diet": "Missing meals in AI response"},
        )

    if not meals:
        raise AppError(
            message="Generated diet plan contained no valid meal entries.",
            status_code=status.HTTP_502_BAD_GATEWAY,
            errors={"diet": "Empty meals array"},
        )

    total_cal = sum(m["estimated_calories"] for m in meals)
    total_protein = sum(m["protein"] for m in meals)
    total_carbs = sum(m["carbohydrates"] for m in meals)
    total_fat = sum(m["fat"] for m in meals)
    total_cost = round(sum(m["approximate_cost"] for m in meals), 2)

    weekly_cost = (
        round(sum(d["day_totals"]["approximate_cost"] for d in weekly_plan), 2)
        if weekly_plan
        else round(total_cost * 7.0, 2)
    )

    # Extract grocery items & allocate verified costs so grocery sum === weekly/daily total cost
    raw_grocery = raw.get("grocery_list") or []
    grocery_names: List[str] = []
    for entry in raw_grocery:
        if isinstance(entry, dict) and entry.get("item"):
            name = str(entry["item"]).strip()
        else:
            name = str(entry).strip()
        if name and name not in grocery_names:
            grocery_names.append(name)

    if not grocery_names:
        all_source_meals = (
            [m for d in weekly_plan for m in d.get("meals", [])]
            if weekly_plan
            else meals
        )
        for m in all_source_meals:
            for item in m.get("food_items") or []:
                s_item = str(item).strip()
                if s_item and s_item not in grocery_names:
                    grocery_names.append(s_item)

    target_grocery_total = weekly_cost if plan_period == "weekly" else total_cost
    grocery_items: List[Dict[str, Any]] = []
    if grocery_names:
        per_item = round(target_grocery_total / len(grocery_names), 2)
        running_sum = 0.0
        for idx, name in enumerate(grocery_names):
            if idx == len(grocery_names) - 1:
                item_cost = round(max(0.0, target_grocery_total - running_sum), 2)
            else:
                item_cost = per_item
                running_sum = round(running_sum + item_cost, 2)
            grocery_items.append({"item": name, "estimated_cost_inr": item_cost})

    grocery_total_cost = round(sum(g["estimated_cost_inr"] for g in grocery_items), 2)

    return {
        "title": str(raw.get("title") or default_title),
        "plan_period": plan_period,
        "portion_scale": portion_scale,
        "fitness_goal": goal,
        "dietary_preference": dietary_preference,
        "daily_budget": budget,
        "weekly_estimated_cost": grocery_total_cost if plan_period == "weekly" else round(total_cost * 7.0, 2),
        "meals": meals,
        "weekly_plan": weekly_plan,
        "grocery_list": grocery_names,
        "grocery_items": grocery_items,
        "grocery_total_cost": grocery_total_cost,
        "daily_totals": {
            "calories": round(total_cal, 1),
            "protein_g": round(total_protein, 1),
            "carbohydrates_g": round(total_carbs, 1),
            "fat_g": round(total_fat, 1),
            "approximate_cost": total_cost,
        },
        "nutrition_notes": raw.get("nutrition_notes")
        or ["Stay hydrated and adjust portions based on weekly progress."],
    }


class DietService:
    """Generates and stores budget-friendly personalized meal plans."""

    def __init__(self, groq_service: GroqService) -> None:
        self.groq_service = groq_service

    def generate_diet_plan(
        self,
        db: Session,
        user: User,
        req: DietGenerateRequest,
        persist: bool = True,
    ) -> Any:
        profile: UserProfile = UserRepository.get_or_create_profile(db, user.id)

        goal = req.fitness_goal or profile.fitness_goal or "general_wellness"
        budget = float(req.daily_budget or profile.daily_food_budget or 200.0)
        dietary_pref = req.dietary_preference or profile.dietary_preference or "balanced"
        activity = req.activity_level or profile.activity_level or "moderate"
        restrictions = req.food_restrictions or (profile.preferences or {}).get("food_restrictions", [])
        target_calories = req.target_calories or _estimate_target_calories(profile, goal, activity)
        title = req.title or f"{dietary_pref.title()} {goal.replace('_', ' ').title()} Plan (₹{int(budget)}/day)"

        # Pull from the full shared Indian food dataset (including user's custom foods)
        all_foods = NutritionRepository.search_foods(
            db, query="", user_id=user.id, limit=120
        )
        pref_lower = dietary_pref.lower()
        filtered_foods = []
        for f in all_foods:
            if pref_lower in {"vegetarian", "vegan"} and "eggs" in f.category.lower():
                continue
            if pref_lower == "vegan" and "dairy" in f.category.lower() and "soya" not in f.name.lower() and "tofu" not in f.name.lower():
                continue
            filtered_foods.append(f)

        food_reference = [
            {
                "name": f.name,
                "cal": f.calories,
                "p": f.protein,
                "cost": f.approximate_cost,
            }
            for f in (filtered_foods or all_foods)[:14]
        ]

        system_prompt = (
            "You are ArogyaMitra, a practical Indian sports nutrition coach. "
            "Keep JSON concise and directly valid without verbose reasoning."
        )
        context = {
            "plan_period": req.plan_period,
            "hostel_friendly": req.hostel_friendly,
            "fitness_goal": goal,
            "daily_budget_inr": budget,
            "dietary_preference": dietary_pref,
            "food_restrictions": restrictions,
            "number_of_meals": req.number_of_meals,
            "activity_level": activity,
            "target_daily_calories": target_calories,
            "reference_budget_foods": food_reference,
        }

        if req.plan_period == "weekly":
            user_prompt = (
                f"Create a concise 7-day Indian meal plan with {req.number_of_meals} meals/day within ₹{budget}/day"
                f"{' (hostel/mess-friendly)' if req.hostel_friendly else ''}.\n"
                f"Context:\n{json.dumps(context, ensure_ascii=False)}\n\n"
                "Return compact JSON with:\n"
                '- "title": string\n'
                '- "grocery_list": array of 10-15 ingredient strings\n'
                '- "nutrition_notes": array of 2 short strings\n'
                '- "weekly_plan": array of 7 objects ("Monday".."Sunday"), each with "day" and "meals". '
                'Each meal object MUST have: "meal_type", "food_items" (array), "serving_sizes" (array), '
                '"estimated_calories" (number), "protein" (number), "carbohydrates" (number), "fat" (number), '
                '"approximate_cost" (number), "substitutions" (1 short swap string in array), '
                '"preparation_instructions" (max 10 words).\n'
            )
            max_tok = 4096
        else:
            user_prompt = (
                f"Create a 1-day meal plan with {req.number_of_meals} meals staying within daily budget ₹{budget}"
                f"{' using hostel/mess-friendly foods' if req.hostel_friendly else ''}.\n"
                f"User context:\n{json.dumps(context, ensure_ascii=False)}\n\n"
                "Return JSON with:\n"
                '- "title": string\n'
                '- "grocery_list": array of ingredient strings\n'
                '- "nutrition_notes": array of strings\n'
                '- "meals": array of ' + str(req.number_of_meals) + " meal objects, each containing:\n"
                '  - "meal_type": string (e.g., "Breakfast", "Lunch", "Evening Snack", "Dinner")\n'
                '  - "food_items": array of strings\n'
                '  - "serving_sizes": array of strings matching each food item\n'
                '  - "estimated_calories": number\n'
                '  - "protein": number (grams)\n'
                '  - "carbohydrates": number (grams)\n'
                '  - "fat": number (grams)\n'
                '  - "approximate_cost": number (INR)\n'
                '  - "substitutions": array of 1-2 affordable swap options\n'
                '  - "preparation_instructions": string\n'
            )
            max_tok = 2800

        raw_plan = self.groq_service.generate_json(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            temperature=0.35,
            max_tokens=max_tok,
        )
        normalized = _normalize_diet_plan(
            raw=raw_plan,
            default_title=title,
            budget=budget,
            goal=goal,
            dietary_preference=dietary_pref,
            plan_period=req.plan_period,
            portion_scale=req.portion_scale,
        )

        if not persist:
            return {
                "id": None,
                "user_id": user.id,
                "title": normalized["title"],
                "budget": budget,
                "plan_json": normalized,
                "is_saved": False,
            }

        return NutritionRepository.create_diet_plan(
            db=db,
            user_id=user.id,
            title=normalized["title"],
            budget=budget,
            plan_json=normalized,
        )
