"""AI Motivational Coach and Healthy Dining-Out Assistant service."""

import json
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.database.models import CoachingRecommendation, User
from app.repositories.nutrition_repository import NutritionRepository, ProgressAndChatRepository
from app.repositories.user_repository import UserRepository
from app.repositories.workout_repository import WorkoutRepository
from app.services.food_intelligence_service import FoodIntelligenceService
from app.services.groq_service import GroqService
from app.services.wellness_service import WellnessService
from app.utils.nutrition_math import compute_profile_nutrition_metrics


class CoachService:
    """Personalized AI motivational coaching and dining-out recommendations grounded in SQLite data."""

    def __init__(self, groq_service: GroqService) -> None:
        self.groq_service = groq_service
        self.food_intel = FoodIntelligenceService(groq_service)
        self.wellness = WellnessService()

    def _gather_user_snapshot(self, db: Session, user: User) -> Dict[str, Any]:
        profile = UserRepository.get_or_create_profile(db, user.id)
        nutrition_metrics = compute_profile_nutrition_metrics(profile)
        nutrition_summary = self.food_intel.get_nutrition_summary(db, user)
        water_summary = self.wellness.get_water_summary(db, user)
        steps_summary = self.wellness.get_steps_summary(db, user)
        sleep_summary = self.wellness.get_sleep_summary(db, user)
        streak_data = self.wellness.refresh_streaks_and_achievements(db, user.id)

        workout_logs = WorkoutRepository.list_logs(db, user.id)
        exercise_sessions = WorkoutRepository.list_exercise_sessions(db, user.id)
        weights = ProgressAndChatRepository.list_weight_logs(db, user.id)

        completed_7d = sum(
            1
            for w in workout_logs
            if w.completed and (w.scheduled_date >= (nutrition_summary["date"] if isinstance(nutrition_summary["date"], type(w.scheduled_date)) else w.scheduled_date))
        )
        # Count workouts in last 7 days safely
        from datetime import date, timedelta

        week_cutoff = date.today() - timedelta(days=6)
        workouts_this_week = sum(
            1 for w in workout_logs if w.completed and w.scheduled_date >= week_cutoff
        )

        return {
            "user_name": user.full_name,
            "fitness_goal": profile.fitness_goal,
            "missing_profile_fields": nutrition_metrics["missing_fields"],
            "target_weight_warning": nutrition_metrics["target_weight_warning"],
            "workouts_completed_this_week": workouts_this_week,
            "total_workouts_completed": sum(1 for w in workout_logs if w.completed),
            "recent_exercise_sessions": [
                {"exercise": s.exercise_type, "reps": s.reps, "duration_s": s.duration_seconds}
                for s in exercise_sessions[:5]
            ],
            "today_calories_consumed": nutrition_summary["consumed"]["calories"],
            "daily_calorie_goal": nutrition_summary["goals"]["calories"],
            "today_protein_g": nutrition_summary["consumed"]["protein"],
            "daily_protein_goal_g": nutrition_summary["goals"]["protein"],
            "today_water_ml": water_summary["today_ml"],
            "daily_water_goal_ml": water_summary["goal_ml"],
            "today_steps": steps_summary["today_steps"],
            "daily_step_goal": steps_summary["daily_goal"],
            "latest_sleep_hours": sleep_summary["latest_sleep_hours"],
            "sleep_goal_hours": sleep_summary["sleep_goal_hours"],
            "latest_weight_kg": weights[-1].weight_kg if weights else profile.weight_kg,
            "streaks": streak_data["streaks"],
            "recent_achievements": streak_data["achievements"][:3],
        }

    def generate_daily_coaching(
        self,
        db: Session,
        user: User,
        energy_mode: str = "normal",
        recommendation_type: str = "daily",
    ) -> Dict[str, Any]:
        snapshot = self._gather_user_snapshot(db, user)

        system_prompt = (
            "You are ArogyaMitra, a supportive, evidence-based AI Motivational & Habit Coach.\n"
            "STRICT RULES:\n"
            "- Use ONLY the real user metrics provided below. Never invent progress or fabricate numbers.\n"
            "- Never use guilt, body shaming, or extreme weight-loss advice.\n"
            "- Avoid generic clichés; reference the user's actual workouts, calories, protein, water, steps, or sleep.\n"
            "- If energy_mode is 'low_energy' or 'missed_workout', offer a gentle 15-20 minute recovery/restart plan.\n"
            "- If essential profile fields are missing, briefly invite the user to complete them.\n"
            "- Return strictly JSON."
        )
        user_prompt = (
            f"Mode: {energy_mode}, Type: {recommendation_type}\n"
            f"User Live Snapshot:\n{json.dumps(snapshot, ensure_ascii=False)}\n\n"
            "Return JSON with:\n"
            '- "title": short encouraging headline\n'
            '- "message": 2-4 warm, data-grounded sentences celebrating progress or guiding today\n'
            '- "action_plan": object with keys "workout", "nutrition", "hydration", "recovery", "habit_tip" (concise strings)\n'
        )

        ai_out = self.groq_service.generate_json(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            temperature=0.45,
            max_tokens=1400,
        )

        rec = CoachingRecommendation(
            user_id=user.id,
            recommendation_type=recommendation_type,
            energy_mode=energy_mode,
            title=str(ai_out.get("title") or "Today's Personalized Coaching"),
            message=str(
                ai_out.get("message")
                or f"You have completed {snapshot['workouts_completed_this_week']} workout(s) this week. Focus on one steady step today."
            ),
            action_plan_json=ai_out.get("action_plan")
            if isinstance(ai_out.get("action_plan"), dict)
            else {},
        )
        db.add(rec)
        db.commit()
        db.refresh(rec)

        return {
            "id": rec.id,
            "recommendation_type": rec.recommendation_type,
            "energy_mode": rec.energy_mode,
            "title": rec.title,
            "message": rec.message,
            "action_plan": rec.action_plan_json,
            "snapshot": snapshot,
            "created_at": rec.created_at.isoformat(),
        }

    def list_recommendation_history(self, db: Session, user: User) -> List[Dict[str, Any]]:
        rows = (
            db.query(CoachingRecommendation)
            .filter(CoachingRecommendation.user_id == user.id)
            .order_by(CoachingRecommendation.created_at.desc(), CoachingRecommendation.id.desc())
            .limit(30)
            .all()
        )
        return [
            {
                "id": r.id,
                "recommendation_type": r.recommendation_type,
                "energy_mode": r.energy_mode,
                "title": r.title,
                "message": r.message,
                "action_plan": r.action_plan_json,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ]

    # ------------------------------------------------------------------
    # MODULE 7: HEALTHY DINING-OUT ASSISTANT
    # ------------------------------------------------------------------
    def search_dining_options(self, db: Session, user: User, query: str = "") -> List[Dict[str, Any]]:
        all_items = NutritionRepository.search_foods(
            db, query=query, user_id=user.id, limit=250
        )
        # Prioritize dining-out, bowls, curries, south indian, and grill options when no query given
        if not query.strip():
            preferred_cats = {
                "Dining Out & Bowls",
                "Eggs, Poultry & Fish",
                "Curries & Vegetables",
                "South Indian Breakfast",
                "Hostel & Mess Foods",
            }
            preferred = [f for f in all_items if f.category in preferred_cats]
            items = preferred if preferred else all_items
        else:
            items = all_items

        return [
            {
                "id": f.id,
                "name": f.name,
                "category": f.category,
                "serving_size": f.serving_size,
                "calories": f.calories,
                "protein": f.protein,
                "carbohydrates": f.carbohydrates,
                "fats": f.fats,
                "fiber": f.fiber,
                "approximate_cost": f.approximate_cost,
            }
            for f in items[:60]
        ]

    def recommend_dining_out(
        self,
        db: Session,
        user: User,
        meal_name: str,
        restaurant_type: str = "Indian restaurant",
        dietary_preference: Optional[str] = None,
    ) -> Dict[str, Any]:
        profile = UserRepository.get_or_create_profile(db, user.id)
        summary = self.food_intel.get_nutrition_summary(db, user)
        remaining_cal = summary["remaining_calories"]
        remaining_protein = max(
            0.0,
            round(summary["goals"]["protein"] - summary["consumed"]["protein"], 1),
        )

        # Ground against catalog if a close dish exists
        catalog_matches = NutritionRepository.search_foods(
            db, query=meal_name, user_id=user.id, limit=10
        )
        catalog_refs = [
            {
                "id": f.id,
                "name": f.name,
                "serving_size": f.serving_size,
                "calories": f.calories,
                "protein": f.protein,
                "carbohydrates": f.carbohydrates,
                "fats": f.fats,
            }
            for f in catalog_matches
        ]

        context = {
            "requested_meal": meal_name,
            "restaurant_type": restaurant_type,
            "dietary_preference": dietary_preference or profile.dietary_preference or "balanced",
            "fitness_goal": profile.fitness_goal or "general_fitness",
            "remaining_daily_calories": remaining_cal,
            "remaining_daily_protein_g": remaining_protein,
            "catalog_references": catalog_refs,
        }

        ai_out = self.groq_service.generate_json(
            system_prompt=(
                "You are ArogyaMitra Healthy Dining-Out Assistant. Give practical portion advice, "
                "balanced side dishes, and healthier swaps tailored to the user's remaining daily calories "
                "and protein target. Never claim exact proprietary chain nutrition unless in catalog_references; "
                "clearly frame nutrition as reasonable estimates."
            ),
            user_prompt=(
                f"Dining-out request context:\n{json.dumps(context, ensure_ascii=False)}\n\n"
                "Return JSON with:\n"
                '- "meal_name": string\n'
                '- "estimated_nutrition": object {"serving_size": string, "calories": number, "protein": number, "carbohydrates": number, "fats": number, "fiber": number}\n'
                '- "portion_guidance": string\n'
                '- "recommended_sides": array of strings\n'
                '- "healthier_swaps": array of strings\n'
                '- "fit_with_remaining_budget": string explaining how this fits remaining daily calories/protein\n'
            ),
            temperature=0.3,
            max_tokens=1400,
        )

        est = ai_out.get("estimated_nutrition") or {}
        if catalog_matches and not est.get("calories"):
            top = catalog_matches[0]
            est = {
                "serving_size": top.serving_size,
                "calories": top.calories,
                "protein": top.protein,
                "carbohydrates": top.carbohydrates,
                "fats": top.fats,
                "fiber": top.fiber,
            }

        return {
            "meal_name": str(ai_out.get("meal_name") or meal_name),
            "estimated_nutrition": {
                "serving_size": str(est.get("serving_size") or "1 standard restaurant portion"),
                "calories": round(float(est.get("calories") or 420), 1),
                "protein": round(float(est.get("protein") or 18), 1),
                "carbohydrates": round(float(est.get("carbohydrates") or 45), 1),
                "fats": round(float(est.get("fats") or 16), 1),
                "fiber": round(float(est.get("fiber") or 4), 1),
            },
            "is_estimate": True,
            "portion_guidance": str(ai_out.get("portion_guidance") or "Enjoy a balanced single portion paired with extra salad or veggies."),
            "recommended_sides": ai_out.get("recommended_sides") or ["Cucumber-tomato kachumber salad", "Plain curd / raita"],
            "healthier_swaps": ai_out.get("healthier_swaps") or ["Swap butter naan for whole-wheat tandoori roti", "Ask for less oil/cream in gravy"],
            "fit_with_remaining_budget": str(
                ai_out.get("fit_with_remaining_budget")
                or f"You have {remaining_cal} kcal and {remaining_protein}g protein remaining today."
            ),
            "remaining_daily_calories": remaining_cal,
            "remaining_daily_protein_g": remaining_protein,
        }
