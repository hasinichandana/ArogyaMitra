"""Nutrition, diet plan, mess menu, weight log, and chat repositories."""

from datetime import datetime, timezone
from typing import List, Optional

from fastapi import status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.database.models import (
    ChatConversation,
    ChatMessage,
    DietPlan,
    FoodItem,
    FoodLog,
    MessMenuItem,
    WeightLog,
)
from app.utils.portion_math import (
    build_default_serving_options,
    infer_base_unit_from_serving,
    parse_grams_from_serving_size,
)
from app.utils.responses import AppError


class NutritionRepository:
    """Data access for food items, food logs, diet plans, and mess menu."""

    @staticmethod
    def _build_food_filter(query: str = "", category: Optional[str] = None, user_id: Optional[int] = None):
        filters = []
        if user_id is not None:
            filters.append(or_(FoodItem.is_custom.is_(False), FoodItem.user_id == user_id))
        else:
            filters.append(FoodItem.is_custom.is_(False))
        if query and query.strip():
            term = f"%{query.strip()}%"
            filters.append(
                or_(
                    FoodItem.name.ilike(term),
                    FoodItem.category.ilike(term),
                    FoodItem.aliases.ilike(term),
                )
            )
        if category and category.strip() and category.strip().lower() != "all":
            filters.append(FoodItem.category.ilike(category.strip()))
        return filters

    @staticmethod
    def search_foods(
        db: Session,
        query: str = "",
        category: Optional[str] = None,
        user_id: Optional[int] = None,
        limit: int = 200,
        offset: int = 0,
    ) -> List[FoodItem]:
        q = db.query(FoodItem)
        for f in NutritionRepository._build_food_filter(query, category, user_id):
            q = q.filter(f)
        return (
            q.order_by(FoodItem.category.asc(), FoodItem.name.asc())
            .offset(max(0, offset))
            .limit(max(1, limit))
            .all()
        )

    @staticmethod
    def count_foods(
        db: Session,
        query: str = "",
        category: Optional[str] = None,
        user_id: Optional[int] = None,
    ) -> int:
        q = db.query(FoodItem)
        for f in NutritionRepository._build_food_filter(query, category, user_id):
            q = q.filter(f)
        return q.count()

    @staticmethod
    def list_food_categories(db: Session, user_id: Optional[int] = None) -> List[str]:
        q = db.query(FoodItem.category).distinct()
        if user_id is not None:
            q = q.filter(or_(FoodItem.is_custom.is_(False), FoodItem.user_id == user_id))
        else:
            q = q.filter(FoodItem.is_custom.is_(False))
        return sorted([row[0] for row in q.all() if row[0]])

    @staticmethod
    def get_food_by_id(db: Session, food_id: int, user_id: Optional[int] = None) -> Optional[FoodItem]:
        q = db.query(FoodItem).filter(FoodItem.id == food_id)
        if user_id is not None:
            q = q.filter(or_(FoodItem.is_custom.is_(False), FoodItem.user_id == user_id))
        return q.first()

    @staticmethod
    def create_custom_food(db: Session, user_id: int, data: dict) -> FoodItem:
        clean_name = str(data.get("name") or "").strip()
        dup = (
            db.query(FoodItem)
            .filter(
                FoodItem.name.ilike(clean_name),
                or_(FoodItem.is_custom.is_(False), FoodItem.user_id == user_id),
            )
            .first()
        )
        if dup is not None:
            raise AppError(
                message=f'Food item "{clean_name}" already exists in the database.',
                status_code=status.HTTP_409_CONFLICT,
                errors={"name": "Duplicate food name"},
            )

        ss = data.get("serving_size", "1 serving")
        grams = data.get("serving_grams") or parse_grams_from_serving_size(ss)
        amt, unit = infer_base_unit_from_serving(ss)
        payload = {
            **data,
            "name": clean_name,
            "base_serving_amount": amt,
            "base_serving_unit": unit,
            "serving_grams": grams,
            "serving_options_json": build_default_serving_options(ss, grams),
            "image_url": data.get("image_url") or "/images/foods/default_food.svg",
            "data_source": "User Custom Entry",
            "data_confidence": "user_custom",
        }
        food = FoodItem(**payload, is_custom=True, user_id=user_id)
        db.add(food)
        db.commit()
        db.refresh(food)
        return food

    @staticmethod
    def create_food_log(db: Session, user_id: int, data: dict) -> FoodLog:
        entry = FoodLog(user_id=user_id, **data)
        db.add(entry)
        db.commit()
        db.refresh(entry)
        return entry

    @staticmethod
    def list_food_logs(db: Session, user_id: int, limit: int = 100) -> List[FoodLog]:
        return (
            db.query(FoodLog)
            .filter(FoodLog.user_id == user_id)
            .order_by(FoodLog.logged_at.desc(), FoodLog.id.desc())
            .limit(limit)
            .all()
        )

    @staticmethod
    def get_food_log(db: Session, user_id: int, log_id: int) -> Optional[FoodLog]:
        return (
            db.query(FoodLog)
            .filter(FoodLog.id == log_id, FoodLog.user_id == user_id)
            .first()
        )

    @staticmethod
    def delete_food_log(db: Session, entry: FoodLog) -> None:
        db.delete(entry)
        db.commit()

    @staticmethod
    def create_diet_plan(
        db: Session, user_id: int, title: str, budget: float, plan_json: dict
    ) -> DietPlan:
        plan = DietPlan(user_id=user_id, title=title, budget=budget, plan_json=plan_json)
        db.add(plan)
        db.commit()
        db.refresh(plan)
        return plan

    @staticmethod
    def list_diet_plans(db: Session, user_id: int) -> List[DietPlan]:
        return (
            db.query(DietPlan)
            .filter(DietPlan.user_id == user_id)
            .order_by(DietPlan.created_at.desc(), DietPlan.id.desc())
            .all()
        )

    @staticmethod
    def get_diet_plan(db: Session, user_id: int, plan_id: int) -> Optional[DietPlan]:
        return (
            db.query(DietPlan)
            .filter(DietPlan.id == plan_id, DietPlan.user_id == user_id)
            .first()
        )

    @staticmethod
    def delete_diet_plan(db: Session, plan: DietPlan) -> None:
        db.delete(plan)
        db.commit()

    @staticmethod
    def list_mess_menu(
        db: Session,
        available_day: Optional[str] = None,
        meal_type: Optional[str] = None,
    ) -> List[MessMenuItem]:
        q = db.query(MessMenuItem)
        if available_day:
            q = q.filter(MessMenuItem.available_day.ilike(available_day.strip()))
        if meal_type:
            q = q.filter(MessMenuItem.meal_type.ilike(meal_type.strip()))
        return q.order_by(MessMenuItem.available_day.asc(), MessMenuItem.meal_type.asc()).all()


