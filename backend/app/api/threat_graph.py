"""Administrator-only Threat Correlation Graph API endpoints (Module M4)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_institution_scope, require_roles
from app.core.database import get_db
from app.models import IncidentSeverity, IncidentStatus, User, UserRole
from app.schemas.threat_graph import (
    CampaignCorrelationResponse,
    GraphMinConfidenceFilter,
    IncidentCorrelationResponse,
    ThreatGraphResponse,
    ThreatGraphSummaryResponse,
    TimeRangeOption,
)
from app.services import threat_graph_service

router = APIRouter(prefix="/admin/threat-graph", tags=["admin-threat-graph"])


@router.get("", response_model=ThreatGraphResponse)
def get_threat_graph(
    time_range: TimeRangeOption = Query(default="30d"),
    department_id: str | None = Query(default=None),
    severity: IncidentSeverity | None = Query(default=None),
    status_filter: IncidentStatus | None = Query(default=None, alias="status"),
    min_confidence: GraphMinConfidenceFilter = Query(default="all"),
    search: str | None = Query(default=None, max_length=120),
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> ThreatGraphResponse:
    """Return bounded, institution-scoped threat correlation graph and explainable evidence."""
    assert institution_scope is not None
    return threat_graph_service.build_threat_graph(
        db,
        institution_id=institution_scope,
        time_range=time_range,
        department_id=department_id,
        severity=severity,
        status_filter=status_filter,
        min_confidence=min_confidence,
        search=search,
    )


@router.get("/summary", response_model=ThreatGraphSummaryResponse)
def get_threat_graph_summary(
    time_range: TimeRangeOption = Query(default="30d"),
    department_id: str | None = Query(default=None),
    severity: IncidentSeverity | None = Query(default=None),
    status_filter: IncidentStatus | None = Query(default=None, alias="status"),
    min_confidence: GraphMinConfidenceFilter = Query(default="all"),
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> ThreatGraphSummaryResponse:
    """Return compact filtered graph metrics and top potential campaign summaries."""
    assert institution_scope is not None
    return threat_graph_service.get_threat_graph_summary(
        db,
        institution_id=institution_scope,
        time_range=time_range,
        department_id=department_id,
        severity=severity,
        status_filter=status_filter,
        min_confidence=min_confidence,
    )


@router.get("/incidents/{incident_id}", response_model=IncidentCorrelationResponse)
def get_incident_correlation(
    incident_id: str,
    time_range: TimeRangeOption = Query(default="90d"),
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> IncidentCorrelationResponse:
    """Inspect correlated peers, shared domains/patterns, and potential campaigns for one incident."""
    assert institution_scope is not None
    return threat_graph_service.get_incident_correlation(
        db,
        incident_id=incident_id,
        institution_scope=institution_scope,
        time_range=time_range,
    )


@router.get("/campaigns/{campaign_id}", response_model=CampaignCorrelationResponse)
def get_campaign_correlation(
    campaign_id: str,
    time_range: TimeRangeOption = Query(default="30d"),
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> CampaignCorrelationResponse:
    """Inspect explainable evidence and pairwise links inside one potential campaign."""
    assert institution_scope is not None
    return threat_graph_service.get_campaign_correlation(
        db,
        campaign_id=campaign_id,
        institution_scope=institution_scope,
        time_range=time_range,
    )
