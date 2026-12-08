"""AI Fitness Mentor conversational coaching service with RAG grounding and nutrition accuracy."""

import json
import re
from typing import Any, Dict, List, Optional

from fastapi import status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.database.models import ChatConversation, User
from app.repositories.nutrition_repository import NutritionRepository, ProgressAndChatRepository
from app.repositories.user_repository import UserRepository
from app.repositories.workout_repository import WorkoutRepository
from app.services.groq_service import GroqService
from app.services.rag_service import RAGService
from app.utils.nutrition_math import compute_profile_nutrition_metrics
from app.utils.responses import AppError


def clean_mentor_reply(text: str) -> str:
    """Remove any accidental internal file citations or LaTeX wrappers while preserving Markdown."""
    cleaned = text.strip()
    # Strip internal [Source: foo.md] or (Source: foo.md) references
    cleaned = re.sub(r"\[?\bSource:\s*[A-Za-z0-9_.-]+\.md\]?", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b[a-z_]+\.md\b", "", cleaned)
    # Collapse excessive blank lines left after stripping
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return cleaned


class ChatService:
    """Orchestrates RAG retrieval, profile context, conversation memory, and Groq replies."""

    def __init__(self, groq_service: GroqService, rag_service: Optional[RAGService] = None) -> None:
        self.groq_service = groq_service
        self.rag_service = rag_service

    def send_message(
        self,
        db: Session,
        user: User,
        message_text: str,
        conversation_id: int | None = None,
        include_rag: bool = True,
    ) -> Dict[str, Any]:
        if conversation_id is not None:
            conversation = ProgressAndChatRepository.get_conversation(db, user.id, conversation_id)
            if conversation is None:
                raise AppError(
                    message="Conversation not found.",
                    status_code=status.HTTP_404_NOT_FOUND,
                    errors={"conversation_id": "Not found or does not belong to user"},
                )
        else:
            title = message_text[:60].strip() or "Fitness Coaching Chat"
            conversation = ProgressAndChatRepository.create_conversation(db, user.id, title=title)

        prior_messages = ProgressAndChatRepository.list_messages(db, conversation.id, limit=10)
        user_msg = ProgressAndChatRepository.add_chat_message(
            db, conversation.id, role="user", message=message_text
        )

        profile = UserRepository.get_or_create_profile(db, user.id)
        raw_profile = {
            "name": user.full_name,
            "age": profile.age,
            "gender": profile.gender,
            "height_cm": profile.height_cm,
            "weight_kg": profile.weight_kg,
            "target_weight_kg": profile.target_weight_kg,
            "fitness_goal": profile.fitness_goal,
            "activity_level": profile.activity_level,
            "workout_experience": profile.workout_experience,
            "dietary_preference": profile.dietary_preference,
            "daily_food_budget_inr": profile.daily_food_budget,
            "available_equipment": profile.available_equipment,
            "workout_days_per_week": profile.workout_days_per_week,
            "workout_duration_minutes": profile.workout_duration_minutes,
        }
        known_profile = {k: v for k, v in raw_profile.items() if v not in (None, [], "")}
        missing_fields = [k for k, v in raw_profile.items() if v in (None, [], "")]

        nutrition_metrics = compute_profile_nutrition_metrics(profile)
        recent_foods = NutritionRepository.list_food_logs(db, user.id, limit=5)
        recent_workouts = WorkoutRepository.list_logs(db, user.id)
        recent_weights = ProgressAndChatRepository.list_weight_logs(db, user.id)
        logged_snapshot = {
            "total_completed_workouts": sum(1 for w in recent_workouts if w.completed),
            "latest_weight_kg": recent_weights[-1].weight_kg if recent_weights else None,
            "recent_food_logs": [
                {"food": f.food_name, "meal_type": f.meal_type, "calories": f.calories, "protein_g": f.protein}
                for f in recent_foods[:5]
            ],
        }

        retrieved_chunks: List[Dict[str, Any]] = []
        if include_rag and self.rag_service is not None:
            retrieved_chunks = self.rag_service.retrieve(message_text)

        rag_section = ""
        if retrieved_chunks:
            notes = "\n\n".join(c["content"] for c in retrieved_chunks)
            rag_section = (
                "\n\nBackground Fitness Reference Notes (use naturally without citing filenames):\n"
                f"{notes}"
            )

        system_prompt = (
            "You are ArogyaMitra, a friendly and practical AI fitness and nutrition coach.\n\n"
            "RESPONSE STYLE RULES:\n"
            "- Be conversational, clear, and concise. Give the direct answer first and finish every sentence.\n"
            "- Use clean Markdown (**bold** and bullet points; short ### subheadings only when multi-section plans need structure).\n"
            "- For simple questions, reply in 2-4 concise sentences. Only write longer responses when the user asks for a full plan or detailed breakdown.\n"
            "- Do NOT use markdown tables, LaTeX math ($...$), excessive emojis, raw JSON, or repetitive intros/outros.\n"
            "- NEVER mention internal file names, knowledge base filenames, or retrieval sources.\n"
            "- For meal plan requests, use Breakfast, Lunch, Snack, and Dinner bullets.\n"
            "- For workout requests, list each exercise clearly with sets, reps, and rest duration.\n\n"
            "ACCURACY & SAFETY RULES:\n"
            "- Use ONLY the verified user profile and logged snapshot below. NEVER invent or assume missing age, height, weight, gender, activity level, budget, or workouts.\n"
            "- If essential details (such as weight, height, age, or gender for calorie targets) are missing, briefly ask the user for them.\n"
            "- When biometric data is complete, align any calorie/macro numbers with the pre-calculated Mifflin-St Jeor reference metrics below.\n"
            "- Never recommend extreme or crash weight loss (never below 1200 kcal/day for women or 1500 kcal/day for men, or >0.75 kg/week).\n"
            "- Never treat a user's target weight as automatically healthy if it falls in an underweight BMI range (<18.5); gently prioritize healthy body composition instead.\n\n"
            f"Verified User Profile:\n{json.dumps(known_profile, ensure_ascii=False)}\n"
            f"Missing Profile Fields: {json.dumps(missing_fields)}\n"
            f"Logged Telemetry Snapshot:\n{json.dumps(logged_snapshot, ensure_ascii=False)}\n"
            f"Validated Nutrition & BMI Reference:\n{json.dumps(nutrition_metrics, ensure_ascii=False)}"
            f"{rag_section}"
        )

        llm_messages = [{"role": m.role, "content": m.message} for m in prior_messages]
        llm_messages.append({"role": "user", "content": message_text})

        settings = get_settings()
        if hasattr(self.groq_service, "generate_text_with_meta"):
            gen_meta = self.groq_service.generate_text_with_meta(
                system_prompt=system_prompt,
                messages=llm_messages,
                temperature=0.45,
                max_tokens=settings.GROQ_CHAT_MAX_TOKENS,
            )
            raw_reply = gen_meta["content"]
            finish_reason = gen_meta.get("finish_reason", "stop")
            is_incomplete = bool(gen_meta.get("is_incomplete", False))
        else:
            raw_reply = self.groq_service.generate_text(
                system_prompt=system_prompt,
                messages=llm_messages,
                temperature=0.45,
                max_tokens=settings.GROQ_CHAT_MAX_TOKENS,
            )
            finish_reason = "stop"
            is_incomplete = False

        reply_text = clean_mentor_reply(raw_reply)
        if not is_incomplete and reply_text and reply_text[-1] not in ".!?*\"')":
            # Detect sudden mid-sentence cutoffs even if finish_reason was missing
            if len(reply_text) > 120 and finish_reason == "length":
                is_incomplete = True

        assistant_msg = ProgressAndChatRepository.add_chat_message(
            db, conversation.id, role="assistant", message=reply_text
        )

        return {
            "conversation_id": conversation.id,
            "conversation_title": conversation.title,
            "user_message": {
                "id": user_msg.id,
                "role": user_msg.role,
                "message": user_msg.message,
                "created_at": user_msg.created_at.isoformat(),
            },
            "assistant_message": {
                "id": assistant_msg.id,
                "role": assistant_msg.role,
                "message": assistant_msg.message,
                "created_at": assistant_msg.created_at.isoformat(),
            },
            "reply": reply_text,
            "finish_reason": finish_reason,
            "is_incomplete": is_incomplete,
            "retrieved_sources": [
                {"source": c["source"], "chunk_id": c["chunk_id"], "score": c["score"]}
                for c in retrieved_chunks
            ],
        }

    def list_history(self, db: Session, user: User) -> List[Dict[str, Any]]:
        conversations: List[ChatConversation] = ProgressAndChatRepository.list_conversations(
            db, user.id
        )
        return [
            {
                "id": conv.id,
                "title": conv.title,
                "created_at": conv.created_at.isoformat(),
                "messages": [
                    {
                        "id": m.id,
                        "role": m.role,
                        "message": m.message,
                        "created_at": m.created_at.isoformat(),
                    }
                    for m in conv.messages
                ],
            }
            for conv in conversations
        ]
