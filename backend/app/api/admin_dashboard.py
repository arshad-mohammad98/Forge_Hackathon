"""Institution-scoped admin dashboard API routes and faculty department summary."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_institution_scope, require_roles
from app.core.database import get_db
from app.models import User, UserRole
from app.schemas.dashboard import (
    DashboardSummaryResponse,
    DashboardTimeseriesResponse,
    DepartmentRiskItem,
    FacultyDepartmentSummaryResponse,
    RecentActivityItem,
)
from app.services import dashboard_service

router = APIRouter(prefix="/admin/dashboard", tags=["admin-dashboard"])
faculty_router = APIRouter(prefix="/faculty", tags=["faculty"])


@router.get("/summary", response_model=DashboardSummaryResponse)
def dashboard_summary(
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> DashboardSummaryResponse:
    """Return institution-scoped incident KPIs and status/severity/type breakdowns."""
    assert institution_scope is not None
    return dashboard_service.get_dashboard_summary(db, institution_id=institution_scope)


@router.get("/timeseries", response_model=DashboardTimeseriesResponse)
def dashboard_timeseries(
    days: int = Query(default=30, ge=1, le=180),
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> DashboardTimeseriesResponse:
    """Return zero-filled daily incident counts for the last N days (max 180)."""
    assert institution_scope is not None
    return dashboard_service.get_dashboard_timeseries(
        db,
        institution_id=institution_scope,
        days=days,
    )


@router.get("/by-department", response_model=list[DepartmentRiskItem])
def dashboard_by_department(
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> list[DepartmentRiskItem]:
    """Return incident count and severity-weighted risk score per department."""
    assert institution_scope is not None
    return dashboard_service.get_department_risk(db, institution_id=institution_scope)


@router.get("/recent-activity", response_model=list[RecentActivityItem])
def dashboard_recent_activity(
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> list[RecentActivityItem]:
    """Return the last 15 institution events from incident_events and audit_logs."""
    assert institution_scope is not None
    return dashboard_service.get_recent_activity(
        db,
        institution_id=institution_scope,
        limit=15,
    )


@faculty_router.get(
    "/department-summary",
    response_model=FacultyDepartmentSummaryResponse,
)
def faculty_department_summary(
    actor: User = Depends(require_roles(UserRole.FACULTY)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> FacultyDepartmentSummaryResponse:
    """Return aggregate-only counts for the faculty member's own department."""
    assert institution_scope is not None
    return dashboard_service.get_faculty_department_summary(
        db,
        institution_id=institution_scope,
        department_id=actor.department_id,
    )
