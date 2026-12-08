"""SQLAlchemy ORM models for ArogyaMitra."""

from datetime import date, datetime, timezone
from typing import List, Optional

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.database import Base


def utcnow() -> datetime:
    """Return current UTC datetime."""
    return datetime.now(timezone.utc)


class User(Base):
    """Registered platform user."""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False, unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    auth_provider: Mapped[str] = mapped_column(String(40), nullable=False, default="local")
    role: Mapped[str] = mapped_column(String(30), nullable=False, default="user")
    email_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    avatar_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    password_reset_tokens: Mapped[List["PasswordResetToken"]] = relationship(
        "PasswordResetToken", back_populates="user", cascade="all, delete-orphan"
    )

    profile: Mapped[Optional["UserProfile"]] = relationship(
        "UserProfile", back_populates="user", uselist=False, cascade="all, delete-orphan"
    )
    workout_plans: Mapped[List["WorkoutPlan"]] = relationship(
        "WorkoutPlan", back_populates="user", cascade="all, delete-orphan"
    )
    workout_logs: Mapped[List["WorkoutLog"]] = relationship(
        "WorkoutLog", back_populates="user", cascade="all, delete-orphan"
    )
    scheduled_workouts: Mapped[List["ScheduledWorkout"]] = relationship(
        "ScheduledWorkout", back_populates="user", cascade="all, delete-orphan"
    )
    diet_plans: Mapped[List["DietPlan"]] = relationship(
        "DietPlan", back_populates="user", cascade="all, delete-orphan"
    )
    weight_logs: Mapped[List["WeightLog"]] = relationship(
        "WeightLog", back_populates="user", cascade="all, delete-orphan"
    )
    chat_conversations: Mapped[List["ChatConversation"]] = relationship(
        "ChatConversation", back_populates="user", cascade="all, delete-orphan"
    )
    exercise_sessions: Mapped[List["ExerciseSession"]] = relationship(
        "ExerciseSession", back_populates="user", cascade="all, delete-orphan"
    )


class UserProfile(Base):
    """User fitness, dietary, and preference profile."""

    __tablename__ = "user_profiles"
    __table_args__ = (
        CheckConstraint("age IS NULL OR (age >= 13 AND age <= 120)", name="ck_profile_age"),
        CheckConstraint("height_cm IS NULL OR (height_cm >= 80 AND height_cm <= 260)", name="ck_profile_height"),
        CheckConstraint("weight_kg IS NULL OR (weight_kg >= 25 AND weight_kg <= 400)", name="ck_profile_weight"),
        CheckConstraint(
            "target_weight_kg IS NULL OR (target_weight_kg >= 25 AND target_weight_kg <= 400)",
            name="ck_profile_target_weight",
        ),
        CheckConstraint("daily_food_budget IS NULL OR daily_food_budget >= 0", name="ck_profile_budget"),
        CheckConstraint(
            "workout_days_per_week IS NULL OR (workout_days_per_week >= 1 AND workout_days_per_week <= 7)",
            name="ck_profile_days",
        ),
        CheckConstraint(
            "workout_duration_minutes IS NULL OR (workout_duration_minutes >= 10 AND workout_duration_minutes <= 240)",
            name="ck_profile_duration",
        ),
    )

    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    age: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    gender: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    height_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    weight_kg: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    target_weight_kg: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    fitness_goal: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    activity_level: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    workout_experience: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    dietary_preference: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    daily_food_budget: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    available_equipment: Mapped[Optional[list]] = mapped_column(JSON, nullable=True, default=list)
    workout_days_per_week: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, default=4)
    workout_duration_minutes: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, default=45)
    daily_calorie_goal: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    daily_protein_goal: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    daily_water_goal_ml: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    daily_step_goal: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, default=8000)
    sleep_goal_hours: Mapped[Optional[float]] = mapped_column(Float, nullable=True, default=7.5)
    preferences: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True, default=dict)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    user: Mapped["User"] = relationship("User", back_populates="profile")


