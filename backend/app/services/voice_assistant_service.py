"""Natural-language Voice Assistant orchestrator for intent extraction, follow-up context, and execution."""

import json
import logging
import re
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.database.models import User, UserProfile
from app.database.schemas import DietGenerateRequest, WorkoutGenerateRequest
from app.repositories.nutrition_repository import ProgressAndChatRepository
from app.repositories.user_repository import UserRepository
from app.repositories.workout_repository import WorkoutRepository
from app.services.chat_service import ChatService
from app.services.coach_service import CoachService
from app.services.diet_service import DietService
from app.services.food_intelligence_service import FoodIntelligenceService
from app.services.groq_service import GroqService, GroqServiceError
from app.services.progress_service import ProgressService
from app.services.rag_service import RAGService
from app.services.wellness_service import WellnessService
from app.services.workout_service import WorkoutService

logger = logging.getLogger(__name__)

SUPPORTED_INTENTS = {
    "create_workout_plan",
    "create_diet_plan",
    "log_food",
    "log_water",
    "show_progress",
    "show_calories",
    "show_water",
    "show_sleep_data",
    "show_steps",
    "start_workout",
    "ask_ai_mentor",
    "get_ai_coach_recommendation",
    "navigate",
    "stop_voice",
    "unsupported",
}


def _normalize_goal_token(raw_goal: Optional[str], fallback_goal: str) -> str:
    if not raw_goal or not str(raw_goal).strip():
        return fallback_goal
    g = str(raw_goal).strip().lower().replace("-", " ").replace("_", " ")
    if any(k in g for k in ("weight loss", "fat loss", "lose weight", "slim", "cut")):
        return "weight_loss" if "weight" in g else "fat_loss"
    if any(k in g for k in ("muscle", "bulk", "gain", "hypertrophy", "strength")):
        return "muscle_gain"
    if any(k in g for k in ("maintain", "maintenance")):
        return "maintenance"
    if "general" in g or "fitness" in g:
        return "general_fitness"
    return raw_goal.strip().lower().replace(" ", "_")


