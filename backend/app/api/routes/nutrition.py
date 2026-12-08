"""Nutrition food search, custom foods, and persistent food log routes."""

from typing import Optional

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.database.database import get_db
from app.database.models import User
from app.database.schemas import (
    CustomFoodCreateRequest,
    FoodItemOut,
    FoodLogCreateRequest,
    FoodLogOut,
)
from app.repositories.nutrition_repository import NutritionRepository
from app.services.groq_service import GroqService, get_groq_service
from app.services.nutrition_service import NutritionService
from app.utils.portion_math import compute_portion_nutrition
from app.utils.responses import AppError, success_response

router = APIRouter(prefix="/nutrition", tags=["Nutrition"])


@router.get("/search")
def search_nutrition(
    q: str = Query(default="", max_length=120, description="Search query for food name, alias, or category"),
    category: Optional[str] = Query(default=None, max_length=80, description="Filter by food category"),
    limit: int = Query(default=120, ge=1, le=300),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    service = NutritionService(groq_service)
    results = service.search_foods(
        db=db, query=q, category=category, user_id=current_user.id, limit=limit, offset=offset
    )
    total = NutritionRepository.count_foods(db=db, query=q, category=category, user_id=current_user.id)
    return {
        "success": True,
        "message": "Food items retrieved successfully",
        "data": results,
        "meta": {"total": total, "limit": limit, "offset": offset},
    }


@router.get("/categories")
def list_food_categories(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    categories = NutritionRepository.list_food_categories(db, user_id=current_user.id)
    return success_response(
        message="Food categories retrieved successfully",
        data=categories,
    )


@router.post("/foods", status_code=status.HTTP_201_CREATED)
def create_custom_food(
    payload: CustomFoodCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    food = NutritionRepository.create_custom_food(
        db=db,
        user_id=current_user.id,
        data=payload.model_dump(),
    )
    return success_response(
        message="Custom food item added successfully",
        data=FoodItemOut.model_validate(food).model_dump(mode="json"),
        status_code=status.HTTP_201_CREATED,
    )


@router.get("/logs")
def list_food_logs(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    logs = NutritionRepository.list_food_logs(db, current_user.id)
    return success_response(
        message="Food logs retrieved successfully",
        data=[FoodLogOut.model_validate(entry).model_dump(mode="json") for entry in logs],
    )


@router.post("/logs", status_code=status.HTTP_201_CREATED)
def create_food_log(
    payload: FoodLogCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    qty = payload.quantity if payload.quantity is not None else payload.servings_count
    if payload.food_item_id is not None:
        food = NutritionRepository.get_food_by_id(
            db, payload.food_item_id, user_id=current_user.id
        )
        if food is None:
            raise AppError(
                message="Food item not found.",
                status_code=status.HTTP_404_NOT_FOUND,
                errors={"food_item_id": "Not found"},
            )
        calc = compute_portion_nutrition(food, quantity=qty, unit=payload.unit)
        log_data = {
            "food_item_id": food.id,
            "food_name": food.name,
            "meal_type": payload.meal_type,
            "serving_size": calc["formatted_serving"],
            "servings_count": calc["quantity"],
            "unit_label": calc["unit"],
            "estimated_grams": calc["estimated_grams"],
            "calories": calc["calories"],
            "protein": calc["protein"],
            "carbohydrates": calc["carbohydrates"],
            "fats": calc["fats"],
            "fiber": calc["fiber"],
            "sugar": calc["sugar"],
            "sodium_mg": calc["sodium_mg"],
            "image_url": food.image_url,
        }
    else:
        if not payload.food_name or payload.calories is None:
            raise AppError(
                message="Provide food_item_id or custom food_name and calories.",
                status_code=status.HTTP_400_BAD_REQUEST,
                errors={"food_log": "Missing food_item_id or food details"},
            )
        manual_mult = payload.servings_count if "servings_count" in payload.model_fields_set else 1.0
        log_data = {
            "food_item_id": None,
            "food_name": payload.food_name.strip(),
            "meal_type": payload.meal_type,
            "serving_size": payload.serving_size or (f"{qty:g} {payload.unit or 'serving'}" if payload.quantity is not None else "1 serving"),
            "servings_count": manual_mult,
            "unit_label": payload.unit or "serving",
            "estimated_grams": None,
            "calories": round(payload.calories * manual_mult, 1),
            "protein": round((payload.protein or 0.0) * manual_mult, 1),
            "carbohydrates": round((payload.carbohydrates or 0.0) * manual_mult, 1),
            "fats": round((payload.fats or 0.0) * manual_mult, 1),
            "fiber": round((payload.fiber or 0.0) * manual_mult, 1),
            "sugar": round((payload.sugar or 0.0) * manual_mult, 1),
            "sodium_mg": round((payload.sodium_mg or 0.0) * manual_mult, 1),
            "image_url": payload.image_url,
        }

    entry = NutritionRepository.create_food_log(db, current_user.id, log_data)
    return success_response(
        message="Food logged successfully",
        data=FoodLogOut.model_validate(entry).model_dump(mode="json"),
        status_code=status.HTTP_201_CREATED,
    )


@router.delete("/logs/{log_id}")
def delete_food_log(
    log_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    entry = NutritionRepository.get_food_log(db, current_user.id, log_id)
    if entry is None:
        raise AppError(
            message="Food log entry not found.",
            status_code=status.HTTP_404_NOT_FOUND,
            errors={"log_id": "Not found"},
        )
    NutritionRepository.delete_food_log(db, entry)
    return success_response(message="Food log entry deleted", data={"id": log_id})
