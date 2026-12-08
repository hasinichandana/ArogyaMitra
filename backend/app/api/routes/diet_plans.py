"""Diet plan generation and CRUD routes."""

from typing import Any, Dict

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.dependencies import enforce_ai_rate_limit, get_current_user
from app.database.database import get_db
from app.database.models import User
from app.database.schemas import DietGenerateRequest, DietPlanOut
from app.repositories.nutrition_repository import NutritionRepository
from app.services.diet_service import DietService
from app.services.groq_service import GroqService, get_groq_service
from app.utils.responses import AppError, success_response

router = APIRouter(prefix="/diet-plans", tags=["Diet Plans"])


class DietSaveRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=200)
    budget: float = Field(..., ge=20, le=50000)
    plan_json: Dict[str, Any] = Field(...)


@router.post("/save", status_code=status.HTTP_201_CREATED)
def save_previewed_diet_plan(
    payload: DietSaveRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plan = NutritionRepository.create_diet_plan(
        db=db,
        user_id=current_user.id,
        title=payload.title.strip(),
        budget=payload.budget,
        plan_json=payload.plan_json,
    )
    return success_response(
        message="Diet plan saved successfully",
        data=DietPlanOut.model_validate(plan).model_dump(mode="json"),
        status_code=status.HTTP_201_CREATED,
    )


@router.post("/generate", status_code=status.HTTP_201_CREATED)
def generate_diet_plan(
    payload: DietGenerateRequest,
    current_user: User = Depends(enforce_ai_rate_limit),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    service = DietService(groq_service)
    plan = service.generate_diet_plan(db=db, user=current_user, req=payload)
    return success_response(
        message="Diet plan generated successfully",
        data=DietPlanOut.model_validate(plan).model_dump(mode="json"),
        status_code=status.HTTP_201_CREATED,
    )


@router.get("")
def list_diet_plans(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plans = NutritionRepository.list_diet_plans(db, current_user.id)
    return success_response(
        message="Diet plans retrieved successfully",
        data=[DietPlanOut.model_validate(p).model_dump(mode="json") for p in plans],
    )


@router.get("/{plan_id}")
def get_diet_plan(
    plan_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plan = NutritionRepository.get_diet_plan(db, current_user.id, plan_id)
    if plan is None:
        raise AppError(
            message="Diet plan not found.",
            status_code=status.HTTP_404_NOT_FOUND,
            errors={"diet_plan_id": "Not found"},
        )
    return success_response(
        message="Diet plan retrieved successfully",
        data=DietPlanOut.model_validate(plan).model_dump(mode="json"),
    )


@router.delete("/{plan_id}")
def delete_diet_plan(
    plan_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plan = NutritionRepository.get_diet_plan(db, current_user.id, plan_id)
    if plan is None:
        raise AppError(
            message="Diet plan not found.",
            status_code=status.HTTP_404_NOT_FOUND,
            errors={"diet_plan_id": "Not found"},
        )
    NutritionRepository.delete_diet_plan(db, plan)
    return success_response(message="Diet plan deleted successfully", data={"id": plan_id})
