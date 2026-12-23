"""Institution-scoped administrator Security Analytics and Report Export endpoints (Module M6)."""

from __future__ import annotations

from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session

from app.api.deps import get_institution_scope, require_roles
from app.core.database import get_db
from app.models import User, UserRole
from app.schemas.analytics import (
    AnalyticsBundleResponse,
    CampaignAnalyticsResponse,
    DateRangePreset,
    DepartmentRiskResponse,
    DistributionAnalyticsResponse,
    ExecutiveSummaryBlock,
    HeatmapResponse,
    InvestigationAnalyticsResponse,
    OverviewMetricsResponse,
    ResponseTimesResponse,
    TrendAnalysisResponse,
    TrendGranularity,
)
from app.services import analytics_service, report_export_service

router = APIRouter(prefix="/admin/analytics", tags=["admin-analytics"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


class AnalyticsFilterParams:
    """Shared validated query parameter dependency across analytics endpoints."""

    def __init__(
        self,
        date_range: DateRangePreset = Query(default="30d"),
        date_from: date | None = Query(default=None),
        date_to: date | None = Query(default=None),
        tz: str | None = Query(default=None, max_length=64),
        granularity: TrendGranularity | None = Query(default=None),
        department_id: str | None = Query(default=None, max_length=64),
        category: str | None = Query(default=None, max_length=32),
        severity: str | None = Query(default=None, max_length=32),
        status_filter: str | None = Query(default=None, alias="status", max_length=32),
    ) -> None:
        self.date_range = date_range
        self.date_from = date_from
        self.date_to = date_to
        self.tz = tz
        self.granularity = granularity
        self.department_id = department_id
        self.category = category
        self.severity = severity
        self.status_filter = status_filter


def _resolve_bundle(
    db: Session,
    actor: User,
    institution_scope: str | None,
    f: AnalyticsFilterParams,
    *,
    use_ai_summary: bool = False,
) -> AnalyticsBundleResponse:
    assert institution_scope is not None
    return analytics_service.build_analytics_bundle(
        db,
        actor=actor,
        institution_id=institution_scope,
        date_range=f.date_range,
        date_from=f.date_from,
        date_to=f.date_to,
        tz_name=f.tz,
        granularity=f.granularity,
        department_id=f.department_id,
        category=f.category,
        severity=f.severity,
        status_filter=f.status_filter,
        use_ai_summary=use_ai_summary,
    )


@router.get("/bundle", response_model=AnalyticsBundleResponse)
def get_analytics_bundle(
    use_ai_summary: bool = Query(default=False),
    filters: AnalyticsFilterParams = Depends(),
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> AnalyticsBundleResponse:
    """Return all synchronized M6 analytics widgets in one efficient HTTP payload."""
    return _resolve_bundle(
        db,
        actor,
        institution_scope,
        filters,
        use_ai_summary=use_ai_summary,
    )


@router.get("/overview", response_model=OverviewMetricsResponse)
def get_overview(
    filters: AnalyticsFilterParams = Depends(),
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> OverviewMetricsResponse:
    """Return executive KPI metrics distinguishing period comparisons from backlog stock."""
    return _resolve_bundle(db, actor, institution_scope, filters).overview


@router.get("/trends", response_model=TrendAnalysisResponse)
def get_trends(
    filters: AnalyticsFilterParams = Depends(),
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> TrendAnalysisResponse:
    """Return zero-filled daily/weekly/monthly incident, resolution, and prior-period trends."""
    return _resolve_bundle(db, actor, institution_scope, filters).trends


@router.get("/departments", response_model=DepartmentRiskResponse)
def get_departments(
    filters: AnalyticsFilterParams = Depends(),
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> DepartmentRiskResponse:
    """Return heuristic Security Attention Scores per department with factor explanations."""
    return _resolve_bundle(db, actor, institution_scope, filters).departments


@router.get("/distribution", response_model=DistributionAnalyticsResponse)
def get_distribution(
    filters: AnalyticsFilterParams = Depends(),
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> DistributionAnalyticsResponse:
    """Return incident type, severity, status, and honest source metadata breakdown."""
    return _resolve_bundle(db, actor, institution_scope, filters).distribution


@router.get("/heatmap", response_model=HeatmapResponse)
def get_heatmap(
    filters: AnalyticsFilterParams = Depends(),
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> HeatmapResponse:
    """Return 7x24 local-timezone submission activity matrix."""
    return _resolve_bundle(db, actor, institution_scope, filters).heatmap


@router.get("/response-times", response_model=ResponseTimesResponse)
def get_response_times(
    filters: AnalyticsFilterParams = Depends(),
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> ResponseTimesResponse:
    """Return event-based response/resolution medians, sample sizes, and open aging buckets."""
    return _resolve_bundle(db, actor, institution_scope, filters).response_times


@router.get("/campaigns", response_model=CampaignAnalyticsResponse)
def get_campaigns(
    filters: AnalyticsFilterParams = Depends(),
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> CampaignAnalyticsResponse:
    """Return M4 Threat Graph potential campaign metrics respecting bounded limits."""
    return _resolve_bundle(db, actor, institution_scope, filters).campaigns


@router.get("/investigations", response_model=InvestigationAnalyticsResponse)
def get_investigations(
    filters: AnalyticsFilterParams = Depends(),
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> InvestigationAnalyticsResponse:
    """Return M5 investigation volume, approval decision outcomes, and review funnel."""
    return _resolve_bundle(db, actor, institution_scope, filters).investigations


@router.get("/summary", response_model=ExecutiveSummaryBlock)
def get_executive_summary(
    use_ai_summary: bool = Query(default=False),
    filters: AnalyticsFilterParams = Depends(),
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> ExecutiveSummaryBlock:
    """Return deterministic metric-backed executive summary (or opt-in aggregate Gemini summary)."""
    return _resolve_bundle(
        db,
        actor,
        institution_scope,
        filters,
        use_ai_summary=use_ai_summary,
    ).executive_summary


@router.get("/export")
def export_report(
    request: Request,
    export_format: Literal["pdf", "csv"] = Query(default="pdf", alias="format"),
    filters: AnalyticsFilterParams = Depends(),
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> Response:
    """Export filtered institutional analytics as a multi-page PDF or sanitized CSV."""
    assert institution_scope is not None
    content_bytes, media_type, filename = report_export_service.export_analytics_report(
        db,
        actor=actor,
        institution_id=institution_scope,
        export_format=export_format,
        date_range=filters.date_range,
        date_from=filters.date_from,
        date_to=filters.date_to,
        tz_name=filters.tz,
        granularity=filters.granularity,
        department_id=filters.department_id,
        category=filters.category,
        severity=filters.severity,
        status_filter=filters.status_filter,
        ip_address=_client_ip(request),
    )
    return Response(
        content=content_bytes,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
        },
    )