def _fallback_extract_intent(
    transcript: str,
    profile: UserProfile,
    context: Dict[str, Any],
) -> Dict[str, Any]:
    """Safe deterministic NLU fallback when AI intent extraction fails or for clarification checks."""
    text = transcript.strip()
    lower = text.lower()
    last_intent = context.get("last_intent")
    last_params = dict(context.get("last_parameters") or {})
    default_goal = profile.fitness_goal or "general_fitness"

    # Follow-up adjustment detection when prior intent is active
    is_followup_edit = bool(
        last_intent
        and any(
            k in lower
            for k in (
                "instead",
                "make it",
                "change it",
                "update it",
                "switch to",
                "rather than",
                "beginner friendly",
                "beginner level",
                "intermediate",
                "advanced",
            )
        )
        and not any(
            k in lower
            for k in ("meal plan", "diet plan", "water", "sleep", "steps", "ate", "had", "breakfast", "lunch", "dinner")
        )
    )

    if any(p in lower for p in ("stop voice interaction", "stop listening", "stop voice", "mute voice")):
        return {"intent": "stop_voice", "parameters": {}, "conversational_reply": "Voice interaction stopped."}

    # Check explicit negative/out-of-range numbers first for safe validation reporting
    neg_days = re.search(r"(-\d+)\s*days?", lower)
    if neg_days:
        return {
            "intent": "create_workout_plan",
            "parameters": {"days": int(neg_days.group(1))},
        }

    # Explicit workout plan creation or follow-up tweak
    if (
        any(k in lower for k in ("workout plan", "training plan", "exercise plan", "workout split", "gym routine"))
        or (is_followup_edit and last_intent == "create_workout_plan")
    ):
        params = dict(last_params) if (is_followup_edit and last_intent == "create_workout_plan") else {}
        days_match = re.search(r"(\d+)\s*(?:-|\s)?days?\b", lower)
        dur_match = re.search(r"(\d+)\s*(?:min|mins|minutes?)\b", lower)
        exp = None
        for lvl in ("beginner", "intermediate", "advanced"):
            if lvl in lower:
                exp = lvl
                break
        if "beginner friendly" in lower:
            exp = "beginner"

        goal = params.get("goal") or default_goal
        for gk in ("weight loss", "fat loss", "muscle gain", "strength", "maintenance", "general fitness"):
            if gk in lower:
                goal = _normalize_goal_token(gk, default_goal)
                break

        if days_match:
            params["days"] = int(days_match.group(1))
        else:
            params.setdefault("days", profile.workout_days_per_week or 4)
        if dur_match:
            params["duration_minutes"] = int(dur_match.group(1))
        else:
            params.setdefault("duration_minutes", profile.workout_duration_minutes or 45)
        params["experience_level"] = exp or params.get("experience_level") or profile.workout_experience or "beginner"
        params["goal"] = goal
        return {"intent": "create_workout_plan", "parameters": params}

    # Weekly / daily diet or meal plan
    if (
        any(k in lower for k in ("diet plan", "meal plan", "hostel meal", "nutrition plan", "grocery"))
        or (is_followup_edit and last_intent == "create_diet_plan")
    ):
        params = dict(last_params) if (is_followup_edit and last_intent == "create_diet_plan") else {}
        budget_m = re.search(r"(?:under|within|budget|rs\.?|₹|rupees?)\s*(?:of\s*)?(\d+)|(\d+)\s*(?:rs\.?|rupees?|inr)", lower)
        budget = float(budget_m.group(1) or budget_m.group(2)) if budget_m else params.get("budget_inr")
        is_weekly = any(w in lower for w in ("week", "weekly", "7 day", "7-day"))
        is_hostel = "hostel" in lower or "mess" in lower
        period = "weekly" if (is_weekly or (budget and budget >= 500) or params.get("plan_period") == "weekly") else "daily"
        if budget is not None:
            params["budget_inr"] = budget
            params["budget_period"] = "weekly" if (is_weekly or budget >= 500) else "daily"
        params["plan_period"] = period
        params["hostel_friendly"] = is_hostel or bool(params.get("hostel_friendly", False))
        params["goal"] = params.get("goal") or default_goal
        return {"intent": "create_diet_plan", "parameters": params}

    # Water intake vs log water
    if "water" in lower or "hydrat" in lower:
        if any(q in lower for q in ("how much", "consumed", "drank", "intake", "today", "summary", "check", "show")):
            return {"intent": "show_water", "parameters": {}}
        ml_m = re.search(r"(\d+)\s*(?:ml|milliliter)", lower)
        lit_m = re.search(r"(\d+(?:\.\d+)?)\s*(?:l|liter|litre)", lower)
        amt = int(ml_m.group(1)) if ml_m else (int(float(lit_m.group(1)) * 1000) if lit_m else 250)
        return {"intent": "log_water", "parameters": {"amount_ml": amt}}

    # Sleep / Steps queries
    if "sleep" in lower:
        return {"intent": "show_sleep_data", "parameters": {}}
    if "step" in lower or "walk" in lower:
        return {"intent": "show_steps", "parameters": {}}

    # Calorie / macro queries
    if any(k in lower for k in ("calorie", "macro", "protein intake", "how much did i eat", "calories burned", "burn")):
        return {"intent": "show_calories", "parameters": {"query": text}}

    # Progress queries
    if any(k in lower for k in ("progress", "streak", "badge", "achievement", "weight trend", "workout history")):
        return {"intent": "show_progress", "parameters": {}}

    # Start workout
    if any(k in lower for k in ("start my workout", "start workout", "begin workout", "start a workout")):
        return {"intent": "start_workout", "parameters": {}}

    # Food logging natural phrases
    if any(k in lower for k in ("i ate", "i had", "log ", "for breakfast", "for lunch", "for dinner", "for snack")) and not any(
        nav in lower for nav in ("open ", "go to ", "show ", "navigate")
    ):
        return {"intent": "log_food", "parameters": {"food_text": text}}

    # Coach recommendation
    if any(k in lower for k in ("coach", "motivat", "low energy", "missed workout", "coaching")):
        mode = "low_energy" if "low energy" in lower else ("missed_workout" if "missed" in lower else "normal")
        return {"intent": "get_ai_coach_recommendation", "parameters": {"energy_mode": mode}}

    # Navigation commands
    nav_map = [
        ("dashboard", "/dashboard", "Dashboard"),
        ("workout tracker", "/workouts", "Workout Tracker"),
        ("workouts", "/workouts", "Workout Tracker"),
        ("form check", "/form-check", "Exercise Form Check"),
        ("nutrition tracker", "/nutrition", "Nutrition Tracker"),
        ("nutrition", "/nutrition", "Nutrition Tracker"),
        ("meal planner", "/diet-plans", "Meal Planner"),
        ("diet planner", "/diet-plans", "Diet Planner"),
        ("ai mentor", "/chat", "AI Mentor"),
        ("sleep", "/wellness", "Sleep & Wellness Tracker"),
        ("steps", "/wellness", "Activity & Wellness Tracker"),
    ]
    if any(v in lower for v in ("open ", "go to ", "take me to ", "navigate to ", "show page ")):
        for kw, route, label in nav_map:
            if kw in lower:
                return {"intent": "navigate", "parameters": {"target_route": route, "label": label}}

    # Non-fitness/unrelated check
    unrelated_markers = (
        "weather",
        "pizza order",
        "order a pizza",
        "order pizza",
        "book a cab",
        "movie ticket",
        "stock price",
        "cricket score",
        "play music",
        "joke about politics",
    )
    if any(u in lower for u in unrelated_markers):
        return {
            "intent": "unsupported",
            "parameters": {},
            "conversational_reply": (
                "I'm your ArogyaMitra fitness and nutrition assistant, so I can't help with outside tasks like that. "
                "Try asking me to generate a workout plan, plan budget meals, log food or water, or check your progress!"
            ),
        }

    # General fitness/nutrition questions go to AI Mentor RAG
    return {"intent": "ask_ai_mentor", "parameters": {"question": text}}


