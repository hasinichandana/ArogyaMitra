"""Water hydration, steps, sleep, and body measurement tracking routes."""

from datetime import date
from typing import Literal, Optional

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.database.database import get_db
from app.database.models import User
from app.services.wellness_service import WellnessService
from app.utils.responses import success_response

router = APIRouter(prefix="/wellness", tags=["Water, Steps, Sleep & Measurements"])


class WaterLogRequest(BaseModel):
    amount_ml: int = Field(..., ge=50, le=5000)


class WaterGoalRequest(BaseModel):
    goal_ml: int = Field(..., ge=500, le=10000)


class StepLogRequest(BaseModel):
    steps: int = Field(..., ge=0, le=200000)
    step_date: Optional[date] = None
    source: Literal["manual", "wearable_sync"] = "manual"
    device_name: Optional[str] = Field(default=None, max_length=80)


class SleepLogRequest(BaseModel):
    duration_hours: float = Field(..., gt=0, le=24)
    sleep_date: Optional[date] = None
    quality_rating: Optional[int] = Field(default=None, ge=1, le=5)
    source: Literal["manual", "wearable_sync"] = "manual"
    notes: Optional[str] = Field(default=None, max_length=300)


class BodyMeasurementRequest(BaseModel):
    waist_cm: Optional[float] = Field(default=None, ge=30, le=250)
    chest_cm: Optional[float] = Field(default=None, ge=40, le=250)
    hip_cm: Optional[float] = Field(default=None, ge=40, le=250)
    arm_cm: Optional[float] = Field(default=None, ge=15, le=100)
    thigh_cm: Optional[float] = Field(default=None, ge=20, le=150)
    notes: Optional[str] = Field(default=None, max_length=255)


@router.get("/water")
def get_water_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return success_response(
        message="Hydration summary retrieved successfully",
        data=WellnessService().get_water_summary(db, current_user),
    )


@router.post("/water", status_code=status.HTTP_201_CREATED)
def log_water(
    payload: WaterLogRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    entry = WellnessService().add_water_log(db, current_user, payload.amount_ml)
    return success_response(
        message="Water intake logged successfully",
        data={
            "id": entry.id,
            "amount_ml": entry.amount_ml,
            "logged_at": entry.logged_at.isoformat(),
        },
        status_code=status.HTTP_201_CREATED,
    )


@router.delete("/water/{log_id}")
def delete_water_log(
    log_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    WellnessService().delete_water_log(db, current_user, log_id)
    return success_response(message="Water log deleted", data={"id": log_id})


@router.put("/water/goal")
def update_water_goal(
    payload: WaterGoalRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal_ml = WellnessService().update_water_goal(db, current_user, payload.goal_ml)
    return success_response(
        message="Hydration goal updated successfully",
        data={"goal_ml": goal_ml},
    )


@router.get("/steps")
def get_steps(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return success_response(
        message="Steps summary retrieved successfully",
        data=WellnessService().get_steps_summary(db, current_user),
    )


@router.post("/steps", status_code=status.HTTP_201_CREATED)
def log_steps(
    payload: StepLogRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    entry = WellnessService().log_steps(
        db,
        current_user,
        steps=payload.steps,
        step_date=payload.step_date,
        source=payload.source,
        device_name=payload.device_name,
    )
    return success_response(
        message="Steps logged successfully",
        data={
            "id": entry.id,
            "steps": entry.steps,
            "step_date": str(entry.step_date),
            "source": entry.source,
            "device_name": entry.device_name,
        },
        status_code=status.HTTP_201_CREATED,
    )


@router.get("/sleep")
def get_sleep(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return success_response(
        message="Sleep summary retrieved successfully",
        data=WellnessService().get_sleep_summary(db, current_user),
    )


@router.post("/sleep", status_code=status.HTTP_201_CREATED)
def log_sleep(
    payload: SleepLogRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    entry = WellnessService().log_sleep(
        db,
        current_user,
        duration_hours=payload.duration_hours,
        sleep_date=payload.sleep_date,
        quality_rating=payload.quality_rating,
        source=payload.source,
        notes=payload.notes,
    )
    return success_response(
        message="Sleep logged successfully",
        data={
            "id": entry.id,
            "duration_hours": entry.duration_hours,
            "sleep_date": str(entry.sleep_date),
            "quality_rating": entry.quality_rating,
            "source": entry.source,
        },
        status_code=status.HTTP_201_CREATED,
    )


@router.get("/measurements")
def get_measurements(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return success_response(
        message="Body measurements retrieved successfully",
        data=WellnessService().list_measurements(db, current_user),
    )


@router.post("/measurements", status_code=status.HTTP_201_CREATED)
def add_measurement(
    payload: BodyMeasurementRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    entry = WellnessService().add_measurement(db, current_user, payload.model_dump())
    return success_response(
        message="Body measurements saved successfully",
        data={
            "id": entry.id,
            "waist_cm": entry.waist_cm,
            "chest_cm": entry.chest_cm,
            "hip_cm": entry.hip_cm,
            "arm_cm": entry.arm_cm,
            "thigh_cm": entry.thigh_cm,
            "measured_at": entry.measured_at.isoformat(),
        },
        status_code=status.HTTP_201_CREATED,
    )
