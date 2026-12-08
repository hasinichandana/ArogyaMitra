"""Smart reminder preferences and notification history routes."""

from typing import Literal, Optional

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.database.database import get_db
from app.database.models import User
from app.services.wellness_service import WellnessService
from app.utils.responses import success_response

router = APIRouter(prefix="/reminders", tags=["Smart Reminders"])


class ReminderUpdateRequest(BaseModel):
    reminder_type: Literal["workout", "meal", "water", "sleep", "activity", "coach"]
    enabled: bool
    reminder_time: str = Field(..., min_length=4, max_length=20)
    timezone: str = Field(default="Asia/Kolkata", min_length=2, max_length=64)
    label: Optional[str] = Field(default=None, max_length=160)


class NotificationLogRequest(BaseModel):
    reminder_type: Literal["workout", "meal", "water", "sleep", "activity", "coach"]
    title: str = Field(..., min_length=2, max_length=160)
    body: str = Field(..., min_length=2, max_length=300)
    status: str = Field(default="sent", max_length=30)


@router.get("")
def list_reminders(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return success_response(
        message="Reminder preferences retrieved successfully",
        data=WellnessService().get_or_init_reminders(db, current_user),
    )


@router.put("")
def update_reminder(
    payload: ReminderUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    updated = WellnessService().update_reminder(db, current_user, payload.model_dump())
    return success_response(
        message="Reminder preference updated successfully",
        data=updated,
    )


@router.get("/history")
def list_notification_history(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return success_response(
        message="Notification history retrieved successfully",
        data=WellnessService().list_notification_history(db, current_user),
    )


@router.post("/log", status_code=status.HTTP_201_CREATED)
def record_notification(
    payload: NotificationLogRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    logged = WellnessService().log_notification(
        db=db,
        user=current_user,
        reminder_type=payload.reminder_type,
        title=payload.title,
        body=payload.body,
        status_label=payload.status,
    )
    return success_response(
        message="Notification recorded",
        data=logged,
        status_code=status.HTTP_201_CREATED,
    )
