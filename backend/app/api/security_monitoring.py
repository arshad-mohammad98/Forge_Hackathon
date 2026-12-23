"""Administrator-only API endpoints for Module M7 Security Monitoring Simulator."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_institution_scope, require_roles
from app.core.database import get_db
from app.models import (
    IncidentSeverity,
    MonitoringEventStatus,
    MonitoringEventType,
    MonitoringScenarioKey,
    User,
    UserRole,
)
from app.schemas.security_monitoring import (
    CreateDemoIncidentRequest,
    EventCreateIncidentResponse,
    EventReviewRequest,
    ExposureReviewRequest,
    MonitoringEventItem,
    MonitoringExposureItem,
    MonitoringOverviewResponse,
    MonitoringResetRequest,
    ScenarioSelectRequest,
)
from app.services import security_monitoring_service

router = APIRouter(prefix="/admin/security-monitoring", tags=["admin-security-monitoring"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.get("/overview", response_model=MonitoringOverviewResponse)
def get_security_monitoring_overview(
    scenario: MonitoringScenarioKey | None = Query(default=None),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    department: str | None = Query(default=None, max_length=120),
    event_type: MonitoringEventType | None = Query(default=None),
    severity: IncidentSeverity | None = Query(default=None),
    review_status: MonitoringEventStatus | None = Query(default=None),
    search: str | None = Query(default=None, max_length=160),
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> MonitoringOverviewResponse:
    """Return institution-scoped synthetic monitoring KPIs, network anomalies, exposures, and event timeline."""
    assert institution_scope is not None
    return security_monitoring_service.get_monitoring_overview(
        db,
        actor=actor,
        institution_id=institution_scope,
        scenario=scenario,
        date_from=date_from,
        date_to=date_to,
        department=department,
        event_type=event_type,
        severity=severity,
        review_status=review_status,
        search=search,
        limit=limit,
        offset=offset,
    )


@router.post("/scenario", response_model=MonitoringOverviewResponse)
def select_monitoring_scenario(
    payload: ScenarioSelectRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> MonitoringOverviewResponse:
    """Switch active educational monitoring scenario for the calling administrator's workspace."""
    assert institution_scope is not None
    return security_monitoring_service.select_monitoring_scenario(
        db,
        actor=actor,
        institution_id=institution_scope,
        scenario_key=payload.scenario_key,
        ip_address=_client_ip(request),
    )


@router.post("/reset", response_model=MonitoringOverviewResponse)
def reset_monitoring_simulation(
    payload: MonitoringResetRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> MonitoringOverviewResponse:
    """Reset the active institution or demo workspace monitoring simulations cleanly."""
    assert institution_scope is not None
    return security_monitoring_service.reset_monitoring_workspace(
        db,
        actor=actor,
        institution_id=institution_scope,
        confirm=payload.confirm,
        ip_address=_client_ip(request),
    )


@router.post("/exposures/{exposure_id}/review", response_model=MonitoringExposureItem)
def review_exposure_finding(
    exposure_id: str,
    payload: ExposureReviewRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> MonitoringExposureItem:
    """Update review state and optional note on a fictional account exposure item."""
    return security_monitoring_service.review_monitoring_exposure(
        db,
        actor=actor,
        institution_scope=institution_scope,
        exposure_id=exposure_id,
        review_status=payload.review_status,
        review_note=payload.review_note,
        ip_address=_client_ip(request),
    )


@router.post("/events/{event_id}/review", response_model=MonitoringEventItem)
def review_monitoring_event(
    event_id: str,
    payload: EventReviewRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> MonitoringEventItem:
    """Mark a synthetic monitoring event as reviewed or dismissed with rationale."""
    return security_monitoring_service.review_monitoring_event(
        db,
        actor=actor,
        institution_scope=institution_scope,
        event_id=event_id,
        action=payload.action,
        note=payload.note,
        dismiss_reason=payload.dismiss_reason,
        ip_address=_client_ip(request),
    )


@router.post(
    "/events/{event_id}/create-incident",
    response_model=EventCreateIncidentResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_incident_from_event(
    event_id: str,
    payload: CreateDemoIncidentRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> EventCreateIncidentResponse:
    """Convert a reviewed M7 synthetic event into a linked demonstration incident inside demo workspaces only."""
    return security_monitoring_service.create_demo_incident_from_monitoring_event(
        db,
        actor=actor,
        institution_scope=institution_scope,
        event_id=event_id,
        confirm=payload.confirm,
        ip_address=_client_ip(request),
    )
