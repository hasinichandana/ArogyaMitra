"""Healthy Dining-Out Assistant routes."""

from typing import Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.dependencies import enforce_ai_rate_limit, get_current_user
from app.database.database import get_db
from app.database.models import User
from app.services.coach_service import CoachService
from app.services.groq_service import GroqService, get_groq_service
from app.utils.responses import success_response

router = APIRouter(prefix="/dining", tags=["Healthy Dining-Out Assistant"])


class DiningRecommendRequest(BaseModel):
    meal_name: str = Field(..., min_length=2, max_length=160)
    restaurant_type: str = Field(default="Indian restaurant", max_length=100)
    dietary_preference: Optional[str] = Field(default=None, max_length=60)


@router.get("/search")
def search_dining_meals(
    q: str = Query(default="", max_length=120),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    service = CoachService(groq_service)
    items = service.search_dining_options(db, current_user, query=q)
    return success_response(
        message="Dining-out options retrieved successfully",
        data=items,
    )


@router.post("/recommend")
def recommend_dining_choices(
    payload: DiningRecommendRequest,
    current_user: User = Depends(enforce_ai_rate_limit),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    service = CoachService(groq_service)
    result = service.recommend_dining_out(
        db=db,
        user=current_user,
        meal_name=payload.meal_name.strip(),
        restaurant_type=payload.restaurant_type.strip(),
        dietary_preference=payload.dietary_preference,
    )
    return success_response(
        message="Dining-out recommendations generated successfully",
        data=result,
    )
