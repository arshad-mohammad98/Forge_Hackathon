"""FastAPI application entrypoint."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
import logging
from pathlib import Path
import time

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import dev_test
from app.api.admin_audit import router as admin_audit_router
from app.api.admin_dashboard import faculty_router, router as admin_dashboard_router
from app.api.admin_incidents import router as admin_incidents_router
from app.api.admin_investigations import router as admin_investigations_router
from app.api.admin_security import router as admin_security_router
from app.api.analytics import router as admin_analytics_router
from app.api.awareness import router as awareness_router
from app.api.digital_twin import router as admin_digital_twin_router
from app.api.predictions import (
    faculty_predictions_router,
    router as predictions_router,
)
from app.api.security_monitoring import router as admin_security_monitoring_router
from app.api.auth import router as auth_router
from app.api.demo import router as demo_router
from app.api.health import router as health_router
from app.api.incidents import router as incidents_router
from app.api.institutions import router as institutions_router
from app.api.notifications import (
    admin_announcements_router,
    router as notifications_router,
)
from app.api.privacy import admin_router as admin_privacy_router, router as privacy_router
from app.api.scan import router as scan_router
from app.api.threat_graph import router as threat_graph_router
from app.api.users_admin import router as admin_router, superadmin_router
from app.core.config import (
    Settings,
    parse_cors_origins,
    settings,
    validate_runtime_security,
)
from app.core.logging_filters import install_logging_privacy_filter
from app.services.analysis_service import (
    get_models_dir,
    get_process_rss_mib,
    sha256_local_file,
)

logger = logging.getLogger(__name__)


def _verify_startup_ml_artifacts(cfg: Settings) -> tuple[str, float]:
    """Verify baked/local ML artifact presence & optional SHA-256 integrity quickly at startup."""
    started = time.perf_counter()
    models_dir = (
        Path(cfg.ML_MODELS_DIR).resolve()
        if cfg.ML_MODELS_DIR.strip()
        else get_models_dir()
    )
    checks = (
        ("url_model.joblib", cfg.ML_URL_MODEL_SHA256.strip().lower()),
        ("message_model.joblib", cfg.ML_MESSAGE_MODEL_SHA256.strip().lower()),
    )
    missing: list[str] = []
    mismatches: list[str] = []
    for fname, expected_sha in checks:
        fpath = models_dir / fname
        try:
            size = fpath.stat().st_size
        except OSError:
            size = 0
        if size <= 0:
            missing.append(fname)
            continue
        if expected_sha and sha256_local_file(fpath) != expected_sha:
            mismatches.append(fname)

    elapsed_ms = (time.perf_counter() - started) * 1000.0
    if missing:
        status_label = f"missing:{','.join(missing)}"
    elif mismatches:
        status_label = f"checksum_mismatch:{','.join(mismatches)}"
    else:
        status_label = "present"

    is_prod = cfg.ENV.strip().lower() == "production"
    if status_label != "present" and (cfg.REQUIRE_ML_MODELS or is_prod):
        logger.error(
            "Startup ML artifact verification reported %s in %s (check build provisioning).",
            status_label,
            models_dir,
        )
    return status_label, elapsed_ms


def create_app(cfg: Settings | None = None) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    active_cfg = cfg or settings
    cors_origins = parse_cors_origins(active_cfg.CORS_ORIGINS)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        """Validate security settings, log privacy filters, and local ML artifacts at startup."""
        install_logging_privacy_filter()
        validate_runtime_security(active_cfg)
        ml_status, verify_ms = _verify_startup_ml_artifacts(active_cfg)
        rss_mib = get_process_rss_mib()
        logger.info(
            "CampusGuard API startup complete (env=%s, ml_artifacts=%s, verify_ms=%.1f, rss_mib=%s).",
            active_cfg.ENV,
            ml_status,
            verify_ms,
            f"{rss_mib:.1f}" if rss_mib is not None else "n/a",
        )
        yield

    install_logging_privacy_filter()
    fastapi_app = FastAPI(
        title="Cyber Platform API",
        lifespan=lifespan,
        docs_url=None if active_cfg.SHARE_MODE else "/docs",
        redoc_url=None if active_cfg.SHARE_MODE else "/redoc",
        openapi_url=None if active_cfg.SHARE_MODE else "/openapi.json",
    )
    fastapi_app.state.settings = active_cfg

    # Restrict browser CORS strictly to explicit allowed origins (never '*').
    fastapi_app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    fastapi_app.include_router(health_router, prefix="/api")
    fastapi_app.include_router(privacy_router, prefix="/api")
    fastapi_app.include_router(auth_router, prefix="/api")
    fastapi_app.include_router(demo_router, prefix="/api")
    fastapi_app.include_router(scan_router, prefix="/api")
    fastapi_app.include_router(incidents_router, prefix="/api")
    fastapi_app.include_router(institutions_router, prefix="/api")
    fastapi_app.include_router(notifications_router, prefix="/api")
    fastapi_app.include_router(faculty_router, prefix="/api")
    fastapi_app.include_router(admin_router, prefix="/api")
    fastapi_app.include_router(admin_incidents_router, prefix="/api")
    fastapi_app.include_router(admin_investigations_router, prefix="/api")
    fastapi_app.include_router(admin_security_router, prefix="/api")
    fastapi_app.include_router(admin_security_monitoring_router, prefix="/api")
    fastapi_app.include_router(admin_digital_twin_router, prefix="/api")
    fastapi_app.include_router(predictions_router, prefix="/api")
    fastapi_app.include_router(faculty_predictions_router, prefix="/api")
    fastapi_app.include_router(awareness_router, prefix="/api")
    fastapi_app.include_router(admin_dashboard_router, prefix="/api")
    fastapi_app.include_router(admin_analytics_router, prefix="/api")
    fastapi_app.include_router(admin_audit_router, prefix="/api")
    fastapi_app.include_router(admin_announcements_router, prefix="/api")
    fastapi_app.include_router(admin_privacy_router, prefix="/api")
    fastapi_app.include_router(threat_graph_router, prefix="/api")
    fastapi_app.include_router(superadmin_router, prefix="/api")

    # Mount RBAC test routes ONLY when explicitly enabled in development mode.
    if (
        active_cfg.ENV.strip().lower() == "development"
        and active_cfg.ENABLE_TEST_ROUTES
    ):
        fastapi_app.include_router(dev_test.router, prefix="/api")

    return fastapi_app


app = create_app()
