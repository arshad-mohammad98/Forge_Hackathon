"""Institution-admin incident triage, assignment, workflow, notes, and resolution API routes."""

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_institution_scope, require_roles
from app.core.database import get_db
from app.models import IncidentSeverity, IncidentStatus, IncidentType, User, UserRole
from app.schemas.incident import (
    AdminIncidentDetail,
    AdminIncidentNote,
    AdminNoteCreateRequest,
    IncidentAssignRequest,
    IncidentSeverityUpdateRequest,
    IncidentStatusUpdateRequest,
    PaginatedAdminIncidentsResponse,
)
from app.services import incident_service

router = APIRouter(prefix="/admin/incidents", tags=["admin-incidents"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.get("", response_model=PaginatedAdminIncidentsResponse)
def list_incidents(
    status_filter: IncidentStatus | None = Query(default=None, alias="status"),
    severity: IncidentSeverity | None = Query(default=None),
    incident_type: IncidentType | None = Query(default=None, alias="type"),
    category: str | None = Query(default=None, max_length=32),
    assignee_id: str | None = Query(default=None),
    department_id: str | None = Query(default=None),
    date_from: datetime | None = Query(default=None),
    date_to: datetime | None = Query(default=None),
    weekday: int | None = Query(default=None, ge=0, le=6),
    hour: int | None = Query(default=None, ge=0, le=23),
    tz: str | None = Query(default=None, max_length=64),
    search: str | None = Query(default=None, max_length=200),
    sort: Literal["newest", "severity"] = Query(default="newest"),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> PaginatedAdminIncidentsResponse:
    """List, filter, search, and sort incidents scoped to the admin's institution."""
    assert institution_scope is not None
    return incident_service.list_admin_incidents(
        db,
        institution_id=institution_scope,
        status_filter=status_filter,
        severity=severity,
        incident_type=incident_type,
        category=category,
        assignee_id=assignee_id,
        department_id=department_id,
        date_from=date_from,
        date_to=date_to,
        weekday=weekday,
        hour=hour,
        tz=tz,
        search=search,
        sort=sort,
        limit=limit,
        offset=offset,
    )


@router.get("/{incident_id}", response_model=AdminIncidentDetail)
def get_incident_detail(
    incident_id: str,
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> AdminIncidentDetail:
    """Load full institution-scoped incident detail without auto-advancing status."""
    return incident_service.get_admin_incident_detail(
        db,
        incident_id=incident_id,
        institution_scope=institution_scope,
    )


@router.patch("/{incident_id}/assign", response_model=AdminIncidentDetail)
def assign_incident(
    incident_id: str,
    payload: IncidentAssignRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> AdminIncidentDetail:
    """Assign an incident to an active admin in the same institution, or unassign."""
    return incident_service.assign_incident(
        db,
        incident_id=incident_id,
        actor=actor,
        institution_scope=institution_scope,
        payload=payload,
        ip_address=_client_ip(request),
    )


@router.patch("/{incident_id}/severity", response_model=AdminIncidentDetail)
def override_severity(
    incident_id: str,
    payload: IncidentSeverityUpdateRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> AdminIncidentDetail:
    """Override incident severity with a required reason."""
    return incident_service.override_incident_severity(
        db,
        incident_id=incident_id,
        actor=actor,
        institution_scope=institution_scope,
        payload=payload,
        ip_address=_client_ip(request),
    )


@router.post("/{incident_id}/status", response_model=AdminIncidentDetail)
def transition_status(
    incident_id: str,
    payload: IncidentStatusUpdateRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> AdminIncidentDetail:
    """Transition incident lifecycle status according to allowed rules."""
    return incident_service.change_incident_status(
        db,
        incident_id=incident_id,
        actor=actor,
        institution_scope=institution_scope,
        payload=payload,
        ip_address=_client_ip(request),
    )


@router.post(
    "/{incident_id}/notes",
    response_model=AdminIncidentNote,
    status_code=status.HTTP_201_CREATED,
)
def add_note(
    incident_id: str,
    payload: AdminNoteCreateRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> AdminIncidentNote:
    """Add an internal or reporter_visible plain-text investigation note."""
    return incident_service.add_admin_note(
        db,
        incident_id=incident_id,
        actor=actor,
        institution_scope=institution_scope,
        payload=payload,
        ip_address=_client_ip(request),
    )


@router.post("/{incident_id}/reanalyze", response_model=AdminIncidentDetail)
def reanalyze_incident(
    incident_id: str,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> AdminIncidentDetail:
    """Re-run threat analysis and summary generation for an incident."""
    return incident_service.reanalyze_incident(
        db,
        incident_id=incident_id,
        actor=actor,
        institution_scope=institution_scope,
        ip_address=_client_ip(request),
    )
