"""Routes for Smart Calorie Summary, AI Food Image Scanner, and Voice Food Logging."""

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.dependencies import enforce_ai_rate_limit, get_current_user
from app.database.database import get_db
from app.database.models import FoodImageAnalysis, User, VoiceFoodLog
from app.services.food_intelligence_service import FoodIntelligenceService
from app.services.groq_service import GroqService, get_groq_service
from app.utils.responses import AppError, success_response

router = APIRouter(prefix="/nutrition", tags=["Food Intelligence"])

ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/jpg", "image/png", "image/webp"}


class SaveImageScanRequest(BaseModel):
    meal_type: str = Field(default="lunch", min_length=2, max_length=60)
    items: List[Dict[str, Any]] = Field(..., min_length=1)


class ConfirmImageScanRequest(BaseModel):
    meal_type: str = Field(default="lunch", min_length=2, max_length=60)
    image_filename: str = Field(default="meal.jpg", max_length=255)
    vision_provider: str = Field(default="gemini", max_length=60)
    analysis_id: Optional[int] = Field(default=None, ge=1)
    items: List[Dict[str, Any]] = Field(..., min_length=1)


class VoiceParseRequest(BaseModel):
    transcript: str = Field(..., min_length=2, max_length=1000)
    meal_type: str = Field(default="snack", min_length=2, max_length=60)


class VoiceConfirmRequest(BaseModel):
    voice_log_id: int = Field(..., ge=1)
    meal_type: str = Field(default="snack", min_length=2, max_length=60)
    items: List[Dict[str, Any]] = Field(..., min_length=1)


def _serialize_image_analysis(rec: FoodImageAnalysis) -> Dict[str, Any]:
    return {
        "id": rec.id,
        "image_filename": rec.image_filename,
        "meal_type": rec.meal_type,
        "vision_provider": rec.vision_provider,
        "detected_items": rec.detected_items_json,
        "total_calories": rec.total_calories,
        "total_protein": rec.total_protein,
        "total_carbohydrates": rec.total_carbs,
        "total_fats": rec.total_fats,
        "total_fiber": rec.total_fiber,
        "nutrition_score": rec.nutrition_score,
        "score_explanation": rec.score_explanation,
        "suggestions": rec.suggestions_json,
        "saved_to_logs": rec.saved_to_logs,
        "is_estimate": True,
        "created_at": rec.created_at.isoformat(),
    }


@router.get("/summary")
def get_nutrition_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    service = FoodIntelligenceService(groq_service)
    summary = service.get_nutrition_summary(db, current_user)
    return success_response(
        message="Nutrition summary retrieved successfully",
        data=summary,
    )


