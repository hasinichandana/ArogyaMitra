"""Mess menu catalog and AI Mess Assistant recommendation routes."""

from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.dependencies import enforce_ai_rate_limit, get_current_user
from app.database.database import get_db
from app.database.models import User
from app.database.schemas import MessMenuItemOut, MessRecommendRequest
from app.repositories.nutrition_repository import NutritionRepository
from app.services.groq_service import GroqService, get_groq_service
from app.services.nutrition_service import NutritionService
from app.utils.responses import success_response

router = APIRouter(prefix="/mess", tags=["Mess Assistant"])


@router.get("/menu")
def get_mess_menu(
    day: Optional[str] = Query(default=None, max_length=30),
    meal_type: Optional[str] = Query(default=None, max_length=40),
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    items = NutritionRepository.list_mess_menu(db, available_day=day, meal_type=meal_type)
    return success_response(
        message="Mess menu retrieved successfully",
        data=[MessMenuItemOut.model_validate(i).model_dump(mode="json") for i in items],
    )


@router.post("/recommend")
def recommend_mess_meals(
    payload: MessRecommendRequest,
    current_user: User = Depends(enforce_ai_rate_limit),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    service = NutritionService(groq_service)
    recommendations = service.recommend_mess_meals(db=db, user=current_user, req=payload)
    return success_response(
        message="Mess meal recommendations generated successfully",
        data=recommendations,
    )
