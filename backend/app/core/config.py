"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict

APP_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = APP_DIR.parent
DATA_DIR = APP_DIR / "data"


class Settings(BaseSettings):
    """Centralized settings for ArogyaMitra backend."""

    model_config = SettingsConfigDict(
        env_file=(str(BACKEND_DIR.parent / ".env"), str(BACKEND_DIR / ".env")),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    PROJECT_NAME: str = "ArogyaMitra API"
    VERSION: str = "1.0.0"
    API_V1_PREFIX: str = "/api/v1"
    ENVIRONMENT: str = "development"

    # Groq Cloud AI configuration
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "openai/gpt-oss-120b"
    GROQ_WHISPER_MODEL: str = "whisper-large-v3-turbo"
    GROQ_VISION_MODEL: str = ""
    GROQ_BASE_URL: str = "https://api.groq.com/openai/v1"
    GROQ_TIMEOUT_SECONDS: float = 45.0
    GROQ_MAX_RETRIES: int = 2
    GROQ_CHAT_MAX_TOKENS: int = 4096
    GROQ_JSON_MAX_TOKENS: int = 4096
    AI_RATE_LIMIT_PER_MINUTE: int = 20

    # Vision AI & External Food Databases
    GEMINI_API_KEY: str = ""
    GEMINI_VISION_MODEL: str = "gemini-2.5-flash"
    OPEN_FOOD_FACTS_BASE_URL: str = "https://world.openfoodfacts.org/api/v2"
    MAX_UPLOAD_IMAGE_BYTES: int = 5242880  # 5 MB

    # Database
    DATABASE_URL: str = f"sqlite:///{(BACKEND_DIR / 'arogyamitra.db').as_posix()}"

    # Security / JWT
    JWT_SECRET_KEY: str = "change-this-to-a-secure-random-secret-key"
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    PASSWORD_RESET_TOKEN_EXPIRE_MINUTES: int = 30
    MAX_REQUEST_BODY_BYTES: int = 1048576  # 1 MB

    # SMTP Email Delivery for Password Reset
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = ""
    SMTP_USE_TLS: bool = True

    # CORS
    FRONTEND_URL: str = "http://localhost:5173"
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    # RAG / Embeddings / Vector Store / MLflow
    EMBEDDING_MODEL: str = "sentence-transformers/all-MiniLM-L6-v2"
    VECTOR_STORE: str = "chromadb"
    VECTOR_STORE_DIR: str = str(BACKEND_DIR / "vector_store_data")
    RAG_CHUNK_SIZE: int = 500
    RAG_CHUNK_OVERLAP: int = 80
    RAG_TOP_K: int = 4
    MLFLOW_TRACKING_URI: str = f"sqlite:///{(BACKEND_DIR / 'mlflow.db').as_posix()}"
    MLFLOW_EXPERIMENT_NAME: str = "arogyamitra-domain-embeddings"

    def get_cors_origins(self) -> List[str]:
        """Return deduplicated allowed CORS origins, avoiding wildcard in production."""
        raw_items = [origin.strip().rstrip("/") for origin in self.CORS_ORIGINS.split(",") if origin.strip()]
        if self.FRONTEND_URL:
            frontend = self.FRONTEND_URL.strip().rstrip("/")
            if frontend and frontend not in raw_items:
                raw_items.append(frontend)
        if self.ENVIRONMENT.lower() == "production":
            raw_items = [o for o in raw_items if o != "*"]
        return list(dict.fromkeys(raw_items))


@lru_cache()
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()
