"""FastAPI application entrypoint."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import dev_test
from app.api.admin_audit import router as admin_audit_router
from app.api.admin_dashboard import faculty_router, router as admin_dashboard_router
from app.api.admin_incidents import router as admin_incidents_router
from app.api.admin_security import router as admin_security_router
from app.api.auth import router as auth_router
from app.api.health import router as health_router
from app.api.incidents import router as incidents_router
from app.api.institutions import router as institutions_router
from app.api.notifications import (
    admin_announcements_router,
    router as notifications_router,
)
from app.api.scan import router as scan_router
from app.api.users_admin import router as admin_router, superadmin_router
from app.core.config import settings, validate_runtime_security


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Validate critical security settings at application startup."""
    validate_runtime_security(settings)
    yield


app = FastAPI(title="Cyber Platform API", lifespan=lifespan)

# Restrict browser CORS strictly to the local Next.js frontend origin with credentials.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health_router, prefix="/api")
app.include_router(auth_router, prefix="/api")
app.include_router(scan_router, prefix="/api")
app.include_router(incidents_router, prefix="/api")
app.include_router(institutions_router, prefix="/api")
app.include_router(notifications_router, prefix="/api")
app.include_router(faculty_router, prefix="/api")
app.include_router(admin_router, prefix="/api")
app.include_router(admin_incidents_router, prefix="/api")
app.include_router(admin_security_router, prefix="/api")
app.include_router(admin_dashboard_router, prefix="/api")
app.include_router(admin_audit_router, prefix="/api")
app.include_router(admin_announcements_router, prefix="/api")
app.include_router(superadmin_router, prefix="/api")

# Mount RBAC test routes ONLY in development mode; disable in all other environments.
if settings.ENV.strip().lower() == "development":
    app.include_router(dev_test.router, prefix="/api")
