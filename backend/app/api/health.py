"""Health and deployment readiness check endpoints."""

from pathlib import Path

from fastapi import APIRouter, Depends, Request, Response, status
from pydantic import BaseModel
from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import Settings, settings
from app.core.database import get_db
from app.ml.features import FEATURE_NAMES
from app.models import Institution
from app.services.analysis_service import (
    _load_joblib_bundle,
    get_cached_readiness_status,
    get_model_cache_epoch,
    get_models_dir,
    set_cached_readiness_status,
    sha256_local_file,
)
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
    """Response payload summarizing DB, schema, and ML model readiness.

    Detailed backend topology fields are omitted when `ENV=production` or `SHARE_MODE=true`.
    """

    status: str
    service: str
    database: str
    ml_models: str
    database_backend: str | None = None
    active_institutions: int | None = None
    email_backend: str | None = None
    storage_backend: str | None = None
    gemini_configured: bool | None = None


def _active_settings(request: Request) -> Settings:
    return getattr(request.app.state, "settings", None) or settings


def _resolved_email_status(cfg: Settings) -> str:
    email_backend = cfg.EMAIL_BACKEND.strip().lower()
    if cfg.ENV.strip().lower() == "production" and email_backend == "console":
        return "disabled"
    if email_backend == "brevo":
        key = cfg.BREVO_API_KEY.strip()
        sender = cfg.BREVO_SENDER_EMAIL.strip()
        if not key or key == PLACEHOLDER_BREVO_API_KEY or not sender:
            return "brevo_unconfigured"
    return email_backend


def _resolved_storage_status(cfg: Settings) -> str:
    storage_backend = cfg.STORAGE_BACKEND.strip().lower()
    if storage_backend == "supabase":
        url = cfg.SUPABASE_URL.strip()
        key = cfg.SUPABASE_SERVICE_ROLE_KEY.strip()
        if (
            not url
            or url == PLACEHOLDER_SUPABASE_URL
            or not key
            or key in PLACEHOLDER_SUPABASE_SECRET_KEYS
        ):
            return "supabase_unconfigured"
    return storage_backend


def _check_ml_models_status(cfg: Settings | None = None) -> str:
    models_dir = (
        Path(cfg.ML_MODELS_DIR).resolve()
        if (cfg and cfg.ML_MODELS_DIR.strip())
        else get_models_dir()
    )
    url_path = models_dir / "url_model.joblib"
    msg_path = models_dir / "message_model.joblib"
    try:
        url_stat = url_path.stat()
        msg_stat = msg_path.stat()
    except OSError:
        return "rules_fallback"

    if url_stat.st_size <= 0 or msg_stat.st_size <= 0:
        return "unavailable"

    expected_url_sha = (cfg.ML_URL_MODEL_SHA256.strip().lower() if cfg else "")
    expected_msg_sha = (cfg.ML_MESSAGE_MODEL_SHA256.strip().lower() if cfg else "")

    cache_key = (
        str(url_path.resolve()),
        url_stat.st_mtime_ns,
        url_stat.st_size,
        str(msg_path.resolve()),
        msg_stat.st_mtime_ns,
        msg_stat.st_size,
        expected_url_sha,
        expected_msg_sha,
        get_model_cache_epoch(),
    )
    cached_status = get_cached_readiness_status(cache_key)
    if cached_status is not None:
        return cached_status

    if expected_url_sha and sha256_local_file(url_path) != expected_url_sha:
        return "checksum_mismatch"
    if expected_msg_sha and sha256_local_file(msg_path) != expected_msg_sha:
        return "checksum_mismatch"

    url_bundle = _load_joblib_bundle(str(url_path))
    msg_bundle = _load_joblib_bundle(str(msg_path))
    if not url_bundle or not msg_bundle:
        return "unavailable"

    url_model = url_bundle.get("model")
    msg_model = msg_bundle.get("model")
    if not hasattr(url_model, "predict_proba") or not hasattr(msg_model, "predict_proba"):
        return "unavailable"
    if list(url_bundle.get("feature_names") or []) != list(FEATURE_NAMES):
        return "unavailable"

    set_cached_readiness_status(cache_key, "loaded")
    return "loaded"


@router.get("/health", response_model=HealthResponse)
def get_health() -> HealthResponse:
    """Return service liveness status without initializing ML models."""
    return HealthResponse(status="ok", service="cyber-platform-api")


@router.get(
    "/ready",
    response_model=ReadinessResponse,
    response_model_exclude_none=True,
)
def get_readiness(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> ReadinessResponse:
    """Verify database connectivity, migrated schema, ML artifacts, and service readiness."""
    cfg = _active_settings(request)
    is_prod = cfg.ENV.strip().lower() == "production"
    redact_details = is_prod or bool(cfg.SHARE_MODE)
    require_models = bool(cfg.REQUIRE_ML_MODELS) or is_prod

    ml_status = _check_ml_models_status(cfg)
    email_backend = _resolved_email_status(cfg)
    storage_backend = _resolved_storage_status(cfg)

    gemini_key = cfg.GEMINI_API_KEY.strip()
    gemini_configured = bool(gemini_key and gemini_key != "your-gemini-api-key")

    db_dialect = "unknown"
    active_institutions = 0
    db_ok = True
    try:
        db_dialect = db.get_bind().dialect.name
        if db_dialect == "postgresql":
            db.execute(text("SET LOCAL statement_timeout = 3000"))
        db.execute(text("SELECT 1"))
        if not redact_details:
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
        db_ok = False
        try:
            db.rollback()
        except SQLAlchemyError:
            pass

    models_ok = (ml_status == "loaded") or (not require_models)
    overall_ready = db_ok and models_ok
    if not overall_ready:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE

    return ReadinessResponse(
        status="ready" if overall_ready else "not_ready",
        service="cyber-platform-api",
        database="ok" if db_ok else "unavailable",
        ml_models=ml_status,
        database_backend=None if redact_details else db_dialect,
        active_institutions=None if redact_details else (active_institutions if db_ok else 0),
        email_backend=None if redact_details else email_backend,
        storage_backend=None if redact_details else storage_backend,
        gemini_configured=None if redact_details else gemini_configured,
    )