class VoiceAssistantService:
    """Extracts natural-language intent via Groq AI and executes existing ArogyaMitra modules."""

    def __init__(self, groq_service: GroqService, rag_service: RAGService) -> None:
        self.groq_service = groq_service
        self.rag_service = rag_service

    def extract_intent(
        self,
        transcript: str,
        profile: UserProfile,
        context: Dict[str, Any],
    ) -> Dict[str, Any]:
        """Use Groq JSON NLU with conversation context and safe deterministic fallback."""
        fallback = _fallback_extract_intent(transcript, profile, context)

        # Preserve fast path only if transcript explicitly triggers stop_voice
        if fallback.get("intent") == "stop_voice":
            return fallback

        profile_defaults = {
            "fitness_goal": profile.fitness_goal,
            "workout_experience": profile.workout_experience,
            "workout_days_per_week": profile.workout_days_per_week,
            "workout_duration_minutes": profile.workout_duration_minutes,
            "dietary_preference": profile.dietary_preference,
            "daily_food_budget": profile.daily_food_budget,
        }
        system_prompt = (
            "You are ArogyaMitra's Voice Intent Extractor. Map natural-language speech into an exact app intent "
            "and structured parameters. Support conversational follow-ups using previous_context (merge changed fields "
            "without dropping previously provided ones).\n\n"
            "Allowed intents:\n"
            "- create_workout_plan: params {days (1-7 int), duration_minutes (10-240 int), experience_level (beginner|intermediate|advanced), goal (string)}\n"
            "- create_diet_plan: params {plan_period (daily|weekly), budget_inr (number), budget_period (daily|weekly), hostel_friendly (bool), dietary_preference (string), goal (string)}\n"
            "- log_food: params {food_text (string)}\n"
            "- log_water: params {amount_ml (int, default 250)}\n"
            "- show_progress: params {}\n"
            "- show_calories: params {query (string)}\n"
            "- show_water: params {}\n"
            "- show_sleep_data: params {}\n"
            "- show_steps: params {}\n"
            "- start_workout: params {}\n"
            "- get_ai_coach_recommendation: params {energy_mode (normal|low_energy|missed_workout)}\n"
            "- ask_ai_mentor: params {question (string)}\n"
            "- navigate: params {target_route (/dashboard|/workouts|/nutrition|/diet-plans|/chat|/progress|/wellness|/form-check), label (string)}\n"
            "- stop_voice: params {}\n"
            "- unsupported: ONLY if request is clearly unrelated to fitness, workouts, food, diet, nutrition, water, sleep, steps, or wellness.\n\n"
            "Return strictly JSON: {\"intent\": string, \"parameters\": object, \"conversational_reply\": string|null}"
        )
        user_prompt = (
            f"User profile defaults: {json.dumps(profile_defaults, ensure_ascii=False)}\n"
            f"Previous context: {json.dumps(context or {}, ensure_ascii=False)}\n"
            f"Current transcript: {transcript!r}"
        )

        try:
            ai_res = self.groq_service.generate_json(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                temperature=0.1,
                max_tokens=500,
            )
            intent = str(ai_res.get("intent") or "").strip()
            params = ai_res.get("parameters")
            if intent in SUPPORTED_INTENTS and isinstance(params, dict):
                # Merge context safely on follow-up edits if AI omitted prior fields
                if context.get("last_intent") == intent and isinstance(context.get("last_parameters"), dict):
                    merged = dict(context["last_parameters"])
                    for k, v in params.items():
                        if v not in (None, "", []):
                            merged[k] = v
                    params = merged
                # Ensure numeric workout parameters match explicit spoken values if Groq left them blank
                if intent == "create_workout_plan" and fallback.get("intent") == "create_workout_plan":
                    for k, v in fallback.get("parameters", {}).items():
                        if params.get(k) in (None, "", 0) and v not in (None, ""):
                            params[k] = v
                return {
                    "intent": intent,
                    "parameters": params,
                    "conversational_reply": ai_res.get("conversational_reply"),
                }
        except (GroqServiceError, Exception) as exc:
            logger.warning("Groq intent extraction fallback used due to: %s", exc)

        return fallback

    def handle_command(
        self,
        db: Session,
        user: User,
        transcript: str,
        conversation_context: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        cleaned = transcript.strip()
        if not cleaned:
            return {
                "transcript": "",
                "intent": "clarification",
                "parameters": {},
                "status": "clarification_needed",
                "requires_confirmation": False,
                "assistant_message": "I didn't catch any speech. Please type or speak your fitness or nutrition request.",
                "result_type": "clarification",
                "result_data": None,
                "conversation_context": conversation_context or {},
            }

        profile = UserRepository.get_or_create_profile(db, user.id)
        ctx = dict(conversation_context or {})
        extracted = self.extract_intent(cleaned, profile, ctx)
        intent = extracted["intent"]
        params = dict(extracted.get("parameters") or {})

        # Route & execute actual backend service
        if intent == "stop_voice":
            return {
                "transcript": cleaned,
                "intent": "stop_voice",
                "parameters": {},
                "status": "completed",
                "requires_confirmation": False,
                "assistant_message": "Voice interaction stopped.",
                "result_type": "stop_voice",
                "result_data": None,
                "conversation_context": ctx,
            }

        if intent == "unsupported":
            msg = (
                extracted.get("conversational_reply")
                or "That falls outside ArogyaMitra's fitness, nutrition, hydration, sleep, and activity features. Try asking for a workout plan, meal plan, food/water log, or progress summary."
            )
            return {
                "transcript": cleaned,
                "intent": "unsupported",
                "parameters": {},
                "status": "unsupported",
                "requires_confirmation": False,
                "assistant_message": msg,
                "result_type": "message",
                "result_data": {"message": msg},
                "conversation_context": ctx,
            }

        if intent == "create_workout_plan":
            raw_days = params.get("days", profile.workout_days_per_week or 4)
            raw_dur = params.get("duration_minutes", profile.workout_duration_minutes or 45)
            try:
                days = int(raw_days)
                duration = int(raw_dur)
            except (TypeError, ValueError):
                return self._clarification_response(
                    cleaned, intent, params, ctx,
                    "Please specify valid whole numbers for workout days (1-7) and duration (10-240 minutes)."
                )
            if days < 1 or days > 7:
                return self._clarification_response(
                    cleaned, intent, params, ctx,
                    f"Workout days must be between 1 and 7 (received {days}). How many days per week would you like?"
                )
            if duration < 10 or duration > 240:
                return self._clarification_response(
                    cleaned, intent, params, ctx,
                    f"Workout duration must be between 10 and 240 minutes (received {duration}). What session length do you prefer?"
                )

            exp = str(params.get("experience_level") or profile.workout_experience or "beginner").strip().lower()
            if exp not in {"beginner", "intermediate", "advanced"}:
                exp = profile.workout_experience or "beginner"
            goal = _normalize_goal_token(params.get("goal"), profile.fitness_goal or "general_fitness")

            final_params = {
                "days": days,
                "duration_minutes": duration,
                "experience_level": exp,
                "goal": goal,
            }
            req = WorkoutGenerateRequest(
                fitness_goal=goal,
                experience_level=exp,
                workout_days_per_week=days,
                workout_duration_minutes=duration,
                available_equipment=profile.available_equipment or ["bodyweight"],
                activity_level=profile.activity_level or "moderate",
            )
            preview = WorkoutService(self.groq_service).generate_workout_plan(
                db=db, user=user, req=req, persist=False
            )
            return {
                "transcript": cleaned,
                "intent": intent,
                "parameters": final_params,
                "status": "completed",
                "requires_confirmation": True,
                "assistant_message": (
                    f"Generated your {days}-day {exp} workout plan ({duration} min/session) for {goal.replace('_', ' ')}. Review the full schedule below and click Save Plan when ready."
                ),
                "result_type": "workout_plan",
                "result_data": preview,
                "conversation_context": {
                    "last_intent": intent,
                    "last_parameters": final_params,
                },
            }

        if intent == "create_diet_plan":
            plan_period = str(params.get("plan_period") or "weekly").lower()
            if plan_period not in {"daily", "weekly"}:
                plan_period = "weekly"
            budget_period = str(params.get("budget_period") or ("weekly" if plan_period == "weekly" else "daily")).lower()
            raw_budget = params.get("budget_inr")
            if raw_budget is not None:
                try:
                    budget_val = float(raw_budget)
                except (TypeError, ValueError):
                    return self._clarification_response(
                        cleaned, intent, params, ctx, "Please specify a valid budget amount in INR."
                    )
                if budget_val < 20:
                    return self._clarification_response(
                        cleaned, intent, params, ctx,
                        "Food budget must be at least ₹20. What budget would you like for your meal plan?"
                    )
                daily_budget = round(budget_val / 7.0, 2) if (budget_period == "weekly" and budget_val >= 140) else budget_val
                daily_budget = max(20.0, daily_budget)
            else:
                daily_budget = float(profile.daily_food_budget or 200.0)

            goal = _normalize_goal_token(params.get("goal"), profile.fitness_goal or "general_fitness")
            hostel = bool(params.get("hostel_friendly", False))
            pref = str(params.get("dietary_preference") or profile.dietary_preference or "balanced")

            final_params = {
                "plan_period": plan_period,
                "budget_inr": raw_budget or daily_budget,
                "budget_period": budget_period,
                "daily_budget": daily_budget,
                "hostel_friendly": hostel,
                "dietary_preference": pref,
                "goal": goal,
            }
            req = DietGenerateRequest(
                plan_period=plan_period,
                fitness_goal=goal,
                daily_budget=daily_budget,
                dietary_preference=pref,
                hostel_friendly=hostel,
                number_of_meals=4,
            )
            preview = DietService(self.groq_service).generate_diet_plan(
                db=db, user=user, req=req, persist=False
            )
            return {
                "transcript": cleaned,
                "intent": intent,
                "parameters": final_params,
                "status": "completed",
                "requires_confirmation": True,
                "assistant_message": (
                    f"Generated a {plan_period} {pref} meal plan{' (hostel/mess friendly)' if hostel else ''} within ~₹{daily_budget:.0f}/day. Review and save it below."
                ),
                "result_type": "diet_plan",
                "result_data": preview,
                "conversation_context": {
                    "last_intent": intent,
                    "last_parameters": final_params,
                },
            }

        if intent == "log_food":
            food_text = str(params.get("food_text") or cleaned).strip()
            record = FoodIntelligenceService(self.groq_service).parse_voice_food(
                db=db, user=user, transcript=food_text, meal_type="snack"
            )
            draft_data = {
                "id": record.id,
                "raw_transcript": record.raw_transcript,
                "meal_type": record.meal_type,
                "detected_meal_type": record.meal_type,
                "parsed_items": record.parsed_items_json,
                "confirmed": record.confirmed,
            }
            return {
                "transcript": cleaned,
                "intent": intent,
                "parameters": {"food_text": food_text, "meal_type": record.meal_type},
                "status": "confirmation_required",
                "requires_confirmation": True,
                "assistant_message": (
                    f"Parsed {len(record.parsed_items_json)} food item(s) for {record.meal_type}. Review or edit quantities below and confirm to save."
                ),
                "result_type": "food_log_draft",
                "result_data": draft_data,
                "conversation_context": {
                    "last_intent": intent,
                    "last_parameters": {"food_text": food_text},
                },
            }

        if intent == "log_water":
            try:
                amt = int(params.get("amount_ml") or 250)
            except (TypeError, ValueError):
                amt = 250
            if amt < 50 or amt > 5000:
                return self._clarification_response(
                    cleaned, intent, params, ctx,
                    "Water amount per log should be between 50 ml and 5000 ml."
                )
            return {
                "transcript": cleaned,
                "intent": intent,
                "parameters": {"amount_ml": amt},
                "status": "confirmation_required",
                "requires_confirmation": True,
                "assistant_message": f"Confirm logging {amt} ml of water to today's hydration tracker?",
                "result_type": "water_log_confirm",
                "result_data": {"amount_ml": amt},
                "conversation_context": {"last_intent": intent, "last_parameters": {"amount_ml": amt}},
            }

        if intent == "show_water":
            water = WellnessService().get_water_summary(db, user)
            return {
                "transcript": cleaned,
                "intent": intent,
                "parameters": {},
                "status": "completed",
                "requires_confirmation": False,
                "assistant_message": (
                    f"You have logged {water['today_ml']} ml of water today out of your {water['goal_ml']} ml goal ({water['progress_pct']}%)."
                ),
                "result_type": "water_summary",
                "result_data": water,
                "conversation_context": {"last_intent": intent, "last_parameters": {}},
            }

        if intent == "show_sleep_data":
            sleep = WellnessService().get_sleep_summary(db, user)
            latest = sleep.get("latest_sleep_hours")
            msg = (
                f"Your latest logged sleep is {latest} hours (7-day average: {sleep['weekly_average_hours']} hrs; goal: {sleep['sleep_goal_hours']} hrs)."
                if latest is not None
                else f"No sleep logs recorded yet. Your sleep goal is {sleep['sleep_goal_hours']} hrs/night."
            )
            return {
                "transcript": cleaned,
                "intent": intent,
                "parameters": {},
                "status": "completed",
                "requires_confirmation": False,
                "assistant_message": msg,
                "result_type": "sleep_summary",
                "result_data": sleep,
                "conversation_context": {"last_intent": intent, "last_parameters": {}},
            }

        if intent == "show_steps":
            steps = WellnessService().get_steps_summary(db, user)
            return {
                "transcript": cleaned,
                "intent": intent,
                "parameters": {},
                "status": "completed",
                "requires_confirmation": False,
                "assistant_message": (
                    f"You have logged {steps['today_steps']} steps today out of your {steps['daily_goal']} daily goal ({steps['progress_pct']}%)."
                ),
                "result_type": "steps_summary",
                "result_data": steps,
                "conversation_context": {"last_intent": intent, "last_parameters": {}},
            }

        if intent == "show_calories":
            food_sum = FoodIntelligenceService(self.groq_service).get_nutrition_summary(db, user)
            dash = ProgressService(self.groq_service).build_dashboard(db, user)
            q_lower = cleaned.lower()
            if "burn" in q_lower:
                msg = (
                    f"Exact burned calories aren't tracked without a wearable sensor, but today you logged "
                    f"{dash['steps_today']['today_steps']} steps and {dash['total_workouts_completed']} total completed workouts "
                    f"({dash['total_workout_minutes']} active min overall). Food intake today: {food_sum['consumed']['calories']} kcal."
                )
            else:
                msg = (
                    f"Today you consumed {food_sum['consumed']['calories']} kcal "
                    f"(Protein {food_sum['consumed']['protein']}g, Carbs {food_sum['consumed']['carbohydrates']}g, Fats {food_sum['consumed']['fats']}g). "
                    f"Remaining today: {food_sum['remaining_calories']} kcal."
                )
            return {
                "transcript": cleaned,
                "intent": intent,
                "parameters": {},
                "status": "completed",
                "requires_confirmation": False,
                "assistant_message": msg,
                "result_type": "nutrition_summary",
                "result_data": {"nutrition": food_sum, "dashboard": dash},
                "conversation_context": {"last_intent": intent, "last_parameters": {}},
            }

        if intent == "show_progress":
            dash = ProgressService(self.groq_service).build_dashboard(db, user)
            msg = (
                f"Progress snapshot: {dash['weekly_workouts_completed']} workout(s) this week, "
                f"{dash['total_workouts_completed']} total completed ({dash['total_workout_minutes']} active min), "
                f"{dash['streaks']['current_workout_streak']}-day workout streak."
            )
            return {
                "transcript": cleaned,
                "intent": intent,
                "parameters": {},
                "status": "completed",
                "requires_confirmation": False,
                "assistant_message": msg,
                "result_type": "progress_summary",
                "result_data": dash,
                "conversation_context": {"last_intent": intent, "last_parameters": {}},
            }

        if intent == "start_workout":
            plans = WorkoutRepository.list_plans(db, user.id)
            schedules = WorkoutRepository.list_scheduled(db, user.id)
            latest_plan = plans[0] if plans else None
            return {
                "transcript": cleaned,
                "intent": intent,
                "parameters": {},
                "status": "confirmation_required",
                "requires_confirmation": True,
                "assistant_message": (
                    f"Ready to open Workout Tracker{' with your plan: ' + latest_plan.title if latest_plan else ''}?"
                ),
                "result_type": "start_workout_confirm",
                "result_data": {
                    "target_route": "/workouts",
                    "latest_plan_id": latest_plan.id if latest_plan else None,
                    "latest_plan_title": latest_plan.title if latest_plan else None,
                    "scheduled_count": len(schedules),
                },
                "conversation_context": {"last_intent": intent, "last_parameters": {}},
            }

        if intent == "get_ai_coach_recommendation":
            mode = str(params.get("energy_mode") or "normal")
            if mode not in {"normal", "low_energy", "missed_workout"}:
                mode = "normal"
            rec = CoachService(self.groq_service).generate_daily_coaching(
                db=db, user=user, energy_mode=mode, recommendation_type="daily"
            )
            return {
                "transcript": cleaned,
                "intent": intent,
                "parameters": {"energy_mode": mode},
                "status": "completed",
                "requires_confirmation": False,
                "assistant_message": rec["message"],
                "result_type": "coach_recommendation",
                "result_data": rec,
                "conversation_context": {"last_intent": intent, "last_parameters": {"energy_mode": mode}},
            }

        if intent == "navigate":
            route = str(params.get("target_route") or "/dashboard")
            label = str(params.get("label") or route.strip("/").replace("-", " ").title())
            return {
                "transcript": cleaned,
                "intent": intent,
                "parameters": {"target_route": route, "label": label},
                "status": "completed",
                "requires_confirmation": False,
                "assistant_message": f"Opening {label}.",
                "result_type": "navigate",
                "result_data": {"target_route": route, "label": label},
                "conversation_context": {"last_intent": intent, "last_parameters": {"target_route": route}},
            }

        # Default: ask_ai_mentor using existing RAG ChatService
        question = str(params.get("question") or cleaned)
        chat_res = ChatService(self.groq_service, self.rag_service).send_message(
            db=db, user=user, message_text=question, conversation_id=None, include_rag=True
        )
        return {
            "transcript": cleaned,
            "intent": "ask_ai_mentor",
            "parameters": {"question": question},
            "status": "completed",
            "requires_confirmation": False,
            "assistant_message": chat_res["reply"],
            "result_type": "mentor_reply",
            "result_data": chat_res,
            "conversation_context": {"last_intent": "ask_ai_mentor", "last_parameters": {"question": question}},
        }

    @staticmethod
    def _clarification_response(
        transcript: str,
        intent: str,
        params: Dict[str, Any],
        ctx: Dict[str, Any],
        message: str,
    ) -> Dict[str, Any]:
        return {
            "transcript": transcript,
            "intent": intent,
            "parameters": params,
            "status": "clarification_needed",
            "requires_confirmation": False,
            "assistant_message": message,
            "result_type": "clarification",
            "result_data": {"message": message},
            "conversation_context": ctx,
        }
