"""Pydantic schemas for request validation and response serialization."""

from datetime import date, datetime
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


from app.core.security import validate_password_strength


# ---------------------------------------------------------------------------
# Auth Schemas
# ---------------------------------------------------------------------------
class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=72)

    @field_validator("full_name")
    @classmethod
    def strip_full_name(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 2:
            raise ValueError("Full name must be at least 2 characters.")
        return cleaned

    @field_validator("password")
    @classmethod
    def check_password_strength(cls, v: str) -> str:
        validate_password_strength(v)
        return v


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=72)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=72)
    new_password: str = Field(..., min_length=8, max_length=72)

    @field_validator("new_password")
    @classmethod
    def check_new_password(cls, v: str) -> str:
        validate_password_strength(v)
        return v


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=16, max_length=256)
    new_password: str = Field(..., min_length=8, max_length=72)

    @field_validator("new_password")
    @classmethod
    def check_reset_password(cls, v: str) -> str:
        validate_password_strength(v)
        return v


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    email: EmailStr
    role: str = "user"
    auth_provider: str = "local"
    email_verified: bool = False
    avatar_url: Optional[str] = None
    created_at: datetime


class AuthResponseData(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in_minutes: int
    user: UserOut


# ---------------------------------------------------------------------------
# Profile Schemas
# ---------------------------------------------------------------------------
class ProfileUpdateRequest(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    age: Optional[int] = Field(default=None, ge=13, le=120)
    gender: Optional[str] = Field(default=None, max_length=32)
    height_cm: Optional[float] = Field(default=None, ge=80, le=260)
    weight_kg: Optional[float] = Field(default=None, ge=25, le=400)
    target_weight_kg: Optional[float] = Field(default=None, ge=25, le=400)
    fitness_goal: Optional[str] = Field(default=None, max_length=80)
    activity_level: Optional[str] = Field(default=None, max_length=50)
    workout_experience: Optional[str] = Field(default=None, max_length=50)
    dietary_preference: Optional[str] = Field(default=None, max_length=60)
    daily_food_budget: Optional[float] = Field(default=None, ge=0, le=50000)
    available_equipment: Optional[List[str]] = Field(default=None, max_length=30)
    workout_days_per_week: Optional[int] = Field(default=None, ge=1, le=7)
    workout_duration_minutes: Optional[int] = Field(default=None, ge=10, le=240)
    daily_calorie_goal: Optional[int] = Field(default=None, ge=1000, le=6000)
    daily_protein_goal: Optional[int] = Field(default=None, ge=20, le=400)
    daily_water_goal_ml: Optional[int] = Field(default=None, ge=500, le=10000)
    daily_step_goal: Optional[int] = Field(default=None, ge=1000, le=50000)
    sleep_goal_hours: Optional[float] = Field(default=None, ge=4.0, le=14.0)
    preferences: Optional[Dict[str, Any]] = None


class ProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    user_id: int
    full_name: Optional[str] = None
    email: Optional[EmailStr] = None
    age: Optional[int] = None
    gender: Optional[str] = None
    height_cm: Optional[float] = None
    weight_kg: Optional[float] = None
    target_weight_kg: Optional[float] = None
    fitness_goal: Optional[str] = None
    activity_level: Optional[str] = None
    workout_experience: Optional[str] = None
    dietary_preference: Optional[str] = None
    daily_food_budget: Optional[float] = None
    available_equipment: List[str] = Field(default_factory=list)
    workout_days_per_week: Optional[int] = 4
    workout_duration_minutes: Optional[int] = 45
    daily_calorie_goal: Optional[int] = None
    daily_protein_goal: Optional[int] = None
    daily_water_goal_ml: Optional[int] = None
    daily_step_goal: Optional[int] = 8000
    sleep_goal_hours: Optional[float] = 7.5
    preferences: Dict[str, Any] = Field(default_factory=dict)
    updated_at: Optional[datetime] = None


# ---------------------------------------------------------------------------
# Workout Schemas
# ---------------------------------------------------------------------------
class WorkoutGenerateRequest(BaseModel):
    title: Optional[str] = Field(default=None, max_length=200)
    fitness_goal: Optional[str] = Field(default=None, max_length=80)
    experience_level: Optional[str] = Field(default=None, max_length=50)
    available_equipment: Optional[List[str]] = Field(default=None, max_length=30)
    workout_days_per_week: Optional[int] = Field(default=None, ge=1, le=7)
    workout_duration_minutes: Optional[int] = Field(default=None, ge=10, le=240)
    activity_level: Optional[str] = Field(default=None, max_length=50)
    focus_areas: Optional[List[str]] = Field(default=None, max_length=15)


class WorkoutUpdateRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=2, max_length=200)
    goal: Optional[str] = Field(default=None, max_length=100)
    experience_level: Optional[str] = Field(default=None, max_length=50)
    plan_json: Optional[Dict[str, Any]] = None


class WorkoutCompleteRequest(BaseModel):
    scheduled_date: Optional[date] = None
    duration_minutes: Optional[int] = Field(default=45, ge=1, le=360)
    completed: bool = True
    notes: Optional[str] = Field(default=None, max_length=1000)


class WorkoutPlanOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    title: str
    goal: str
    experience_level: str
    plan_json: Dict[str, Any]
    created_at: datetime


class WorkoutLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    workout_plan_id: int
    scheduled_date: date
    completed: bool
    duration_minutes: int
    notes: Optional[str] = None
    created_at: datetime


# ---------------------------------------------------------------------------
# Schedule Schemas
# ---------------------------------------------------------------------------
class ScheduleCreateRequest(BaseModel):
    workout_plan_id: int = Field(..., ge=1)
    workout_date: date
    status: Literal["scheduled", "completed", "skipped", "missed"] = "scheduled"
    reminder_time: Optional[str] = Field(default=None, max_length=20)


class ScheduleUpdateRequest(BaseModel):
    workout_plan_id: Optional[int] = Field(default=None, ge=1)
    workout_date: Optional[date] = None
    status: Optional[Literal["scheduled", "completed", "skipped", "missed"]] = None
    reminder_time: Optional[str] = Field(default=None, max_length=20)


class ScheduledWorkoutOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    workout_plan_id: int
    workout_date: date
    status: str
    reminder_time: Optional[str] = None
    created_at: datetime


# ---------------------------------------------------------------------------
# Nutrition, Diet Plan & Mess Schemas
# ---------------------------------------------------------------------------
class FoodItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    category: str = "General"
    serving_size: str
    calories: float
    protein: float
    carbohydrates: float
    fats: float
    fiber: float = 0.0
    sugar: float = 0.0
    sodium_mg: float = 0.0
    approximate_cost: float
    aliases: Optional[str] = None
    base_unit: str = "serving"
    base_serving_amount: float = 1.0
    base_serving_unit: str = "serving"
    serving_grams: Optional[float] = None
    serving_options: Optional[List[Dict[str, Any]]] = None
    image_url: Optional[str] = None
    data_source: str = "ICMR-NIN / USDA FoodData Central"
    data_confidence: str = "verified"
    is_custom: bool = False


class CustomFoodCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    category: str = Field(default="Custom", min_length=2, max_length=80)
    serving_size: str = Field(..., min_length=1, max_length=80)
    calories: float = Field(..., ge=0, le=5000)
    protein: float = Field(..., ge=0, le=500)
    carbohydrates: float = Field(..., ge=0, le=500)
    fats: float = Field(..., ge=0, le=500)
    fiber: float = Field(default=0.0, ge=0, le=200)
    sugar: float = Field(default=0.0, ge=0, le=500)
    sodium_mg: float = Field(default=0.0, ge=0, le=50000)
    approximate_cost: float = Field(default=0.0, ge=0, le=10000)
    aliases: Optional[str] = Field(default=None, max_length=300)
    serving_grams: Optional[float] = Field(default=None, gt=0, le=5000)
    image_url: Optional[str] = Field(default=None, max_length=255)


class FoodLogCreateRequest(BaseModel):
    food_item_id: Optional[int] = Field(default=None, ge=1)
    food_name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    meal_type: str = Field(default="snack", min_length=2, max_length=60)
    serving_size: Optional[str] = Field(default=None, max_length=80)
    servings_count: float = Field(default=1.0, gt=0, le=2000)
    quantity: Optional[float] = Field(default=None, gt=0, le=2000)
    unit: Optional[str] = Field(default=None, max_length=40)
    calories: Optional[float] = Field(default=None, ge=0, le=5000)
    protein: Optional[float] = Field(default=None, ge=0, le=500)
    carbohydrates: Optional[float] = Field(default=None, ge=0, le=500)
    fats: Optional[float] = Field(default=None, ge=0, le=500)
    fiber: Optional[float] = Field(default=0.0, ge=0, le=200)
    sugar: Optional[float] = Field(default=0.0, ge=0, le=500)
    sodium_mg: Optional[float] = Field(default=0.0, ge=0, le=50000)
    image_url: Optional[str] = Field(default=None, max_length=255)


class FoodLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    food_item_id: Optional[int] = None
    food_name: str
    meal_type: str
    serving_size: str
    servings_count: float
    unit_label: Optional[str] = None
    estimated_grams: Optional[float] = None
    calories: float
    protein: float
    carbohydrates: float
    fats: float
    fiber: float
    sugar: float = 0.0
    sodium_mg: float = 0.0
    image_url: Optional[str] = None
    logged_at: datetime


class DietGenerateRequest(BaseModel):
    title: Optional[str] = Field(default=None, max_length=200)
    plan_period: Literal["daily", "weekly"] = "daily"
    fitness_goal: Optional[str] = Field(default=None, max_length=80)
    daily_budget: Optional[float] = Field(default=None, ge=20, le=50000)
    dietary_preference: Optional[str] = Field(default=None, max_length=60)
    food_restrictions: Optional[List[str]] = Field(default=None, max_length=25)
    number_of_meals: int = Field(default=4, ge=2, le=7)
    activity_level: Optional[str] = Field(default=None, max_length=50)
    target_calories: Optional[int] = Field(default=None, ge=1000, le=6000)
    hostel_friendly: bool = False
    portion_scale: float = Field(default=1.0, ge=0.5, le=2.5)


class DietPlanOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    title: str
    budget: float
    plan_json: Dict[str, Any]
    created_at: datetime


class MessMenuItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    food_name: str
    meal_type: str
    serving_size: str
    calories: float
    protein: float
    carbohydrates: float
    fats: float
    approximate_cost: float
    available_day: str


class MessRecommendRequest(BaseModel):
    available_day: Optional[str] = Field(default=None, max_length=30)
    meal_type: Optional[str] = Field(default=None, max_length=40)
    dietary_preference: Optional[str] = Field(default=None, max_length=60)
    max_budget: Optional[float] = Field(default=None, ge=10, le=10000)
    fitness_goal: Optional[str] = Field(default=None, max_length=80)


# ---------------------------------------------------------------------------
# Progress Schemas
# ---------------------------------------------------------------------------
class WeightLogCreateRequest(BaseModel):
    weight_kg: float = Field(..., ge=25, le=400)
    logged_at: Optional[datetime] = None


class WeightLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    weight_kg: float
    logged_at: datetime


# ---------------------------------------------------------------------------
# AI Chat Schemas
# ---------------------------------------------------------------------------
class ChatNewRequest(BaseModel):
    title: Optional[str] = Field(default="Fitness Coaching Chat", max_length=200)


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=3000)
    conversation_id: Optional[int] = Field(default=None, ge=1)
    include_rag: bool = True

    @field_validator("message")
    @classmethod
    def strip_message(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Message cannot be blank.")
        return cleaned


class ChatMessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    conversation_id: int
    role: str
    message: str
    created_at: datetime


class ChatConversationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    title: str
    created_at: datetime


# ---------------------------------------------------------------------------
# Exercise Session Schemas
# ---------------------------------------------------------------------------
class ExerciseSessionCreateRequest(BaseModel):
    exercise_type: str = Field(..., min_length=2, max_length=80)
    reps: int = Field(..., ge=0, le=5000)
    duration_seconds: int = Field(..., ge=1, le=28800)
    average_knee_angle: Optional[float] = Field(default=None, ge=0, le=180)


class ExerciseSessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    exercise_type: str
    reps: int
    duration_seconds: int
    average_knee_angle: Optional[float] = None
    created_at: datetime


class ExerciseItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    slug: str
    name: str
    category: str
    target_muscle: str
    secondary_muscles_json: List[str] = Field(default_factory=list)
    equipment: str
    difficulty: str
    instructions: str
    aliases: Optional[str] = None
    image_url: Optional[str] = None
    animation_url: Optional[str] = None
