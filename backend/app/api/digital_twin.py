"""Administrator-only API endpoints for Module M8 Campus Digital Twin Simulator."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.api.deps import get_institution_scope, require_roles
from app.core.database import get_db
from app.models import MonitoringScenarioKey, User, UserRole
from app.schemas.digital_twin import (
    DigitalTwinAuditRequest,
    DigitalTwinAuditResponse,
    DigitalTwinContextResponse,
)
from app.services import digital_twin_service

router = APIRouter(prefix="/admin/digital-twin", tags=["admin-digital-twin"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.get("/context", response_model=DigitalTwinContextResponse)
def get_digital_twin_context(
    m7_scenario: MonitoringScenarioKey | None = Query(default=None),
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> DigitalTwinContextResponse:
    """Return institution-scoped Digital Twin context and safe synthetic demo cross-links."""
    assert institution_scope is not None
    return digital_twin_service.get_digital_twin_context(
        db,
        actor=actor,
        institution_id=institution_scope,
        m7_scenario=m7_scenario,
    )


@router.post("/audit-event", response_model=DigitalTwinAuditResponse)
def record_digital_twin_audit_event(
    payload: DigitalTwinAuditRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> DigitalTwinAuditResponse:
    """Record a bounded non-PII audit marker for simulated resilience exercise milestones."""
    assert institution_scope is not None
    return digital_twin_service.record_digital_twin_audit_event(
        db,
        actor=actor,
        institution_id=institution_scope,
        payload=payload,
        ip_address=_client_ip(request),
    )
