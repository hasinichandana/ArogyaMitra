"""Workout plan generation, CRUD, and completion routes."""

from datetime import date
from typing import Any, Dict

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.dependencies import enforce_ai_rate_limit, get_current_user
from app.database.database import get_db
from app.database.models import User
from app.database.schemas import (
    WorkoutCompleteRequest,
    WorkoutGenerateRequest,
    WorkoutLogOut,
    WorkoutPlanOut,
    WorkoutUpdateRequest,
)
from app.repositories.workout_repository import WorkoutRepository
from app.services.groq_service import GroqService, get_groq_service
from app.services.workout_service import WorkoutService
from app.utils.responses import AppError, success_response

router = APIRouter(prefix="/workouts", tags=["Workouts"])


class WorkoutSaveRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=200)
    goal: str = Field(default="general_fitness", min_length=2, max_length=80)
    experience_level: str = Field(default="beginner", min_length=2, max_length=40)
    plan_json: Dict[str, Any] = Field(...)


@router.post("/save", status_code=status.HTTP_201_CREATED)
def save_previewed_workout(
    payload: WorkoutSaveRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plan = WorkoutRepository.create_plan(
        db=db,
        user_id=current_user.id,
        title=payload.title.strip(),
        goal=payload.goal.strip(),
        experience_level=payload.experience_level.strip(),
        plan_json=payload.plan_json,
    )
    return success_response(
        message="Workout plan saved successfully",
        data=WorkoutPlanOut.model_validate(plan).model_dump(mode="json"),
        status_code=status.HTTP_201_CREATED,
    )


@router.post("/generate", status_code=status.HTTP_201_CREATED)
def generate_workout(
    payload: WorkoutGenerateRequest,
    current_user: User = Depends(enforce_ai_rate_limit),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    service = WorkoutService(groq_service)
    plan = service.generate_workout_plan(db=db, user=current_user, req=payload)
    return success_response(
        message="Workout generated successfully",
        data=WorkoutPlanOut.model_validate(plan).model_dump(mode="json"),
        status_code=status.HTTP_201_CREATED,
    )


@router.get("")
def list_workouts(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plans = WorkoutRepository.list_plans(db, current_user.id)
    return success_response(
        message="Workout plans retrieved successfully",
        data=[WorkoutPlanOut.model_validate(p).model_dump(mode="json") for p in plans],
    )


@router.get("/{plan_id}")
def get_workout(
    plan_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plan = WorkoutRepository.get_plan(db, current_user.id, plan_id)
    if plan is None:
        raise AppError(
            message="Workout plan not found.",
            status_code=status.HTTP_404_NOT_FOUND,
            errors={"workout_id": "Not found"},
        )
    return success_response(
        message="Workout plan retrieved successfully",
        data=WorkoutPlanOut.model_validate(plan).model_dump(mode="json"),
    )


@router.put("/{plan_id}")
def update_workout(
    plan_id: int,
    payload: WorkoutUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plan = WorkoutRepository.get_plan(db, current_user.id, plan_id)
    if plan is None:
        raise AppError(
            message="Workout plan not found.",
            status_code=status.HTTP_404_NOT_FOUND,
            errors={"workout_id": "Not found"},
        )
    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        setattr(plan, field, value)
    db.commit()
    db.refresh(plan)

    return success_response(
        message="Workout plan updated successfully",
        data=WorkoutPlanOut.model_validate(plan).model_dump(mode="json"),
    )


@router.delete("/{plan_id}")
def delete_workout(
    plan_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plan = WorkoutRepository.get_plan(db, current_user.id, plan_id)
    if plan is None:
        raise AppError(
            message="Workout plan not found.",
            status_code=status.HTTP_404_NOT_FOUND,
            errors={"workout_id": "Not found"},
        )
    WorkoutRepository.delete_plan(db, plan)
    return success_response(message="Workout plan deleted successfully", data={"id": plan_id})


@router.post("/{plan_id}/complete", status_code=status.HTTP_201_CREATED)
def complete_workout(
    plan_id: int,
    payload: WorkoutCompleteRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plan = WorkoutRepository.get_plan(db, current_user.id, plan_id)
    if plan is None:
        raise AppError(
            message="Workout plan not found.",
            status_code=status.HTTP_404_NOT_FOUND,
            errors={"workout_id": "Not found"},
        )

    log = WorkoutRepository.create_log(
        db=db,
        user_id=current_user.id,
        workout_plan_id=plan.id,
        scheduled_date=payload.scheduled_date or date.today(),
        completed=payload.completed,
        duration_minutes=payload.duration_minutes or 45,
        notes=payload.notes,
    )
    return success_response(
        message="Workout completion logged successfully",
        data=WorkoutLogOut.model_validate(log).model_dump(mode="json"),
        status_code=status.HTTP_201_CREATED,
    )
