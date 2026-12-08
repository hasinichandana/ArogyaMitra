"""Validated BMR, TDEE, BMI, and safe calorie/macro calculation utilities."""

from typing import Any, Dict, Optional

from app.database.models import UserProfile

ACTIVITY_MULTIPLIERS = {
    "sedentary": 1.2,
    "light": 1.375,
    "lightly_active": 1.375,
    "moderate": 1.55,
    "moderately_active": 1.55,
    "active": 1.725,
    "very_active": 1.725,
}


def compute_profile_nutrition_metrics(
    profile: UserProfile,
    fitness_goal: Optional[str] = None,
    activity_level: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Compute Mifflin-St Jeor BMR, TDEE, BMI, and safe calorie/macro targets ONLY from
    present profile measurements. Never invents missing biometrics.
    """
    weight = profile.weight_kg
    height = profile.height_cm
    age = profile.age
    gender = (profile.gender or "").strip().lower()
    goal = (fitness_goal or profile.fitness_goal or "").strip().lower()
    activity = (activity_level or profile.activity_level or "").strip().lower()

    missing_fields = []
    if weight is None:
        missing_fields.append("weight_kg")
    if height is None:
        missing_fields.append("height_cm")
    if age is None:
        missing_fields.append("age")
    if not gender or gender not in {"male", "m", "man", "female", "f", "woman"}:
        missing_fields.append("gender")

    bmi: Optional[float] = None
    target_bmi: Optional[float] = None
    target_weight_warning: Optional[str] = None

    if weight is not None and height is not None and height > 0:
        height_m = height / 100.0
        bmi = round(weight / (height_m * height_m), 1)
        if profile.target_weight_kg is not None:
            target_bmi = round(profile.target_weight_kg / (height_m * height_m), 1)
            if target_bmi < 18.5:
                target_weight_warning = (
                    f"Target weight {profile.target_weight_kg} kg corresponds to BMI {target_bmi} "
                    "(underweight range < 18.5). Recommend focusing on healthy body composition and "
                    "sustainable habits rather than dropping below a healthy weight."
                )

    if missing_fields:
        return {
            "has_complete_biometrics": False,
            "missing_fields": missing_fields,
            "bmi": bmi,
            "target_bmi": target_bmi,
            "target_weight_warning": target_weight_warning,
            "bmr_kcal": None,
            "tdee_kcal": None,
            "recommended_calories": None,
            "protein_target_g": round(weight * 1.6) if weight is not None else None,
        }

    if gender in {"female", "f", "woman"}:
        bmr = 10.0 * weight + 6.25 * height - 5.0 * age - 161.0
        min_safe_calories = 1200
    else:
        bmr = 10.0 * weight + 6.25 * height - 5.0 * age + 5.0
        min_safe_calories = 1500

    mult = ACTIVITY_MULTIPLIERS.get(activity, 1.45)
    tdee = bmr * mult

    if any(k in goal for k in ["loss", "cut", "lean", "fat"]):
        # Moderate deficit (350-450 kcal), never extreme crash dieting
        recommended = max(min_safe_calories, int(round(tdee - 400)))
    elif any(k in goal for k in ["gain", "bulk", "muscle", "mass"]):
        recommended = int(round(tdee + 280))
    else:
        recommended = max(min_safe_calories, int(round(tdee)))

    protein_g = int(round(weight * 1.6))
    fat_g = int(round((recommended * 0.25) / 9.0))
    carbs_g = max(80, int(round((recommended - protein_g * 4 - fat_g * 9) / 4.0)))

    return {
        "has_complete_biometrics": True,
        "missing_fields": [],
        "bmi": bmi,
        "target_bmi": target_bmi,
        "target_weight_warning": target_weight_warning,
        "bmr_kcal": int(round(bmr)),
        "tdee_kcal": int(round(tdee)),
        "recommended_calories": recommended,
        "protein_target_g": protein_g,
        "carbs_target_g": carbs_g,
        "fat_target_g": fat_g,
        "min_safe_calories": min_safe_calories,
    }
