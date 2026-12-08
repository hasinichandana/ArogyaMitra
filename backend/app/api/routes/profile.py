"""User fitness & dietary profile routes."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.database.database import get_db
from app.database.models import User
from app.database.schemas import ProfileOut, ProfileUpdateRequest
from app.repositories.user_repository import UserRepository
from app.utils.responses import success_response

router = APIRouter(prefix="/profile", tags=["Profile"])


def _serialize_profile(user: User, profile) -> dict:
    out = ProfileOut(
        user_id=user.id,
        full_name=user.full_name,
        email=user.email,
        age=profile.age,
        gender=profile.gender,
        height_cm=profile.height_cm,
        weight_kg=profile.weight_kg,
        target_weight_kg=profile.target_weight_kg,
        fitness_goal=profile.fitness_goal,
        activity_level=profile.activity_level,
        workout_experience=profile.workout_experience,
        dietary_preference=profile.dietary_preference,
        daily_food_budget=profile.daily_food_budget,
        available_equipment=profile.available_equipment or [],
        workout_days_per_week=profile.workout_days_per_week,
        workout_duration_minutes=profile.workout_duration_minutes,
        daily_calorie_goal=profile.daily_calorie_goal,
        daily_protein_goal=profile.daily_protein_goal,
        daily_water_goal_ml=profile.daily_water_goal_ml,
        daily_step_goal=profile.daily_step_goal,
        sleep_goal_hours=profile.sleep_goal_hours,
        preferences=profile.preferences or {},
        updated_at=profile.updated_at,
    )
    return out.model_dump(mode="json")


@router.get("")
def get_profile(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = UserRepository.get_or_create_profile(db, current_user.id)
    return success_response(
        message="Profile retrieved successfully",
        data=_serialize_profile(current_user, profile),
    )


@router.put("")
def update_profile(
    payload: ProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = UserRepository.get_or_create_profile(db, current_user.id)
    updates = payload.model_dump(exclude_unset=True)

    full_name = updates.pop("full_name", None)
    if full_name is not None:
        current_user.full_name = full_name.strip()

    for field, value in updates.items():
        setattr(profile, field, value)

    db.commit()
    db.refresh(current_user)
    db.refresh(profile)

    return success_response(
        message="Profile updated successfully",
        data=_serialize_profile(current_user, profile),
    )