class WorkoutPlan(Base):
    """Generated or customized workout plan."""

    __tablename__ = "workout_plans"
    __table_args__ = (Index("ix_workout_plans_user_created", "user_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    goal: Mapped[str] = mapped_column(String(100), nullable=False)
    experience_level: Mapped[str] = mapped_column(String(50), nullable=False)
    plan_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    user: Mapped["User"] = relationship("User", back_populates="workout_plans")
    workout_logs: Mapped[List["WorkoutLog"]] = relationship(
        "WorkoutLog", back_populates="workout_plan", cascade="all, delete-orphan"
    )
    scheduled_workouts: Mapped[List["ScheduledWorkout"]] = relationship(
        "ScheduledWorkout", back_populates="workout_plan", cascade="all, delete-orphan"
    )


class WorkoutLog(Base):
    """Completed or logged workout entry."""

    __tablename__ = "workout_logs"
    __table_args__ = (Index("ix_workout_logs_user_date", "user_id", "scheduled_date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    workout_plan_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("workout_plans.id", ondelete="CASCADE"), nullable=False, index=True
    )
    scheduled_date: Mapped[date] = mapped_column(Date, nullable=False)
    completed: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    duration_minutes: Mapped[int] = mapped_column(Integer, default=45, nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    user: Mapped["User"] = relationship("User", back_populates="workout_logs")
    workout_plan: Mapped["WorkoutPlan"] = relationship("WorkoutPlan", back_populates="workout_logs")


class ScheduledWorkout(Base):
    """Scheduled future or recurring workout item."""

    __tablename__ = "scheduled_workouts"
    __table_args__ = (Index("ix_scheduled_workouts_user_date", "user_id", "workout_date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    workout_plan_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("workout_plans.id", ondelete="CASCADE"), nullable=False, index=True
    )
    workout_date: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(40), default="scheduled", nullable=False)
    reminder_time: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    user: Mapped["User"] = relationship("User", back_populates="scheduled_workouts")
    workout_plan: Mapped["WorkoutPlan"] = relationship("WorkoutPlan", back_populates="scheduled_workouts")


class FoodItem(Base):
    """Nutritional database food item (shared across Nutrition Analyzer & Budget Diet)."""

    __tablename__ = "food_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(80), nullable=False, default="General", index=True)
    serving_size: Mapped[str] = mapped_column(String(80), nullable=False)
    calories: Mapped[float] = mapped_column(Float, nullable=False)
    protein: Mapped[float] = mapped_column(Float, nullable=False)
    carbohydrates: Mapped[float] = mapped_column(Float, nullable=False)
    fats: Mapped[float] = mapped_column(Float, nullable=False)
    fiber: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    sugar: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    sodium_mg: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    approximate_cost: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    aliases: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    base_unit: Mapped[str] = mapped_column(String(20), nullable=False, default="serving")
    base_serving_amount: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)
    base_serving_unit: Mapped[str] = mapped_column(String(40), nullable=False, default="serving")
    serving_grams: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    serving_options_json: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)
    image_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    data_source: Mapped[str] = mapped_column(
        String(120), nullable=False, default="ICMR-NIN / USDA FoodData Central"
    )
    data_confidence: Mapped[str] = mapped_column(String(30), nullable=False, default="verified")
    is_custom: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )


class FoodLog(Base):
    """User logged daily food consumption entry."""

    __tablename__ = "food_logs"
    __table_args__ = (Index("ix_food_logs_user_logged", "user_id", "logged_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    food_item_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("food_items.id", ondelete="SET NULL"), nullable=True
    )
    food_name: Mapped[str] = mapped_column(String(160), nullable=False)
    meal_type: Mapped[str] = mapped_column(String(40), nullable=False, default="snack")
    serving_size: Mapped[str] = mapped_column(String(80), nullable=False)
    servings_count: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)
    unit_label: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    estimated_grams: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    calories: Mapped[float] = mapped_column(Float, nullable=False)
    protein: Mapped[float] = mapped_column(Float, nullable=False)
    carbohydrates: Mapped[float] = mapped_column(Float, nullable=False)
    fats: Mapped[float] = mapped_column(Float, nullable=False)
    fiber: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    sugar: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    sodium_mg: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    image_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    logged_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class DietPlan(Base):
    """Generated budget-aware personalized diet plan."""

    __tablename__ = "diet_plans"
    __table_args__ = (Index("ix_diet_plans_user_created", "user_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    budget: Mapped[float] = mapped_column(Float, nullable=False)
    plan_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    user: Mapped["User"] = relationship("User", back_populates="diet_plans")


class MessMenuItem(Base):
    """Available hostel/canteen mess menu item."""

    __tablename__ = "mess_menu"
    __table_args__ = (Index("ix_mess_menu_day_meal", "available_day", "meal_type"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    food_name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    meal_type: Mapped[str] = mapped_column(String(40), nullable=False)
    serving_size: Mapped[str] = mapped_column(String(80), nullable=False)
    calories: Mapped[float] = mapped_column(Float, nullable=False)
    protein: Mapped[float] = mapped_column(Float, nullable=False)
    carbohydrates: Mapped[float] = mapped_column(Float, nullable=False)
    fats: Mapped[float] = mapped_column(Float, nullable=False)
    approximate_cost: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    available_day: Mapped[str] = mapped_column(String(30), nullable=False)


class WeightLog(Base):
    """User body weight tracking entry."""

    __tablename__ = "weight_logs"
    __table_args__ = (
        CheckConstraint("weight_kg >= 25 AND weight_kg <= 400", name="ck_weight_log_kg"),
        Index("ix_weight_logs_user_logged", "user_id", "logged_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    weight_kg: Mapped[float] = mapped_column(Float, nullable=False)
    logged_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    user: Mapped["User"] = relationship("User", back_populates="weight_logs")


class ChatConversation(Base):
    """AI Fitness Mentor conversation thread."""

    __tablename__ = "chat_conversations"
    __table_args__ = (Index("ix_chat_conversations_user_created", "user_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False, default="Fitness Coaching Chat")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    user: Mapped["User"] = relationship("User", back_populates="chat_conversations")
    messages: Mapped[List["ChatMessage"]] = relationship(
        "ChatMessage",
        back_populates="conversation",
        cascade="all, delete-orphan",
        order_by="ChatMessage.created_at, ChatMessage.id",
    )


class ChatMessage(Base):
    """Individual message within a ChatConversation."""

    __tablename__ = "chat_messages"
    __table_args__ = (Index("ix_chat_messages_conv_created", "conversation_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    conversation_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("chat_conversations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    role: Mapped[str] = mapped_column(String(20), nullable=False)  # user | assistant
    message: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    conversation: Mapped["ChatConversation"] = relationship("ChatConversation", back_populates="messages")


class ExerciseSession(Base):
    """Logged real-time or manual exercise form tracking session."""

    __tablename__ = "exercise_sessions"
    __table_args__ = (
        CheckConstraint("reps >= 0", name="ck_exercise_reps"),
        CheckConstraint("duration_seconds >= 0", name="ck_exercise_duration"),
        Index("ix_exercise_sessions_user_created", "user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    exercise_type: Mapped[str] = mapped_column(String(80), nullable=False)
    reps: Mapped[int] = mapped_column(Integer, nullable=False)
    duration_seconds: Mapped[int] = mapped_column(Integer, nullable=False)
    average_knee_angle: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    user: Mapped["User"] = relationship("User", back_populates="exercise_sessions")


class RevokedToken(Base):
    """Revoked JWT token JTIs for server-side logout support."""

    __tablename__ = "revoked_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    jti: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class PasswordResetToken(Base):
    """Single-use expiring password reset token (stored as SHA-256 hash only)."""

    __tablename__ = "password_reset_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    user: Mapped["User"] = relationship("User", back_populates="password_reset_tokens")


class FoodImageAnalysis(Base):
    """Saved AI food image scan results and user-adjusted meal nutrition."""

    __tablename__ = "food_image_analyses"
    __table_args__ = (Index("ix_food_img_user_created", "user_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    image_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    meal_type: Mapped[str] = mapped_column(String(60), nullable=False, default="lunch")
    vision_provider: Mapped[str] = mapped_column(String(60), nullable=False, default="gemini")
    detected_items_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    total_calories: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_protein: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_carbs: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_fats: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_fiber: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    nutrition_score: Mapped[int] = mapped_column(Integer, nullable=False, default=50)
    score_explanation: Mapped[str] = mapped_column(Text, nullable=False, default="")
    suggestions_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    saved_to_logs: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class VoiceFoodLog(Base):
    """Voice-parsed food log transcript and structured confirmation record."""

    __tablename__ = "voice_food_logs"
    __table_args__ = (Index("ix_voice_food_user_created", "user_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    raw_transcript: Mapped[str] = mapped_column(Text, nullable=False)
    parsed_items_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    meal_type: Mapped[str] = mapped_column(String(60), nullable=False, default="snack")
    confirmed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class PackagedProduct(Base):
    """Packaged food product record from Open Food Facts or user manual entry."""

    __tablename__ = "packaged_products"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    barcode: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    product_name: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    brand: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    serving_size: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    ingredients_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    allergens_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    calories_per_serving: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    protein_per_serving: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    carbs_per_serving: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    fat_per_serving: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    saturated_fat_per_serving: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    sugar_per_serving: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    fiber_per_serving: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    sodium_mg_per_serving: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    calories_100g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    protein_100g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    carbs_100g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    fat_100g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    saturated_fat_100g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    sugar_100g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    fiber_100g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    sodium_mg_100g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    nutrition_score: Mapped[int] = mapped_column(Integer, nullable=False, default=50)
    health_highlights_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    price_inr: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    image_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    source: Mapped[str] = mapped_column(String(40), nullable=False, default="openfoodfacts")
    created_by_user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ProductComparison(Base):
    """Saved side-by-side comparison of packaged food products."""

    __tablename__ = "product_comparisons"
    __table_args__ = (Index("ix_prod_comp_user_created", "user_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    product_ids_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    comparison_summary_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class WaterLog(Base):
    """Daily water intake entry (ml)."""

    __tablename__ = "water_logs"
    __table_args__ = (
        CheckConstraint("amount_ml > 0 AND amount_ml <= 5000", name="ck_water_amount_ml"),
        Index("ix_water_logs_user_logged", "user_id", "logged_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    amount_ml: Mapped[int] = mapped_column(Integer, nullable=False)
    logged_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class StepLog(Base):
    """Daily step count entry distinguishing manual vs device-synced records."""

    __tablename__ = "step_logs"
    __table_args__ = (
        CheckConstraint("steps >= 0 AND steps <= 200000", name="ck_step_count"),
        Index("ix_step_logs_user_date", "user_id", "step_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    steps: Mapped[int] = mapped_column(Integer, nullable=False)
    step_date: Mapped[date] = mapped_column(Date, nullable=False)
    source: Mapped[str] = mapped_column(String(30), nullable=False, default="manual")
    device_name: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class SleepLog(Base):
    """Daily sleep duration entry distinguishing manual vs device-synced records."""

    __tablename__ = "sleep_logs"
    __table_args__ = (
        CheckConstraint("duration_hours > 0 AND duration_hours <= 24", name="ck_sleep_hours"),
        Index("ix_sleep_logs_user_date", "user_id", "sleep_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    duration_hours: Mapped[float] = mapped_column(Float, nullable=False)
    sleep_date: Mapped[date] = mapped_column(Date, nullable=False)
    quality_rating: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    source: Mapped[str] = mapped_column(String(30), nullable=False, default="manual")
    notes: Mapped[Optional[str]] = mapped_column(String(300), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class BodyMeasurement(Base):
    """Optional body circumference tracking record."""

    __tablename__ = "body_measurements"
    __table_args__ = (Index("ix_body_measurements_user_date", "user_id", "measured_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    waist_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    chest_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    hip_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    arm_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    thigh_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    measured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class CoachingRecommendation(Base):
    """AI Motivational Coach daily recommendation and action plan history."""

    __tablename__ = "coaching_recommendations"
    __table_args__ = (Index("ix_coach_recs_user_created", "user_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    recommendation_type: Mapped[str] = mapped_column(String(50), nullable=False, default="daily")
    energy_mode: Mapped[str] = mapped_column(String(30), nullable=False, default="normal")
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    action_plan_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class UserStreak(Base):
    """User workout and logging streak counters."""

    __tablename__ = "user_streaks"

    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    current_workout_streak: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    longest_workout_streak: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    current_logging_streak: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    longest_logging_streak: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_workout_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    last_log_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class UserAchievement(Base):
    """Verified milestone achievement badges earned by a user."""

    __tablename__ = "user_achievements"
    __table_args__ = (Index("ix_user_achievements_user_code", "user_id", "badge_code", unique=True),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    badge_code: Mapped[str] = mapped_column(String(60), nullable=False)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str] = mapped_column(String(255), nullable=False)
    earned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ReminderPreference(Base):
    """User-configurable reminder schedule across workout, meal, water, sleep, activity, coach."""

    __tablename__ = "reminder_preferences"
    __table_args__ = (Index("ix_reminder_user_type", "user_id", "reminder_type", unique=True),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    reminder_type: Mapped[str] = mapped_column(String(40), nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    reminder_time: Mapped[str] = mapped_column(String(20), nullable=False, default="08:00")
    timezone: Mapped[str] = mapped_column(String(64), nullable=False, default="Asia/Kolkata")
    label: Mapped[str] = mapped_column(String(160), nullable=False, default="")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class NotificationLog(Base):
    """Dispatched or dismissed reminder notification history."""

    __tablename__ = "notification_logs"
    __table_args__ = (Index("ix_notif_user_created", "user_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    reminder_type: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    body: Mapped[str] = mapped_column(String(300), nullable=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="sent")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class WeeklyProgressSummary(Base):
    """Stored weekly snapshot of user fitness, nutrition, hydration, steps, and sleep."""

    __tablename__ = "weekly_progress_summaries"
    __table_args__ = (Index("ix_weekly_summary_user_week", "user_id", "week_start"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    week_start: Mapped[date] = mapped_column(Date, nullable=False)
    week_end: Mapped[date] = mapped_column(Date, nullable=False)
    summary_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ExerciseItem(Base):
    """Structured exercise catalog with target muscles, equipment, difficulty, and visuals."""

    __tablename__ = "exercise_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    slug: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    target_muscle: Mapped[str] = mapped_column(String(80), nullable=False)
    secondary_muscles_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    equipment: Mapped[str] = mapped_column(String(60), nullable=False, default="Bodyweight", index=True)
    difficulty: Mapped[str] = mapped_column(String(30), nullable=False, default="beginner")
    instructions: Mapped[str] = mapped_column(Text, nullable=False)
    aliases: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    image_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True, default=None)
    animation_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
