import logging
import os
import sys

# Ensure repository root is on sys.path for ai and database imports
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from app.core.config import settings
from app.core.database import Base, engine
from app.core.bootstrap import ensure_accommodation_columns, seed_default_users_if_empty
import app.models.user_device  # noqa: F401
import app.models.admin_setting  # noqa: F401
import app.models.location  # noqa: F401
from app.api.v1.api import api_router

logger = logging.getLogger(__name__)

# Ensure local storage directory exists
os.makedirs(settings.LOCAL_STORAGE_DIR, exist_ok=True)

# Create database tables if not existing and run startup bootstrap
Base.metadata.create_all(bind=engine)
ensure_accommodation_columns()
seed_default_users_if_empty()

app = FastAPI(
    title=settings.PROJECT_NAME,
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
    docs_url=f"{settings.API_V1_STR}/docs" if settings.DEBUG else None,
    redoc_url=f"{settings.API_V1_STR}/redoc" if settings.DEBUG else None,
    description="Campus Security Mobile Application Backend API - SRM Group of Institutions Trichy",
    version="1.0.0",
)

# Strict CORS configuration (explicit origins + verified Vercel/local regex; never wildcard '*' with credentials)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.BACKEND_CORS_ORIGINS,
    allow_origin_regex=settings.BACKEND_CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "X-Requested-With"],
)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("X-Permitted-Cross-Domain-Policies", "none")
    response.headers.setdefault(
        "Permissions-Policy",
        "camera=(self), microphone=(self), geolocation=()",
    )
    if request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https":
        response.headers.setdefault(
            "Strict-Transport-Security",
            "max-age=63072000; includeSubDomains; preload",
        )
    return response


# Mount local media storage
app.mount("/media", StaticFiles(directory=settings.LOCAL_STORAGE_DIR), name="media")

try:
    from app.services.media_utils import sync_student_photos_to_public
    sync_student_photos_to_public()
except Exception as sync_photo_err:
    print(f"[Media] Student photos sync check: {sync_photo_err}")

# Include API v1 router
app.include_router(api_router, prefix=settings.API_V1_STR)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled exception on %s %s", request.method, request.url.path)
    detail = f"{type(exc).__name__}: {exc}" if settings.DEBUG else "Internal server error."
    return JSONResponse(status_code=500, content={"detail": detail})


@app.get("/health", tags=["Health"])
def health_check():
    return {
        "status": "healthy",
        "service": settings.PROJECT_NAME,
        "database": "connected",
        "storage": settings.STORAGE_BACKEND,
        "yunet_exists": os.path.exists(settings.FACE_DETECTION_MODEL_PATH),
        "sface_exists": os.path.exists(settings.FACE_RECOGNITION_MODEL_PATH),
    }


@app.get("/", tags=["Root"])
def root_endpoint():
    return {
        "message": "Welcome to Campus Secure API",
        "institution": "Faculty of Engineering and Technology",
    }
