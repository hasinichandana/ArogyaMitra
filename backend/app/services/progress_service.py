"""Progress tracking, analytics dashboard, streaks/achievements, and AI report service."""

import json
from datetime import date, timedelta
from typing import Any, Dict, List

from sqlalchemy.orm import Session

from app.database.models import User, WeeklyProgressSummary
from app.repositories.nutrition_repository import ProgressAndChatRepository
from app.repositories.user_repository import UserRepository
from app.repositories.workout_repository import WorkoutRepository
from app.services.food_intelligence_service import FoodIntelligenceService
from app.services.groq_service import GroqService
from app.services.wellness_service import WellnessService


class ProgressService:
    """Computes fitness, nutrition, hydration, activity, and AI coaching progress reports."""

    def __init__(self, groq_service: GroqService) -> None:
        self.groq_service = groq_service
        self.food_intel = FoodIntelligenceService(groq_service)
        self.wellness = WellnessService()

    def build_dashboard(self, db: Session, user: User) -> Dict[str, Any]:
        profile = UserRepository.get_or_create_profile(db, user.id)
        weights = ProgressAndChatRepository.list_weight_logs(db, user.id)
        workout_logs = WorkoutRepository.list_logs(db, user.id)
        scheduled = WorkoutRepository.list_scheduled(db, user.id)
        exercise_sessions = WorkoutRepository.list_exercise_sessions(db, user.id)

        completed_logs = [w for w in workout_logs if w.completed]
        total_workout_minutes = sum(w.duration_minutes for w in completed_logs)

        today = date.today()
        week_ago = today - timedelta(days=6)
        month_ago = today - timedelta(days=29)
        weekly_workouts = sum(1 for w in completed_logs if w.scheduled_date >= week_ago)
        monthly_workouts = sum(1 for w in completed_logs if w.scheduled_date >= month_ago)

        total_scheduled = len(scheduled)
        completed_scheduled = sum(1 for s in scheduled if s.status == "completed")
        completion_rate = (
            round((completed_scheduled / total_scheduled) * 100.0, 1)
            if total_scheduled > 0
            else (100.0 if completed_logs else 0.0)
        )

        current_weight = weights[-1].weight_kg if weights else profile.weight_kg
        starting_weight = weights[0].weight_kg if weights else profile.weight_kg
        weight_change = (
            round(current_weight - starting_weight, 2)
            if current_weight is not None and starting_weight is not None
            else None
        )

        total_reps = sum(s.reps for s in exercise_sessions)

        nutrition_summary = self.food_intel.get_nutrition_summary(db, user)
        water_summary = self.wellness.get_water_summary(db, user)
        steps_summary = self.wellness.get_steps_summary(db, user)
        sleep_summary = self.wellness.get_sleep_summary(db, user)
        streak_data = self.wellness.refresh_streaks_and_achievements(db, user.id)

        return {
            "fitness_goal": profile.fitness_goal or "general_fitness",
            "starting_weight_kg": starting_weight,
            "current_weight_kg": current_weight,
            "target_weight_kg": profile.target_weight_kg,
            "weight_change_kg": weight_change,
            "total_weight_logs": len(weights),
            "total_workouts_completed": len(completed_logs),
            "weekly_workouts_completed": weekly_workouts,
            "monthly_workouts_completed": monthly_workouts,
            "total_workout_minutes": total_workout_minutes,
            "scheduled_workouts_count": total_scheduled,
            "schedule_completion_rate_pct": completion_rate,
            "exercise_sessions_count": len(exercise_sessions),
            "total_tracked_reps": total_reps,
            "nutrition_today": {
                "calorie_goal": nutrition_summary["goals"]["calories"],
                "calories_consumed": nutrition_summary["consumed"]["calories"],
                "calories_remaining": nutrition_summary["remaining_calories"],
                "protein_goal": nutrition_summary["goals"]["protein"],
                "protein_consumed": nutrition_summary["consumed"]["protein"],
                "carbs_consumed": nutrition_summary["consumed"]["carbohydrates"],
                "fats_consumed": nutrition_summary["consumed"]["fats"],
                "fiber_consumed": nutrition_summary["consumed"]["fiber"],
                "meal_wise": nutrition_summary["meal_wise"],
            },
            "water_today": {
                "goal_ml": water_summary["goal_ml"],
                "today_ml": water_summary["today_ml"],
                "progress_pct": water_summary["progress_pct"],
            },
            "steps_today": {
                "daily_goal": steps_summary["daily_goal"],
                "today_steps": steps_summary["today_steps"],
                "progress_pct": steps_summary["progress_pct"],
            },
            "sleep_latest": {
                "sleep_goal_hours": sleep_summary["sleep_goal_hours"],
                "latest_sleep_hours": sleep_summary["latest_sleep_hours"],
                "weekly_average_hours": sleep_summary["weekly_average_hours"],
            },
            "streaks": streak_data["streaks"],
            "recent_achievements": streak_data["achievements"][:4],
        }

    def generate_progress_report(self, db: Session, user: User) -> Dict[str, Any]:
        dashboard = self.build_dashboard(db, user)
        weights = ProgressAndChatRepository.list_weight_logs(db, user.id)
        workout_logs = WorkoutRepository.list_logs(db, user.id)

        recent_weights: List[Dict[str, Any]] = [
            {"weight_kg": w.weight_kg, "logged_at": w.logged_at.isoformat()}
            for w in weights[-10:]
        ]
        recent_workouts: List[Dict[str, Any]] = [
            {
                "date": str(w.scheduled_date),
                "completed": w.completed,
                "duration_minutes": w.duration_minutes,
                "notes": w.notes,
            }
            for w in workout_logs[:10]
        ]

        context = {
            "user_name": user.full_name,
            "dashboard_summary": dashboard,
            "recent_weight_history": recent_weights,
            "recent_workout_history": recent_workouts,
        }

        system_prompt = (
            "You are ArogyaMitra, an encouraging AI fitness progress analyst and motivational coach. "
            "Analyze the user's actual tracking data without inventing numbers that are not present."
        )
        user_prompt = (
            f"Generate a personalized fitness progress report and motivational coaching message based on:\n"
            f"{json.dumps(context, ensure_ascii=False)}\n\n"
            "Return JSON with:\n"
            '- "summary": string summarizing overall weekly/monthly progress\n'
            '- "highlights": array of 2-4 specific achievements or observations\n'
            '- "focus_areas": array of 2-3 practical next-step recommendations\n'
            '- "motivational_message": string with warm, personalized encouragement\n'
        )

        report_json = self.groq_service.generate_json(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            temperature=0.4,
            max_tokens=1400,
        )

        # Persist weekly progress snapshot in SQLite
        today = date.today()
        week_start = today - timedelta(days=6)
        snapshot_payload = {
            "metrics": dashboard,
            "summary": str(report_json.get("summary") or "Progress report generated from your activity logs."),
            "highlights": report_json.get("highlights") or [],
            "focus_areas": report_json.get("focus_areas") or [],
            "motivational_message": str(
                report_json.get("motivational_message")
                or "Every workout and healthy meal builds momentum—keep showing up consistently!"
            ),
        }
        db.add(
            WeeklyProgressSummary(
                user_id=user.id,
                week_start=week_start,
                week_end=today,
                summary_json={
                    "weekly_workouts_completed": dashboard["weekly_workouts_completed"],
                    "monthly_workouts_completed": dashboard["monthly_workouts_completed"],
                    "summary": snapshot_payload["summary"],
                },
            )
        )
        db.commit()

        return snapshot_payload