@router.post("/scan-image", status_code=status.HTTP_201_CREATED)
async def scan_food_image(
    image: UploadFile = File(...),
    meal_type: str = Form(default="lunch"),
    meal_hint: str = Form(default=""),
    current_user: User = Depends(enforce_ai_rate_limit),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    settings = get_settings()
    content_type = (image.content_type or "image/jpeg").lower()
    if content_type not in ALLOWED_IMAGE_TYPES:
        raise AppError(
            message="Unsupported image type. Please upload JPEG, PNG, or WebP.",
            status_code=status.HTTP_400_BAD_REQUEST,
            errors={"image": "Unsupported file format"},
        )

    image_bytes = await image.read()
    if not image_bytes:
        raise AppError(
            message="Uploaded image file is empty.",
            status_code=status.HTTP_400_BAD_REQUEST,
            errors={"image": "Empty file"},
        )
    if len(image_bytes) > settings.MAX_UPLOAD_IMAGE_BYTES:
        raise AppError(
            message="Image exceeds maximum allowed size (5 MB).",
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            errors={"image": "File too large"},
        )

    service = FoodIntelligenceService(groq_service)
    preview = await run_in_threadpool(
        service.analyze_food_image,
        db=db,
        user=current_user,
        image_bytes=image_bytes,
        filename=image.filename or "meal.jpg",
        mime_type=content_type,
        meal_type=meal_type.strip() or "lunch",
        meal_hint=meal_hint.strip(),
    )
    return success_response(
        message="Food image analyzed successfully. Review items and confirm to save.",
        data=preview,
        status_code=status.HTTP_200_OK,
    )


@router.post("/scan-confirm", status_code=status.HTTP_201_CREATED)
def confirm_and_save_food_scan(
    payload: ConfirmImageScanRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    service = FoodIntelligenceService(groq_service)
    result = service.confirm_image_scan_to_logs(
        db=db,
        user=current_user,
        meal_type=payload.meal_type,
        items=payload.items,
        image_filename=payload.image_filename,
        vision_provider=payload.vision_provider,
        analysis_id=payload.analysis_id,
    )
    return success_response(
        message="Confirmed meal nutrition saved to scan history and food logs",
        data={
            "analysis": _serialize_image_analysis(result["analysis"]),
            "saved_food_log_ids": result["saved_food_log_ids"],
        },
        status_code=status.HTTP_201_CREATED,
    )


@router.get("/scan-history")
def list_scan_history(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(FoodImageAnalysis)
        .filter(FoodImageAnalysis.user_id == current_user.id)
        .order_by(FoodImageAnalysis.created_at.desc(), FoodImageAnalysis.id.desc())
        .limit(30)
        .all()
    )
    return success_response(
        message="Food image scan history retrieved successfully",
        data=[_serialize_image_analysis(r) for r in rows],
    )


@router.post("/scan-history/{analysis_id}/save", status_code=status.HTTP_201_CREATED)
def save_scanned_meal_to_logs(
    analysis_id: int,
    payload: SaveImageScanRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    service = FoodIntelligenceService(groq_service)
    result = service.save_image_analysis_to_logs(
        db=db,
        user=current_user,
        analysis_id=analysis_id,
        meal_type=payload.meal_type,
        items=payload.items,
    )
    return success_response(
        message="Scanned meal saved to food logs",
        data={
            "analysis": _serialize_image_analysis(result["analysis"]),
            "saved_food_log_ids": result["saved_food_log_ids"],
        },
        status_code=status.HTTP_201_CREATED,
    )


@router.post("/voice-transcribe")
async def transcribe_voice_food(
    audio: UploadFile = File(...),
    meal_type: str = Form(default="snack"),
    current_user: User = Depends(enforce_ai_rate_limit),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    audio_bytes = await audio.read()
    if not audio_bytes or len(audio_bytes) > 10 * 1024 * 1024:
        raise AppError(
            message="Invalid audio recording size.",
            status_code=status.HTTP_400_BAD_REQUEST,
            errors={"audio": "Empty or >10MB audio file"},
        )
    service = FoodIntelligenceService(groq_service)
    transcript = await run_in_threadpool(
        service.transcribe_audio_with_groq, audio_bytes, audio.filename or "voice.webm"
    )
    record = await run_in_threadpool(
        service.parse_voice_food,
        db=db,
        user=current_user,
        transcript=transcript,
        meal_type=meal_type.strip() or "snack",
    )
    return success_response(
        message="Voice food recording transcribed and parsed",
        data={
            "id": record.id,
            "raw_transcript": record.raw_transcript,
            "meal_type": record.meal_type,
            "detected_meal_type": record.meal_type,
            "parsed_items": record.parsed_items_json,
            "confirmed": record.confirmed,
        },
    )


@router.post("/voice-parse")
def parse_voice_transcript(
    payload: VoiceParseRequest,
    current_user: User = Depends(enforce_ai_rate_limit),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    service = FoodIntelligenceService(groq_service)
    record = service.parse_voice_food(
        db=db,
        user=current_user,
        transcript=payload.transcript,
        meal_type=payload.meal_type,
    )
    return success_response(
        message="Voice description parsed for confirmation",
        data={
            "id": record.id,
            "raw_transcript": record.raw_transcript,
            "meal_type": record.meal_type,
            "detected_meal_type": record.meal_type,
            "parsed_items": record.parsed_items_json,
            "confirmed": record.confirmed,
        },
    )


@router.post("/voice-confirm", status_code=status.HTTP_201_CREATED)
def confirm_voice_food_log(
    payload: VoiceConfirmRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
):
    service = FoodIntelligenceService(groq_service)
    result = service.confirm_voice_log(
        db=db,
        user=current_user,
        voice_log_id=payload.voice_log_id,
        meal_type=payload.meal_type,
        items=payload.items,
    )
    return success_response(
        message="Confirmed voice food entries saved to food logs",
        data={
            "voice_log_id": result["voice_log"].id,
            "saved_food_log_ids": result["saved_food_log_ids"],
        },
        status_code=status.HTTP_201_CREATED,
    )
