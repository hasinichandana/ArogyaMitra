"""FastAPI application entry point for ArogyaMitra backend."""

from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import (
    ai_chat,
    auth,
    coach,
    diet_plans,
    dining,
    exercise,
    food_scanner,
    mess,
    nutrition,
    products,
    profile,
    progress,
    reminders,
    schedule,
    wellness,
    workouts,
)
from app.core.config import get_settings
from app.core.metrics import metrics_router, prometheus_metrics_middleware
from app.database.database import SessionLocal, init_db, startup_lock
from app.database.seed import seed_reference_data
from app.services.rag_service import get_rag_service
from app.utils.responses import AppError, error_response, success_response

logger = logging.getLogger(__name__)
settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize SQLite tables, seed datasets, and ensure RAG vector store safely across workers."""
    with startup_lock("arogyamitra_lifespan.lock"):
        init_db()
        db = SessionLocal()
        try:
            seeded = seed_reference_data(db)
            if seeded["food_items_added"] or seeded["mess_menu_added"]:
                logger.info("Seeded reference data: %s", seeded)
        finally:
            db.close()

        try:
            rag = get_rag_service()
            if not rag.vector_store.is_initialized():
                indexed = rag.index_knowledge_base(force_rebuild=False)
                logger.info("Initialized %s RAG collection with %d chunks", settings.VECTOR_STORE, indexed)
        except Exception as exc:
            logger.warning("Deferred RAG initialization during startup: %s", exc)
    yield


app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description="AI-Powered Fitness, Nutrition, RAG Coaching, and Progress Tracking Backend",
    docs_url="/docs",
    redoc_url="/redoc",
    openapi_url="/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.get_cors_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept"],
)


@app.middleware("http")
async def record_prometheus_metrics(request: Request, call_next):
    return await prometheus_metrics_middleware(request, call_next)


@app.middleware("http")
async def limit_request_body_size(request: Request, call_next):
    """Reject excessively large request payloads before route processing."""
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            max_bytes = (
                settings.MAX_UPLOAD_IMAGE_BYTES * 2
                if request.url.path.endswith(("scan-image", "voice-transcribe", "chat/transcribe"))
                else settings.MAX_REQUEST_BODY_BYTES
            )
            if int(content_length) > max_bytes:
                return error_response(
                    message="Request payload too large.",
                    errors={"body": f"Maximum allowed size is {max_bytes} bytes"},
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                )
        except ValueError:
            pass
    return await call_next(request)


# ---------------------------------------------------------------------------
# Global Exception Handlers (Consistent Error Contract)
# ---------------------------------------------------------------------------
@app.exception_handler(AppError)
async def handle_app_error(_request: Request, exc: AppError):
    return error_response(message=exc.message, errors=exc.errors, status_code=exc.status_code)


@app.exception_handler(HTTPException)
async def handle_http_exception(_request: Request, exc: HTTPException):
    detail = exc.detail if isinstance(exc.detail, str) else "Request error"
    errors = exc.detail if isinstance(exc.detail, dict) else {"detail": exc.detail}
    return error_response(message=detail, errors=errors, status_code=exc.status_code)


@app.exception_handler(RequestValidationError)
async def handle_validation_error(_request: Request, exc: RequestValidationError):
    field_errors = {}
    for err in exc.errors():
        loc = ".".join(str(part) for part in err.get("loc", []) if part != "body")
        field_errors[loc or "request"] = err.get("msg", "Invalid value")
    return error_response(
        message="Invalid request data",
        errors=field_errors,
        status_code=getattr(status, "HTTP_422_UNPROCESSABLE_CONTENT", 422),
    )


@app.exception_handler(Exception)
async def handle_unexpected_error(_request: Request, exc: Exception):
    logger.exception("Unhandled application error: %s", exc)
    return error_response(
        message="An unexpected internal error occurred. Please try again later.",
        errors={},
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )


# ---------------------------------------------------------------------------
# Health Check & API v1 Routers
# ---------------------------------------------------------------------------
@app.get("/health", tags=["Health"])
@app.get(f"{settings.API_V1_PREFIX}/health", tags=["Health"])
def health_check():
    return success_response(
        message="ArogyaMitra backend is healthy",
        data={
            "status": "ok",
            "version": settings.VERSION,
            "vector_store": settings.VECTOR_STORE,
        },
    )


api_prefix = settings.API_V1_PREFIX
app.include_router(auth.router, prefix=api_prefix)
app.include_router(profile.router, prefix=api_prefix)
app.include_router(workouts.router, prefix=api_prefix)
app.include_router(schedule.router, prefix=api_prefix)
app.include_router(nutrition.router, prefix=api_prefix)
app.include_router(food_scanner.router, prefix=api_prefix)
app.include_router(products.router, prefix=api_prefix)
app.include_router(dining.router, prefix=api_prefix)
app.include_router(diet_plans.router, prefix=api_prefix)
app.include_router(mess.router, prefix=api_prefix)
app.include_router(progress.router, prefix=api_prefix)
app.include_router(wellness.router, prefix=api_prefix)
app.include_router(coach.router, prefix=api_prefix)
app.include_router(reminders.router, prefix=api_prefix)
app.include_router(ai_chat.router, prefix=api_prefix)
app.include_router(exercise.router, prefix=api_prefix)
app.include_router(metrics_router)
