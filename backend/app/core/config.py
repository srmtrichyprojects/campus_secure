import os
import secrets
from typing import List, Optional
from pydantic_settings import BaseSettings, SettingsConfigDict


def _is_hosted_production() -> bool:
    return bool(
        os.getenv("VERCEL")
        or os.getenv("RAILWAY_ENVIRONMENT")
        or os.getenv("RAILWAY_SERVICE_ID")
        or os.getenv("RENDER")
        or os.getenv("ENVIRONMENT", "").lower() == "production"
    )


def _resolve_secret_key() -> str:
    env_key = (os.getenv("CAMPUS_SECRET_KEY") or os.getenv("SECRET_KEY") or "").strip()
    if env_key:
        return env_key
    # Ephemeral cryptographically random key when no env secret is configured.
    # Avoids shipping any hardcoded static signing key in source control.
    if _is_hosted_production():
        print(
            "[Security Warning] SECRET_KEY / CAMPUS_SECRET_KEY is not set in environment; "
            "using an ephemeral runtime signing key. Configure SECRET_KEY for persistent sessions."
        )
    return secrets.token_urlsafe(48)


class Settings(BaseSettings):
    PROJECT_NAME: str = "Campus Secure API"
    API_V1_STR: str = "/api/v1"
    DEBUG: bool = False
    ENVIRONMENT: str = os.getenv("ENVIRONMENT", "development")

    # Security
    SECRET_KEY: str = _resolve_secret_key()
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720  # 12 hours
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # Database
    DATABASE_URL: str = os.getenv(
        "DATABASE_URL",
        "postgresql+psycopg2://postgres:postgres@localhost:5432/campus_secure",
    )

    # Storage
    STORAGE_BACKEND: str = "local"  # "local" or "minio"
    LOCAL_STORAGE_DIR: str = (
        "/tmp/campus_secure_uploads"
        if os.environ.get("VERCEL")
        else os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../uploads"))
    )
    MINIO_ENDPOINT: str = "http://localhost:9000"
    MINIO_ACCESS_KEY: str = os.getenv("MINIO_ACCESS_KEY", "")
    MINIO_SECRET_KEY: str = os.getenv("MINIO_SECRET_KEY", "")
    MINIO_BUCKET_NAME: str = "campus-secure"

    # Firebase
    FIREBASE_CREDENTIALS_PATH: Optional[str] = None

    # AI Models
    FACE_DETECTION_MODEL_PATH: str = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "../../../ai/models/face_detection_yunet_2023mar.onnx")
    )
    FACE_RECOGNITION_MODEL_PATH: str = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "../../../ai/models/face_recognition_sface_2021dec.onnx")
    )
    FACE_MATCH_THRESHOLD: float = 0.85
    LIVENESS_THRESHOLD: float = 0.75

    # CORS — explicit trusted origins only (no wildcard '*' with credentials)
    BACKEND_CORS_ORIGINS: List[str] = [
        origin
        for origin in [
            "http://localhost",
            "https://localhost",
            "capacitor://localhost",
            "ionic://localhost",
            "http://localhost:8443",
            "http://127.0.0.1:8443",
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "https://campus-secure.vercel.app",
            os.getenv("FRONTEND_URL", "").strip(),
        ]
        if origin
    ]
    BACKEND_CORS_ORIGIN_REGEX: str = (
        r"^https://([a-zA-Z0-9-]+\.)?vercel\.app$|^https?://(localhost|127\.0\.0\.1)(:\d+)?$"
    )

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
