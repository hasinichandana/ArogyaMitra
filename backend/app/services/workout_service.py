"""AI Workout Planner service."""

import json
from typing import Any, Dict, List

from fastapi import status
from sqlalchemy.orm import Session

from app.database.models import User, UserProfile, WorkoutPlan
from app.database.schemas import WorkoutGenerateRequest
from app.repositories.user_repository import UserRepository
from app.repositories.workout_repository import WorkoutRepository
from app.services.groq_service import GroqService
from app.utils.responses import AppError


def _normalize_workout_plan(
    raw: Dict[str, Any],
    default_title: str,
    goal: str,
    experience_level: str,
    days_per_week: int,
    duration_minutes: int,
) -> Dict[str, Any]:
    """Validate and normalize AI-generated workout JSON structure."""
    schedule = raw.get("weekly_schedule") or raw.get("days") or raw.get("workouts")
    if not isinstance(schedule, list) or len(schedule) == 0:
        raise AppError(
            message="Generated workout plan did not contain a valid workout schedule.",
            status_code=status.HTTP_502_BAD_GATEWAY,
            errors={"workout": "Missing weekly_schedule in AI response"},
        )

    normalized_days: List[Dict[str, Any]] = []
    for idx, day_item in enumerate(schedule, start=1):
        if not isinstance(day_item, dict):
            continue
        raw_exercises = day_item.get("exercises") or []
        if not isinstance(raw_exercises, list):
            raw_exercises = []

        normalized_exercises: List[Dict[str, Any]] = []
        for ex in raw_exercises:
            if not isinstance(ex, dict):
                continue
            normalized_exercises.append(
                {
                    "exercise_name": str(ex.get("exercise_name") or ex.get("name") or "Bodyweight Exercise"),
                    "sets": int(ex.get("sets") or 3),
                    "repetitions": str(ex.get("repetitions") or ex.get("reps") or "10-12"),
                    "rest_duration": str(ex.get("rest_duration") or ex.get("rest") or "60 seconds"),
                    "exercise_instructions": str(
                        ex.get("exercise_instructions")
                        or ex.get("instructions")
                        or "Perform with controlled tempo and proper posture."
                    ),
                    "muscle_group": str(ex.get("muscle_group") or "Full Body"),
                    "difficulty": str(ex.get("difficulty") or experience_level),
                }
            )

        if not normalized_exercises:
            continue

        normalized_days.append(
            {
                "day": str(day_item.get("day") or f"Day {idx}"),
                "workout_title": str(day_item.get("workout_title") or day_item.get("title") or f"Session {idx}"),
                "focus": str(day_item.get("focus") or goal),
                "estimated_duration_minutes": int(day_item.get("estimated_duration_minutes") or duration_minutes),
                "warmup": str(day_item.get("warmup") or "5-8 minutes light cardio and dynamic mobility."),
                "exercises": normalized_exercises,
                "cooldown": str(day_item.get("cooldown") or "5 minutes gentle stretching and deep breathing."),
            }
        )

    if not normalized_days:
        raise AppError(
            message="Generated workout plan contained no valid exercises.",
            status_code=status.HTTP_502_BAD_GATEWAY,
            errors={"workout": "No valid exercises returned"},
        )

    return {
        "title": str(raw.get("title") or default_title),
        "goal": goal,
        "experience_level": experience_level,
        "days_per_week": days_per_week,
        "duration_minutes": duration_minutes,
        "weekly_schedule": normalized_days,
        "coaching_tips": raw.get("coaching_tips")
        or ["Focus on controlled form and progressive overload each week."],
    }


class WorkoutService:
    """Generates, validates, and manages user workout plans."""

    def __init__(self, groq_service: GroqService) -> None:
        self.groq_service = groq_service

    def generate_workout_plan(
        self,
        db: Session,
        user: User,
        req: WorkoutGenerateRequest,
        persist: bool = True,
    ) -> Any:
        profile: UserProfile = UserRepository.get_or_create_profile(db, user.id)

        goal = req.fitness_goal or profile.fitness_goal or "general_fitness"
        experience = req.experience_level or profile.workout_experience or "beginner"
        equipment = (
            req.available_equipment
            if req.available_equipment is not None
            else (profile.available_equipment or ["bodyweight"])
        )
        days = req.workout_days_per_week or profile.workout_days_per_week or 4
        duration = req.workout_duration_minutes or profile.workout_duration_minutes or 45
        activity = req.activity_level or profile.activity_level or "moderate"
        title = req.title or f"{goal.replace('_', ' ').title()} ({days}-Day {experience.title()} Plan)"

        system_prompt = (
            "You are ArogyaMitra, an expert certified strength and conditioning coach. "
            "Design safe, practical, personalized workout plans strictly in compact JSON format."
        )
        user_context = {
            "user_name": user.full_name,
            "age": profile.age,
            "gender": profile.gender,
            "weight_kg": profile.weight_kg,
            "height_cm": profile.height_cm,
            "fitness_goal": goal,
            "experience_level": experience,
            "available_equipment": equipment,
            "workout_days_per_week": days,
            "workout_duration_minutes": duration,
            "activity_level": activity,
            "focus_areas": req.focus_areas or [],
        }

        exercises_per_day = "4 to 5" if days >= 5 else "4 to 6"
        user_prompt = (
            f"Create a complete {days}-day structured workout plan tailored to this user context:\n"
            f"{json.dumps(user_context, ensure_ascii=False)}\n\n"
            "Return a JSON object with keys:\n"
            '- "title": string\n'
            '- "coaching_tips": array of 2-3 concise strings\n'
            '- "weekly_schedule": array of EXACTLY ' + str(days) + " workout day objects (Day 1 through Day " + str(days) + "), each containing:\n"
            '  - "day": string (e.g., "Day 1 - Monday")\n'
            '  - "workout_title": string\n'
            '  - "focus": string\n'
            '  - "warmup": string (concise, max 12 words)\n'
            '  - "cooldown": string (concise, max 12 words)\n'
            f'  - "exercises": array of {exercises_per_day} exercise objects, each strictly containing:\n'
            '    - "exercise_name": string\n'
            '    - "sets": integer\n'
            '    - "repetitions": string (e.g., "10-12" or "30 seconds")\n'
            '    - "rest_duration": string (e.g., "60 seconds")\n'
            '    - "exercise_instructions": string (concise cue, max 14 words)\n'
            '    - "muscle_group": string\n'
            '    - "difficulty": string ("beginner", "intermediate", or "advanced")\n'
        )

        raw_plan = self.groq_service.generate_json(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            temperature=0.35,
            max_tokens=4096 if days >= 5 else 2800,
        )
        normalized = _normalize_workout_plan(
            raw=raw_plan,
            default_title=title,
            goal=goal,
            experience_level=experience,
            days_per_week=days,
            duration_minutes=duration,
        )

        if not persist:
            return {
                "id": None,
                "user_id": user.id,
                "title": normalized["title"],
                "goal": goal,
                "experience_level": experience,
                "plan_json": normalized,
                "is_saved": False,
            }

        return WorkoutRepository.create_plan(
            db=db,
            user_id=user.id,
            title=normalized["title"],
            goal=goal,
            experience_level=experience,
            plan_json=normalized,
        )
