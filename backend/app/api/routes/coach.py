"""AI Motivational Coach, recommendation history, streaks, and achievements routes."""

from typing import Literal

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.dependencies import enforce_ai_rate_limit, get_current_user
from app.database.database import get_db
from app.database.models import User
from app.services.coach_service import CoachService
from app.services.groq_service import GroqService, get_groq_service
from app.services.wellness_service import WellnessService
from app.utils.responses import success_response

router = APIRouter(prefix="/coach", tags=["AI Motivational Coach"])


class CoachGenerateRequest(BaseModel):
    energy_mode: Literal["normal", "low_energy", "missed_workout"] = "normal"
    recommendation_type: Literal["daily", "weekly_summary", "recovery", "habit"] = "daily"


@router.post("/generate", status_code=status.HTTP_201_CREATED)
def generate_coaching_recommendation(
    payload: CoachGenerateRequest,
    current_user: User = Depends(enforce_ai_rate_limit),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    service = CoachService(groq_service)
    result = service.generate_daily_coaching(
        db=db,
        user=current_user,
        energy_mode=payload.energy_mode,
        recommendation_type=payload.recommendation_type,
    )
    return success_response(
        message="Coaching recommendation generated successfully",
        data=result,
        status_code=status.HTTP_201_CREATED,
    )


@router.get("/history")
def list_coaching_history(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    service = CoachService(groq_service)
    return success_response(
        message="Coaching recommendation history retrieved successfully",
        data=service.list_recommendation_history(db, current_user),
    )


@router.get("/streaks-achievements")
def get_streaks_and_achievements(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    data = WellnessService().refresh_streaks_and_achievements(db, current_user.id)
    return success_response(
        message="Streaks and achievements retrieved successfully",
        data=data,
    )
