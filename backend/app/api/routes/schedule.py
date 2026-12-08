"""Workout schedule CRUD routes."""

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.database.database import get_db
from app.database.models import User
from app.database.schemas import (
    ScheduleCreateRequest,
    ScheduleUpdateRequest,
    ScheduledWorkoutOut,
)
from app.repositories.workout_repository import WorkoutRepository
from app.utils.responses import AppError, success_response

router = APIRouter(prefix="/schedule", tags=["Schedule"])


@router.get("")
def get_schedule(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    items = WorkoutRepository.list_scheduled(db, current_user.id)
    return success_response(
        message="Schedule retrieved successfully",
        data=[ScheduledWorkoutOut.model_validate(i).model_dump(mode="json") for i in items],
    )


@router.post("", status_code=status.HTTP_201_CREATED)
def create_schedule(
    payload: ScheduleCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plan = WorkoutRepository.get_plan(db, current_user.id, payload.workout_plan_id)
    if plan is None:
        raise AppError(
            message="Workout plan not found.",
            status_code=status.HTTP_404_NOT_FOUND,
            errors={"workout_plan_id": "Not found or does not belong to user"},
        )

    item = WorkoutRepository.create_scheduled(
        db=db,
        user_id=current_user.id,
        workout_plan_id=payload.workout_plan_id,
        workout_date=payload.workout_date,
        status=payload.status,
        reminder_time=payload.reminder_time,
    )
    return success_response(
        message="Workout scheduled successfully",
        data=ScheduledWorkoutOut.model_validate(item).model_dump(mode="json"),
        status_code=status.HTTP_201_CREATED,
    )


@router.put("/{schedule_id}")
def update_schedule(
    schedule_id: int,
    payload: ScheduleUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = WorkoutRepository.get_scheduled(db, current_user.id, schedule_id)
    if item is None:
        raise AppError(
            message="Scheduled workout not found.",
            status_code=status.HTTP_404_NOT_FOUND,
            errors={"schedule_id": "Not found"},
        )

    updates = payload.model_dump(exclude_unset=True)
    if "workout_plan_id" in updates and updates["workout_plan_id"] is not None:
        plan = WorkoutRepository.get_plan(db, current_user.id, updates["workout_plan_id"])
        if plan is None:
            raise AppError(
                message="Workout plan not found.",
                status_code=status.HTTP_404_NOT_FOUND,
                errors={"workout_plan_id": "Not found or does not belong to user"},
            )

    for field, value in updates.items():
        setattr(item, field, value)
    db.commit()
    db.refresh(item)

    return success_response(
        message="Scheduled workout updated successfully",
        data=ScheduledWorkoutOut.model_validate(item).model_dump(mode="json"),
    )


@router.delete("/{schedule_id}")
def delete_schedule(
    schedule_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = WorkoutRepository.get_scheduled(db, current_user.id, schedule_id)
    if item is None:
        raise AppError(
            message="Scheduled workout not found.",
            status_code=status.HTTP_404_NOT_FOUND,
            errors={"schedule_id": "Not found"},
        )
    db.delete(item)
    db.commit()
    return success_response(message="Scheduled workout deleted successfully", data={"id": schedule_id})
