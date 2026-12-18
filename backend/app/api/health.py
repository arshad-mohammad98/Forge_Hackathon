"""Health and deployment readiness check endpoints."""

from fastapi import APIRouter, Depends, Response, status
from pydantic import BaseModel
from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.models import Institution
from app.services.analysis_service import get_models_dir
from app.services.email_service import PLACEHOLDER_BREVO_API_KEY
from app.services.storage_service import (
    PLACEHOLDER_SUPABASE_SECRET_KEYS,
    PLACEHOLDER_SUPABASE_URL,
)

router = APIRouter(tags=["health"])


class HealthResponse(BaseModel):
    """Response payload for the service liveness endpoint."""

    status: str
    service: str


class ReadinessResponse(BaseModel):
    """Response payload summarizing DB, schema, ML model, email, and storage readiness."""

    status: str
    service: str
    database: str
    database_backend: str = "unknown"
    active_institutions: int
    ml_models: str
    email_backend: str
    storage_backend: str
    gemini_configured: bool


def _resolved_email_status() -> str:
    email_backend = settings.EMAIL_BACKEND.strip().lower()
    if settings.ENV.strip().lower() == "production" and email_backend == "console":
        return "disabled"
    if email_backend == "brevo":
        key = settings.BREVO_API_KEY.strip()
        sender = settings.BREVO_SENDER_EMAIL.strip()
        if not key or key == PLACEHOLDER_BREVO_API_KEY or not sender:
            return "brevo_unconfigured"
    return email_backend


def _resolved_storage_status() -> str:
    storage_backend = settings.STORAGE_BACKEND.strip().lower()
    if storage_backend == "supabase":
        url = settings.SUPABASE_URL.strip()
        key = settings.SUPABASE_SERVICE_ROLE_KEY.strip()
        if (
            not url
            or url == PLACEHOLDER_SUPABASE_URL
            or not key
            or key in PLACEHOLDER_SUPABASE_SECRET_KEYS
        ):
            return "supabase_unconfigured"
    return storage_backend


@router.get("/health", response_model=HealthResponse)
def get_health() -> HealthResponse:
    """Return service liveness status without initializing ML models."""
    return HealthResponse(status="ok", service="cyber-platform-api")


@router.get("/ready", response_model=ReadinessResponse)
def get_readiness(
    response: Response,
    db: Session = Depends(get_db),
) -> ReadinessResponse:
    """Verify database connectivity, migrated schema, active institutions, and service readiness."""
    models_dir = get_models_dir()
    has_models = (models_dir / "url_model.joblib").is_file() and (
        models_dir / "message_model.joblib"
    ).is_file()
    ml_status = "loaded" if has_models else "rules_fallback"

    email_backend = _resolved_email_status()
    storage_backend = _resolved_storage_status()

    gemini_key = settings.GEMINI_API_KEY.strip()
    gemini_configured = bool(gemini_key and gemini_key != "your-gemini-api-key")

    db_dialect = "unknown"
    try:
        db_dialect = db.get_bind().dialect.name
        db.execute(text("SELECT 1"))
        active_institutions = int(
            db.scalar(
                select(func.count(Institution.id)).where(
                    Institution.is_active.is_(True),
                    Institution.is_demo.is_(False),
                    Institution.is_evaluation.is_(False),
                )
            )
            or 0
        )
    except SQLAlchemyError:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return ReadinessResponse(
            status="not_ready",
            service="cyber-platform-api",
            database="unavailable",
            database_backend=db_dialect,
            active_institutions=0,
            ml_models=ml_status,
            email_backend=email_backend,
            storage_backend=storage_backend,
            gemini_configured=gemini_configured,
        )

    return ReadinessResponse(
        status="ready",
        service="cyber-platform-api",
        database="ok",
        database_backend=db_dialect,
        active_institutions=active_institutions,
        ml_models=ml_status,
        email_backend=email_backend,
        storage_backend=storage_backend,
        gemini_configured=gemini_configured,
    )
