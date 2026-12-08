"""Fitness progress dashboard, weight tracking, workout history, and AI report routes."""

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.dependencies import enforce_ai_rate_limit, get_current_user
from app.database.database import get_db
from app.database.models import User
from app.database.schemas import WeightLogCreateRequest, WeightLogOut, WorkoutLogOut
from app.repositories.nutrition_repository import ProgressAndChatRepository
from app.repositories.user_repository import UserRepository
from app.repositories.workout_repository import WorkoutRepository
from app.services.groq_service import GroqService, get_groq_service
from app.services.progress_service import ProgressService
from app.utils.responses import success_response

router = APIRouter(prefix="/progress", tags=["Progress"])


@router.get("/dashboard")
def get_progress_dashboard(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    service = ProgressService(groq_service)
    dashboard = service.build_dashboard(db, current_user)
    return success_response(
        message="Progress dashboard retrieved successfully",
        data=dashboard,
    )


@router.post("/weight", status_code=status.HTTP_201_CREATED)
def log_weight(
    payload: WeightLogCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    entry = ProgressAndChatRepository.add_weight_log(
        db=db,
        user_id=current_user.id,
        weight_kg=payload.weight_kg,
        logged_at=payload.logged_at,
    )
    # Keep profile current weight synchronized with latest weight log
    profile = UserRepository.get_or_create_profile(db, current_user.id)
    profile.weight_kg = payload.weight_kg
    db.commit()

    return success_response(
        message="Weight logged successfully",
        data=WeightLogOut.model_validate(entry).model_dump(mode="json"),
        status_code=status.HTTP_201_CREATED,
    )


@router.get("/weight-history")
def get_weight_history(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    entries = ProgressAndChatRepository.list_weight_logs(db, current_user.id)
    return success_response(
        message="Weight history retrieved successfully",
        data=[WeightLogOut.model_validate(e).model_dump(mode="json") for e in entries],
    )


@router.get("/workout-history")
def get_workout_history(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    logs = WorkoutRepository.list_logs(db, current_user.id)
    return success_response(
        message="Workout history retrieved successfully",
        data=[WorkoutLogOut.model_validate(log).model_dump(mode="json") for log in logs],
    )


@router.get("/report")
def get_progress_report(
    current_user: User = Depends(enforce_ai_rate_limit),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    service = ProgressService(groq_service)
    report = service.generate_progress_report(db, current_user)
    return success_response(
        message="Progress report generated successfully",
        data=report,
    )
