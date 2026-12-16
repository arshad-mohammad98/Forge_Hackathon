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

router = APIRouter(tags=["health"])


class HealthResponse(BaseModel):
    """Response payload for the service liveness endpoint."""

    status: str
    service: str


class ReadinessResponse(BaseModel):
    """Response payload summarizing DB, schema, and ML model readiness."""

    status: str
    service: str
    database: str
    active_institutions: int
    ml_models: str
    email_backend: str
    gemini_configured: bool


@router.get("/health", response_model=HealthResponse)
def get_health() -> HealthResponse:
    """Return service liveness status."""
    return HealthResponse(status="ok", service="cyber-platform-api")


@router.get("/ready", response_model=ReadinessResponse)
def get_readiness(
    response: Response,
    db: Session = Depends(get_db),
) -> ReadinessResponse:
    """Verify database connectivity, migrated schema, active institutions, and ML assets."""
    models_dir = get_models_dir()
    has_models = (models_dir / "url_model.joblib").is_file() and (
        models_dir / "message_model.joblib"
    ).is_file()
    ml_status = "loaded" if has_models else "rules_fallback"

    email_backend = settings.EMAIL_BACKEND.strip().lower()
    if settings.ENV.strip().lower() == "production" and email_backend == "console":
        email_backend = "disabled"

    gemini_key = settings.GEMINI_API_KEY.strip()
    gemini_configured = bool(gemini_key and gemini_key != "your-gemini-api-key")

    try:
        db.execute(text("SELECT 1"))
        active_institutions = int(
            db.scalar(
                select(func.count(Institution.id)).where(Institution.is_active.is_(True))
            )
            or 0
        )
    except SQLAlchemyError:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return ReadinessResponse(
            status="not_ready",
            service="cyber-platform-api",
            database="unavailable",
            active_institutions=0,
            ml_models=ml_status,
            email_backend=email_backend,
            gemini_configured=gemini_configured,
        )

    return ReadinessResponse(
        status="ready",
        service="cyber-platform-api",
        database="ok",
        active_institutions=active_institutions,
        ml_models=ml_status,
        email_backend=email_backend,
        gemini_configured=gemini_configured,
    )
