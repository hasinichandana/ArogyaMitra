"""AI Fitness Mentor conversational routes with RAG."""

from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, File, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.dependencies import enforce_ai_rate_limit, get_current_user
from app.database.database import get_db
from app.database.models import User
from app.database.schemas import ChatConversationOut, ChatNewRequest, ChatRequest
from app.repositories.nutrition_repository import ProgressAndChatRepository
from app.services.chat_service import ChatService
from app.services.food_intelligence_service import FoodIntelligenceService
from app.services.groq_service import GroqService, get_groq_service
from app.services.rag_service import RAGService, get_rag_service
from app.services.voice_assistant_service import VoiceAssistantService
from app.utils.responses import AppError, success_response

router = APIRouter(prefix="/ai", tags=["AI Fitness Mentor"])


@router.post("/chat")
def chat_with_mentor(
    payload: ChatRequest,
    current_user: User = Depends(enforce_ai_rate_limit),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
    rag_service: RAGService = Depends(get_rag_service),
):
    service = ChatService(groq_service=groq_service, rag_service=rag_service)
    result = service.send_message(
        db=db,
        user=current_user,
        message_text=payload.message,
        conversation_id=payload.conversation_id,
        include_rag=payload.include_rag,
    )
    return success_response(
        message="AI mentor response generated successfully",
        data=result,
    )


class VoiceCommandRequest(BaseModel):
    transcript: str = Field(..., min_length=1, max_length=2000)
    conversation_context: Optional[Dict[str, Any]] = None


@router.post("/voice-command")
def execute_natural_voice_command(
    payload: VoiceCommandRequest,
    current_user: User = Depends(enforce_ai_rate_limit),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
    rag_service: RAGService = Depends(get_rag_service),
):
    """Extract natural-language intent & parameters from transcript and execute the matching feature."""
    service = VoiceAssistantService(groq_service=groq_service, rag_service=rag_service)
    result = service.handle_command(
        db=db,
        user=current_user,
        transcript=payload.transcript,
        conversation_context=payload.conversation_context,
    )
    return success_response(
        message="Voice command processed successfully",
        data=result,
    )


@router.post("/chat/transcribe")
async def transcribe_chat_audio(
    audio: UploadFile = File(...),
    _current_user: User = Depends(enforce_ai_rate_limit),
    groq_service: GroqService = Depends(get_groq_service),
):
    """Convert recorded user speech to editable text via Groq Whisper without auto-sending."""
    audio_bytes = await audio.read()
    if not audio_bytes or len(audio_bytes) > 10 * 1024 * 1024:
        raise AppError(
            message="Invalid audio recording. Please record between 1 byte and 10 MB.",
            status_code=status.HTTP_400_BAD_REQUEST,
            errors={"audio": "Empty or >10MB audio file"},
        )
    content_type = (audio.content_type or "audio/webm").lower()
    if not (
        content_type.startswith("audio/")
        or content_type == "video/webm"
        or content_type == "application/octet-stream"
    ):
        raise AppError(
            message="Unsupported audio format for transcription.",
            status_code=status.HTTP_400_BAD_REQUEST,
            errors={"audio": "Unsupported audio format"},
        )

    service = FoodIntelligenceService(groq_service)
    transcript = await run_in_threadpool(
        service.transcribe_audio_with_groq,
        audio_bytes=audio_bytes,
        filename=audio.filename or "chat_voice.webm",
    )
    return success_response(
        message="Audio transcribed successfully",
        data={"transcript": transcript},
    )


@router.get("/chat/history")
def get_chat_history(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    groq_service: GroqService = Depends(get_groq_service),
    rag_service: RAGService = Depends(get_rag_service),
):
    service = ChatService(groq_service=groq_service, rag_service=rag_service)
    history = service.list_history(db=db, user=current_user)
    return success_response(
        message="Chat history retrieved successfully",
        data=history,
    )


@router.post("/chat/new", status_code=status.HTTP_201_CREATED)
def create_new_conversation(
    payload: ChatNewRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conv = ProgressAndChatRepository.create_conversation(
        db=db,
        user_id=current_user.id,
        title=(payload.title or "Fitness Coaching Chat").strip(),
    )
    return success_response(
        message="New conversation created successfully",
        data=ChatConversationOut.model_validate(conv).model_dump(mode="json"),
        status_code=status.HTTP_201_CREATED,
    )