class ProgressAndChatRepository:
    """Data access for weight logs and AI chat conversations/messages."""

    @staticmethod
    def add_weight_log(
        db: Session, user_id: int, weight_kg: float, logged_at: Optional[datetime] = None
    ) -> WeightLog:
        entry = WeightLog(
            user_id=user_id,
            weight_kg=weight_kg,
            logged_at=logged_at or datetime.now(timezone.utc),
        )
        db.add(entry)
        db.commit()
        db.refresh(entry)
        return entry

    @staticmethod
    def list_weight_logs(db: Session, user_id: int) -> List[WeightLog]:
        return (
            db.query(WeightLog)
            .filter(WeightLog.user_id == user_id)
            .order_by(WeightLog.logged_at.asc(), WeightLog.id.asc())
            .all()
        )

    @staticmethod
    def create_conversation(db: Session, user_id: int, title: str) -> ChatConversation:
        conv = ChatConversation(user_id=user_id, title=title)
        db.add(conv)
        db.commit()
        db.refresh(conv)
        return conv

    @staticmethod
    def get_conversation(
        db: Session, user_id: int, conversation_id: int
    ) -> Optional[ChatConversation]:
        return (
            db.query(ChatConversation)
            .filter(
                ChatConversation.id == conversation_id,
                ChatConversation.user_id == user_id,
            )
            .first()
        )

    @staticmethod
    def list_conversations(db: Session, user_id: int) -> List[ChatConversation]:
        return (
            db.query(ChatConversation)
            .filter(ChatConversation.user_id == user_id)
            .order_by(ChatConversation.created_at.desc(), ChatConversation.id.desc())
            .all()
        )

    @staticmethod
    def add_chat_message(
        db: Session, conversation_id: int, role: str, message: str
    ) -> ChatMessage:
        msg = ChatMessage(conversation_id=conversation_id, role=role, message=message)
        db.add(msg)
        db.commit()
        db.refresh(msg)
        return msg

    @staticmethod
    def list_messages(db: Session, conversation_id: int, limit: int = 20) -> List[ChatMessage]:
        rows = (
            db.query(ChatMessage)
            .filter(ChatMessage.conversation_id == conversation_id)
            .order_by(ChatMessage.created_at.desc(), ChatMessage.id.desc())
            .limit(limit)
            .all()
        )
        return list(reversed(rows))
