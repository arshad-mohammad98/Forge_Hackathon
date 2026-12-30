"""Module M6 Advanced Security Analytics service.

ARCHITECTURAL & SAFETY GUARANTEES:
- Strictly institution-scoped (`institution_id` always comes from verified backend auth).
- Migration-free implementation operating cleanly across existing tables (M1–M5).
- Uses SQL-level COUNT/GROUP BY/CASE aggregations and narrow scalar projections.
- Timezone-aware calendar bucketing (`Asia/Kolkata` configurable default via `REPORTING_TIMEZONE`).
- Separates period metrics from open backlog stock metrics and guards 0-denominator comparisons.
- Department Security Attention Score is a transparent heuristic prioritization aid; departments
  with < 5 active users suppress headcount disclosure and explicitly switch to report-based mode.
- M4 campaign counts reuse `threat_graph_service.build_threat_graph` and disclose candidate limits.
- Optional short-TTL (30s) in-memory cache is scoped by institution + full filter tuple and never caches exports.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
import json
import logging
from statistics import median
import threading
import time
from typing import Any, Sequence
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session, joinedload

from app.ai.analyst_llm import evaluate_external_ai_eligibility
from app.ai.explainer import (
    GEMINI_TIMEOUT_SECONDS,
    GeminiHttpClient,
    PLACEHOLDER_GEMINI_KEY,
    sanitize_explanation,
)
from app.core.config import settings
from app.models import (
    AccountStatus,
    AuditLog,
    Department,
    Incident,
    IncidentEvent,
    IncidentEventType,
    IncidentNote,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    Institution,
    Investigation,
    InvestigationPriority,
    InvestigationReviewStatus,
    RecommendationStatus,
    ResponseRecommendation,
    User,
    UserRole,
)
from app.schemas.analytics import (
    AgingBucket,
    AnalyticsBundleResponse,
    AnalyticsFiltersMeta,
    AttentionFactor,
    CampaignAnalyticsResponse,
    CampaignHighlight,
    CampaignIndicatorCount,
    CampaignTrendPoint,
    ComparisonMetric,
    DateRangePreset,
    DepartmentAttentionItem,
    DepartmentRiskResponse,
    DistributionAnalyticsResponse,
    DistributionSlice,
    ExecutiveSummaryBlock,
    HeatmapCell,
    HeatmapResponse,
    InvestigationAnalyticsResponse,
    OverviewHeadlineStats,
    OverviewMetricsResponse,
    PeakActivityPeriod,
    ResponseTimesResponse,
    SecurityActivityItem,
    TrendAnalysisResponse,
    TrendBucketPoint,
    TrendGranularity,
    WorkflowFunnelStep,
)
from app.schemas.threat_graph import TimeRangeOption
from app.services.common import ensure_utc, plural_count, utc_now
from app.services.threat_graph_service import (
    MAX_CANDIDATE_INCIDENTS,
    build_threat_graph,
)

logger = logging.getLogger(__name__)

PRIVACY_SMALL_GROUP_THRESHOLD = 5
MAX_CUSTOM_RANGE_DAYS = 366
ANALYTICS_CACHE_TTL_SECONDS = 30.0
ANALYTICS_CACHE_MAX_ENTRIES = 64

OPEN_STATUSES: tuple[IncidentStatus, ...] = (
    IncidentStatus.NEW,
    IncidentStatus.UNDER_REVIEW,
    IncidentStatus.INVESTIGATING,
)
RESOLVED_STATUSES: tuple[IncidentStatus, ...] = (
    IncidentStatus.RESOLVED,
    IncidentStatus.CLOSED,
)

WEEKDAY_NAMES: tuple[str, ...] = (
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
)

TYPE_LABELS: dict[str, str] = {
    "phishing": "Phishing",
    "suspicious_login": "Suspicious login",
    "malware": "Malware",
    "data_exposure": "Data exposure",
    "other": "Other",
}

SEVERITY_LABELS: dict[str, str] = {
    "critical": "Critical",
    "high": "High",
    "medium": "Medium",
    "low": "Low",
}

STATUS_LABELS: dict[str, str] = {
    "new": "New",
    "under_review": "Under review",
    "investigating": "Investigating",
    "resolved": "Resolved",
    "closed": "Closed",
}

ANALYSIS_CATEGORY_LABELS: dict[str, str] = {
    "scam_phishing": "Scam / phishing",
    "threat_harassment": "Threat / harassment",
    "none": "No threat category",
    "unclassified": "Unclassified",
}

SCORING_WEIGHTS_DOC: list[dict[str, Any]] = [
    {
        "code": "OPEN_HIGH_CRITICAL",
        "label": "Open high & critical backlog",
        "max_points": 32,
        "formula": "min(32, open_critical * 10 + open_high * 6)",
    },
    {
        "code": "UNRESOLVED_AGING",
        "label": "Unresolved aging backlog",
        "max_points": 24,
        "formula": "min(24, round(>7d * 6 + 4-7d * 4 + <=3d * 1.5))",
    },
    {
        "code": "CORRELATED_CAMPAIGNS",
        "label": "Deduplicated campaign & shared indicator spread",
        "max_points": 20,
        "formula": "min(20, unique_campaigns * 8 + min(12, distinct_shared_indicators * 4))",
    },
    {
        "code": "ACTIVE_INVESTIGATIONS",
        "label": "Highest active M5 investigation priority",
        "max_points": 12,
        "formula": "max priority among linked active/outdated investigations (critical=12, high=8, medium=4)",
    },
    {
        "code": "ACTIVITY_PRESSURE",
        "label": "Population-adjusted (or report-based) submission pressure & growth",
        "max_points": 12,
        "formula": "per-100-user rate (>=5 active members) or report-based fallback; capped at <=35 if 0 open high/crit and >=80% resolved",
    },
]

_ANALYTICS_LOCK = threading.Lock()
_ANALYTICS_CACHE: dict[tuple[str, ...], tuple[float, AnalyticsBundleResponse]] = {}


def invalidate_institution_analytics_cache(institution_id: str | None) -> None:
    """Evict cached analytics bundles and prediction overviews for one institution."""
    if not institution_id:
        return
    with _ANALYTICS_LOCK:
        keys = [k for k in _ANALYTICS_CACHE if k[0] == institution_id]
        for k in keys:
            _ANALYTICS_CACHE.pop(k, None)
    from app.services.prediction_service import invalidate_institution_predictions_cache

    invalidate_institution_predictions_cache(institution_id)


def clear_all_analytics_cache() -> None:
    """Clear all cached analytics bundles and prediction overviews (for deterministic tests)."""
    with _ANALYTICS_LOCK:
        _ANALYTICS_CACHE.clear()
    from app.services.prediction_service import clear_all_predictions_cache

    clear_all_predictions_cache()


@dataclass(frozen=True)
class ResolvedWindow:
    """Validated local and UTC half-open reporting windows for current & prior periods."""

    date_range: DateRangePreset
    granularity: TrendGranularity
    tz_name: str
    tz: ZoneInfo
    now_utc: datetime
    start_date: date
    end_date: date
    prev_start_date: date
    prev_end_date: date
    start_utc: datetime
    end_utc: datetime
    prev_start_utc: datetime
    prev_end_utc: datetime
    span_days: int
    department_id: str | None
    department_name: str | None
    category: IncidentType | None
    severity: IncidentSeverity | None
    status_filter: IncidentStatus | None


def _resolve_timezone(tz_name: str | None) -> tuple[str, ZoneInfo]:
    candidate = (tz_name or settings.REPORTING_TIMEZONE or "Asia/Kolkata").strip()
    try:
        return candidate, ZoneInfo(candidate)
    except ZoneInfoNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Unsupported reporting timezone '{candidate}'. Use a valid IANA timezone such as 'Asia/Kolkata'.",
        ) from exc


def resolve_analytics_window(
    db: Session,
    *,
    institution: Institution,
    date_range: DateRangePreset = "30d",
    date_from: date | None = None,
    date_to: date | None = None,
    tz_name: str | None = None,
    granularity: TrendGranularity | None = None,
    department_id: str | None = None,
    category: str | None = None,
    severity: str | None = None,
    status_filter: str | None = None,
) -> ResolvedWindow:
    """Validate filters, department tenancy, date bounds, and timezone windows."""
    resolved_tz_name, tz = _resolve_timezone(tz_name)
    now_utc = utc_now()
    today_local = now_utc.astimezone(tz).date()

    if date_range == "today":
        start_d = today_local
        end_d = today_local
    elif date_range == "7d":
        start_d = today_local - timedelta(days=6)
        end_d = today_local
    elif date_range == "30d":
        start_d = today_local - timedelta(days=29)
        end_d = today_local
    elif date_range == "90d":
        start_d = today_local - timedelta(days=89)
        end_d = today_local
    elif date_range == "custom":
        if date_from is None or date_to is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Both 'date_from' and 'date_to' are required when date_range is 'custom'.",
            )
        if date_from > date_to:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="'date_from' cannot be later than 'date_to'.",
            )
        if (date_to - date_from).days + 1 > MAX_CUSTOM_RANGE_DAYS:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Custom date ranges cannot exceed {MAX_CUSTOM_RANGE_DAYS} days.",
            )
        start_d = date_from
        end_d = date_to
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Unsupported date_range preset.",
        )

    span_days = (end_d - start_d).days + 1
    prev_end_d = start_d - timedelta(days=1)
    prev_start_d = prev_end_d - timedelta(days=span_days - 1)

    start_local = datetime(start_d.year, start_d.month, start_d.day, tzinfo=tz)
    end_local_excl = datetime(end_d.year, end_d.month, end_d.day, tzinfo=tz) + timedelta(days=1)
    prev_start_local = datetime(
        prev_start_d.year, prev_start_d.month, prev_start_d.day, tzinfo=tz
    )
    prev_end_local_excl = start_local

    resolved_granularity: TrendGranularity
    if granularity is not None:
        resolved_granularity = granularity
    elif span_days <= 35:
        resolved_granularity = "day"
    elif span_days <= 120:
        resolved_granularity = "week"
    else:
        resolved_granularity = "month"

    dept_id: str | None = None
    dept_name: str | None = None
    if department_id and department_id.strip() and department_id.strip().lower() != "all":
        cleaned_dept = department_id.strip()
        dept_row = db.scalar(
            select(Department).where(
                Department.id == cleaned_dept,
                Department.institution_id == institution.id,
            )
        )
        if dept_row is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Department not found in this institution.",
            )
        dept_id = dept_row.id
        dept_name = dept_row.name

    cat_enum: IncidentType | None = None
    if category and category.strip() and category.strip().lower() != "all":
        try:
            cat_enum = IncidentType(category.strip().lower())
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Invalid incident category filter.",
            ) from exc

    sev_enum: IncidentSeverity | None = None
    if severity and severity.strip() and severity.strip().lower() != "all":
        try:
            sev_enum = IncidentSeverity(severity.strip().lower())
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Invalid severity filter.",
            ) from exc

    status_enum: IncidentStatus | None = None
    if status_filter and status_filter.strip() and status_filter.strip().lower() != "all":
        try:
            status_enum = IncidentStatus(status_filter.strip().lower())
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Invalid incident status filter.",
            ) from exc

    return ResolvedWindow(
        date_range=date_range,
        granularity=resolved_granularity,
        tz_name=resolved_tz_name,
        tz=tz,
        now_utc=now_utc,
        start_date=start_d,
        end_date=end_d,
        prev_start_date=prev_start_d,
        prev_end_date=prev_end_d,
        start_utc=start_local.astimezone(timezone.utc),
        end_utc=end_local_excl.astimezone(timezone.utc),
        prev_start_utc=prev_start_local.astimezone(timezone.utc),
        prev_end_utc=prev_end_local_excl.astimezone(timezone.utc),
        span_days=span_days,
        department_id=dept_id,
        department_name=dept_name,
        category=cat_enum,
        severity=sev_enum,
        status_filter=status_enum,
    )


def _to_filters_meta(institution: Institution, w: ResolvedWindow) -> AnalyticsFiltersMeta:
    return AnalyticsFiltersMeta(
        date_range=w.date_range,
        date_from=w.start_date.isoformat(),
        date_to=w.end_date.isoformat(),
        previous_date_from=w.prev_start_date.isoformat(),
        previous_date_to=w.prev_end_date.isoformat(),
        timezone=w.tz_name,
        granularity=w.granularity,
        department_id=w.department_id,
        department_name=w.department_name,
        category=w.category.value if w.category else None,
        severity=w.severity.value if w.severity else None,
        status=w.status_filter.value if w.status_filter else None,
        institution_name=institution.name,
        is_demo=bool(institution.is_demo),
    )


def _incident_non_date_clauses(institution_id: str, w: ResolvedWindow) -> list[Any]:
    clauses: list[Any] = [Incident.institution_id == institution_id]
    if w.department_id is not None:
        clauses.append(Incident.department_id == w.department_id)
    if w.category is not None:
        clauses.append(Incident.type == w.category)
    if w.severity is not None:
        clauses.append(Incident.severity == w.severity)
    if w.status_filter is not None:
        clauses.append(Incident.status == w.status_filter)
    return clauses


def _incident_query_string(w: ResolvedWindow, *, extra: dict[str, str] | None = None) -> str:
    params: list[tuple[str, str]] = [
        ("date_from", f"{w.start_date.isoformat()}T00:00:00"),
        ("date_to", f"{w.end_date.isoformat()}T23:59:59"),
    ]
    if w.department_id:
        params.append(("department_id", w.department_id))
    if w.category:
        params.append(("type", w.category.value))
    if w.severity:
        params.append(("severity", w.severity.value))
    if w.status_filter:
        params.append(("status", w.status_filter.value))
    if extra:
        existing_keys = {k for k, _ in params}
        for k, v in extra.items():
            if k in existing_keys:
                params = [(pk, pv) for pk, pv in params if pk != k]
            params.append((k, v))
    qs = "&".join(f"{k}={v}" for k, v in params)
    return f"/app/incidents?{qs}" if qs else "/app/incidents"


def _compute_period_comparison(
    current: int | float,
    previous: int | float,
) -> tuple[int | float, float | None, str, str]:
    diff = current - previous
    if isinstance(current, float) or isinstance(previous, float):
        diff = round(float(diff), 1)
    if previous <= 0:
        return diff, None, "no_previous_data", "No previous data"
    pct = round(((current - previous) / previous) * 100.0, 1)
    sign = "+" if pct > 0 else ""
    return diff, pct, "compared", f"{sign}{pct}% vs prior period"


def _bucket_start_for_date(d: date, granularity: TrendGranularity) -> date:
    if granularity == "day":
        return d
    if granularity == "week":
        return d - timedelta(days=d.weekday())
    return date(d.year, d.month, 1)


def _next_bucket_start(d: date, granularity: TrendGranularity) -> date:
    if granularity == "day":
        return d + timedelta(days=1)
    if granularity == "week":
        return d + timedelta(days=7)
    if d.month == 12:
        return date(d.year + 1, 1, 1)
    return date(d.year, d.month + 1, 1)


def _bucket_label(start_d: date, granularity: TrendGranularity) -> str:
    if granularity == "day":
        return start_d.strftime("%b %d")
    if granularity == "week":
        return f"Wk {start_d.strftime('%b %d')}"
    return start_d.strftime("%b %Y")


def _build_trend_analysis(
    db: Session,
    *,
    institution_id: str,
    filters_meta: AnalyticsFiltersMeta,
    w: ResolvedWindow,
) -> TrendAnalysisResponse:
    """Build synchronized daily/weekly/monthly series with zero-filled buckets and previous-period alignment."""
    non_date = _incident_non_date_clauses(institution_id, w)
    created_rows = db.execute(
        select(Incident.created_at, Incident.severity).where(
            *non_date,
            Incident.created_at >= w.prev_start_utc,
            Incident.created_at < w.end_utc,
        )
    ).all()
    resolved_rows = db.execute(
        select(Incident.resolved_at).where(
            *non_date,
            Incident.resolved_at.is_not(None),
            Incident.resolved_at >= w.start_utc,
            Incident.resolved_at < w.end_utc,
        )
    ).all()
    return _compute_trend_analysis_from_rows(
        created_rows=created_rows,
        resolved_rows=[r[0] for r in resolved_rows],
        filters_meta=filters_meta,
        w=w,
    )


def _compute_trend_analysis_from_rows(
    *,
    created_rows: Sequence[tuple[datetime | None, IncidentSeverity]],
    resolved_rows: Sequence[datetime | None],
    filters_meta: AnalyticsFiltersMeta,
    w: ResolvedWindow,
) -> TrendAnalysisResponse:
    """Pure computation helper building non-cumulative zero-filled trends from projected rows."""

    buckets: list[tuple[date, date]] = []
    cursor = _bucket_start_for_date(w.start_date, w.granularity)
    end_bucket_start = _bucket_start_for_date(w.end_date, w.granularity)
    while cursor <= end_bucket_start:
        nxt = _next_bucket_start(cursor, w.granularity) - timedelta(days=1)
        buckets.append((max(cursor, w.start_date), min(nxt, w.end_date)))
        cursor = _next_bucket_start(cursor, w.granularity)

    bucket_starts = [b_start for b_start, _ in buckets]
    reported_map: Counter[date] = Counter()
    high_map: Counter[date] = Counter()
    resolved_map: Counter[date] = Counter()
    prev_day_counts: Counter[int] = Counter()

    for created_at, sev in created_rows:
        if created_at is None:
            continue
        local_dt = ensure_utc(created_at).astimezone(w.tz)
        local_d = local_dt.date()
        if w.start_date <= local_d <= w.end_date:
            b_key = _bucket_start_for_date(local_d, w.granularity)
            b_key = max(b_key, w.start_date)
            # Snap into exact displayed bucket index start
            snap_key = _bucket_start_for_date(local_d, w.granularity)
            matched_idx = next(
                (i for i, (bs, be) in enumerate(buckets) if bs <= local_d <= be),
                None,
            )
            if matched_idx is not None:
                key_d = bucket_starts[matched_idx]
                reported_map[key_d] += 1
                if sev in (IncidentSeverity.HIGH, IncidentSeverity.CRITICAL):
                    high_map[key_d] += 1
                del snap_key
                del b_key
        elif w.prev_start_date <= local_d <= w.prev_end_date:
            day_offset = (local_d - w.prev_start_date).days
            prev_day_counts[day_offset] += 1

    for res_at in resolved_rows:
        if res_at is None:
            continue
        local_d = ensure_utc(res_at).astimezone(w.tz).date()
        if w.start_date <= local_d <= w.end_date:
            matched_idx = next(
                (i for i, (bs, be) in enumerate(buckets) if bs <= local_d <= be),
                None,
            )
            if matched_idx is not None:
                resolved_map[bucket_starts[matched_idx]] += 1

    points: list[TrendBucketPoint] = []
    for bs, be in buckets:
        start_offset = (bs - w.start_date).days
        end_offset = (be - w.start_date).days
        prev_cnt = sum(prev_day_counts.get(off, 0) for off in range(start_offset, end_offset + 1))
        points.append(
            TrendBucketPoint(
                bucket_key=bs.isoformat(),
                label=_bucket_label(bs, w.granularity),
                start_date=bs.isoformat(),
                end_date=be.isoformat(),
                reported=reported_map.get(bs, 0),
                resolved=resolved_map.get(bs, 0),
                high_priority=high_map.get(bs, 0),
                previous_reported=prev_cnt,
            )
        )

    total_reported = sum(p.reported for p in points)
    total_resolved = sum(p.resolved for p in points)
    total_high = sum(p.high_priority for p in points)
    total_prev = sum(p.previous_reported or 0 for p in points)

    return TrendAnalysisResponse(
        filters=filters_meta,
        points=points,
        totals={
            "reported": total_reported,
            "resolved": total_resolved,
            "high_priority": total_high,
            "previous_reported": total_prev,
        },
        empty=(total_reported == 0 and total_resolved == 0 and total_prev == 0),
    )


def _format_attention_label(
    score: int,
) -> str:
    if score >= 75:
        return "Priority review"
    if score >= 50:
        return "High attention"
    if score >= 25:
        return "Moderate attention"
    return "Low attention"


def _build_department_analytics(
    db: Session,
    *,
    institution_id: str,
    filters_meta: AnalyticsFiltersMeta,
    w: ResolvedWindow,
    campaign_data: CampaignAnalyticsResponse,
    graph_campaigns_raw: list[Any],
    preloaded_depts: Sequence[Department] | None = None,
    preloaded_pop_counts: dict[str, int] | None = None,
    preloaded_inc_rows: Sequence[tuple[str | None, IncidentSeverity, IncidentStatus, datetime | None]] | None = None,
    preloaded_inv_rows: Sequence[tuple[Any, InvestigationPriority, InvestigationReviewStatus, bool]] | None = None,
) -> DepartmentRiskResponse:
    """Compute transparent, population-aware Security Attention Scores per department."""
    if preloaded_depts is not None:
        dept_rows = list(preloaded_depts)
    else:
        dept_rows = list(
            db.scalars(
                select(Department)
                .where(Department.institution_id == institution_id)
                .order_by(Department.name.asc())
            ).all()
        )

    if preloaded_pop_counts is not None:
        pop_counts = preloaded_pop_counts
    else:
        pop_counts = {}
        for d_id, cnt in db.execute(
            select(User.department_id, func.count(User.id))
            .where(
                User.institution_id == institution_id,
                User.status == AccountStatus.ACTIVE,
                User.erased_at.is_(None),
                User.role.in_([UserRole.STUDENT, UserRole.FACULTY]),
                User.department_id.is_not(None),
            )
            .group_by(User.department_id)
        ).all():
            if d_id:
                pop_counts[d_id] = int(cnt)

    if preloaded_inc_rows is not None:
        inc_rows = preloaded_inc_rows
    else:
        non_date = _incident_non_date_clauses(institution_id, w)
        inc_rows = db.execute(
            select(
                Incident.department_id,
                Incident.severity,
                Incident.status,
                Incident.created_at,
            ).where(*non_date)
        ).all()

    period_reports: Counter[str] = Counter()
    prev_reports: Counter[str] = Counter()
    open_counts: Counter[str] = Counter()
    open_high_counts: Counter[str] = Counter()
    open_crit_counts: Counter[str] = Counter()
    resolved_period_total: Counter[str] = Counter()
    open_gt7: Counter[str] = Counter()
    open_4to7: Counter[str] = Counter()
    open_le3: Counter[str] = Counter()
    unassigned_period = 0

    for d_id, sev, st, created_at in inc_rows:
        if created_at is None:
            continue
        c_utc = ensure_utc(created_at)
        in_current = w.start_utc <= c_utc < w.end_utc
        in_prev = w.prev_start_utc <= c_utc < w.prev_end_utc
        if d_id is None:
            if in_current:
                unassigned_period += 1
            continue
        if in_current:
            period_reports[d_id] += 1
            if st in RESOLVED_STATUSES:
                resolved_period_total[d_id] += 1
        elif in_prev:
            prev_reports[d_id] += 1

        if st in OPEN_STATUSES:
            open_counts[d_id] += 1
            if sev == IncidentSeverity.CRITICAL:
                open_crit_counts[d_id] += 1
            elif sev == IncidentSeverity.HIGH:
                open_high_counts[d_id] += 1
            age_hours = max(0.0, (w.now_utc - c_utc).total_seconds() / 3600.0)
            if age_hours > 168.0:
                open_gt7[d_id] += 1
            elif age_hours > 72.0:
                open_4to7[d_id] += 1
            else:
                open_le3[d_id] += 1

    # Map deduplicated campaigns and indicators from existing ThreatGraph output (no double counting).
    dept_campaigns: dict[str, set[str]] = defaultdict(set)
    dept_indicators: dict[str, set[str]] = defaultdict(set)
    for camp in graph_campaigns_raw:
        for d_name in getattr(camp, "affected_departments", []) or []:
            dept_campaigns[d_name].add(camp.id)
            for ind in getattr(camp, "shared_indicators", []) or []:
                dept_indicators[d_name].add(str(ind))

    # Map active/outdated M5 investigation priority per department name.
    dept_inv_priority: dict[str, int] = defaultdict(int)
    if preloaded_inv_rows is not None:
        inv_rows = preloaded_inv_rows
    else:
        inv_rows = db.execute(
            select(
                Investigation.affected_departments,
                Investigation.priority,
                Investigation.review_status,
                Investigation.is_outdated,
            ).where(Investigation.institution_id == institution_id)
        ).all()
    prio_pts_map = {
        InvestigationPriority.CRITICAL: 12,
        InvestigationPriority.HIGH: 8,
        InvestigationPriority.MEDIUM: 4,
        InvestigationPriority.LOW: 0,
    }
    for aff_depts, prio, rev_status, is_outdated in inv_rows:
        if rev_status != InvestigationReviewStatus.ACTIVE and not is_outdated:
            continue
        pts = prio_pts_map.get(prio, 0)
        for d_name in aff_depts or []:
            if pts > dept_inv_priority[d_name]:
                dept_inv_priority[d_name] = pts

    items: list[DepartmentAttentionItem] = []
    for dept in dept_rows:
        if w.department_id and dept.id != w.department_id:
            continue
        d_id = dept.id
        rep_cnt = period_reports.get(d_id, 0)
        prev_cnt = prev_reports.get(d_id, 0)
        op_cnt = open_counts.get(d_id, 0)
        op_crit = open_crit_counts.get(d_id, 0)
        op_high = open_high_counts.get(d_id, 0)
        res_cnt = resolved_period_total.get(d_id, 0)
        res_rate = round((res_cnt / rep_cnt) * 100.0, 1) if rep_cnt > 0 else None

        trend_delta, trend_pct, _status, trend_label = _compute_period_comparison(
            rep_cnt, prev_cnt
        )

        # Factor 1: Open high & critical backlog (0..32)
        f_backlog = min(32, op_crit * 10 + op_high * 6)
        # Factor 2: Unresolved aging (0..24)
        age_raw = round(open_gt7.get(d_id, 0) * 6 + open_4to7.get(d_id, 0) * 4 + open_le3.get(d_id, 0) * 1.5)
        f_aging = min(24, int(age_raw))
        # Factor 3: Deduplicated campaigns + shared indicators (0..20)
        uniq_camp = len(dept_campaigns.get(dept.name, set()))
        uniq_ind = len(dept_indicators.get(dept.name, set()))
        f_campaign = min(20, uniq_camp * 8 + min(12, uniq_ind * 4))
        # Factor 4: Active M5 investigation priority (0..12)
        f_inv = min(12, dept_inv_priority.get(dept.name, 0))
        # Factor 5: Population-adjusted vs report-based pressure (0..12)
        raw_pop = pop_counts.get(d_id, 0)
        if raw_pop >= PRIVACY_SMALL_GROUP_THRESHOLD:
            pop_basis = "population_adjusted"
            visible_pop: int | None = raw_pop
            per_100 = (rep_cnt / raw_pop) * 100.0
            growth_bonus = 2 if (prev_cnt >= 1 and rep_cnt >= prev_cnt + 2 and (rep_cnt / prev_cnt) >= 1.5) else 0
            f_pressure = min(12, round(min(per_100, 24.0) * 0.5) + growth_bonus)
            pop_note = (
                f"Normalized against {raw_pop} active student/faculty members "
                f"({per_100:.1f} period reports per 100 members)."
            )
        else:
            pop_basis = "report_based"
            visible_pop = None
            f_pressure = min(12, rep_cnt * 3)
            pop_note = (
                "Report-based indicator only (department roster < 5 active members or "
                "unpopulated; exact count omitted to avoid small-group re-identification)."
            )

        raw_score = f_backlog + f_aging + f_campaign + f_inv + f_pressure
        capped_healthy = False
        if (
            op_crit + op_high == 0
            and res_rate is not None
            and res_rate >= 80.0
            and uniq_camp == 0
            and raw_score > 35
        ):
            raw_score = 35
            capped_healthy = True

        attention_score = max(0, min(100, int(raw_score)))
        attention_label = _format_attention_label(attention_score)

        factors = [
            AttentionFactor(
                code="OPEN_HIGH_CRITICAL",
                label="Open high & critical backlog",
                points=f_backlog,
                max_points=32,
                detail=f"{plural_count(op_crit, 'critical case')} and {plural_count(op_high, 'high unresolved case')}.",
            ),
            AttentionFactor(
                code="UNRESOLVED_AGING",
                label="Unresolved aging backlog",
                points=f_aging,
                max_points=24,
                detail=(
                    f"{open_gt7.get(d_id, 0)} open >7d, "
                    f"{open_4to7.get(d_id, 0)} open 4-7d, "
                    f"{open_le3.get(d_id, 0)} open <=3d."
                ),
            ),
            AttentionFactor(
                code="CORRELATED_CAMPAIGNS",
                label="Campaign & shared indicator involvement",
                points=f_campaign,
                max_points=20,
                detail=f"{plural_count(uniq_camp, 'potential campaign')}, {plural_count(uniq_ind, 'shared indicator')}.",
            ),
            AttentionFactor(
                code="ACTIVE_INVESTIGATIONS",
                label="Investigation priority level",
                points=f_inv,
                max_points=12,
                detail="Max priority weight across linked active/outdated M5 briefs.",
            ),
            AttentionFactor(
                code="ACTIVITY_PRESSURE",
                label="Submission rate & trend pressure",
                points=f_pressure,
                max_points=12,
                detail=(
                    f"{pop_note} Guard cap applied for high resolution rate."
                    if capped_healthy
                    else pop_note
                ),
            ),
        ]

        items.append(
            DepartmentAttentionItem(
                department_id=d_id,
                department_name=dept.name,
                attention_score=attention_score,
                attention_label=attention_label,  # type: ignore[arg-type]
                report_count=rep_cnt,
                open_count=op_cnt,
                open_high_critical_count=op_crit + op_high,
                resolved_count=res_cnt,
                resolution_rate=res_rate,
                previous_period_reports=prev_cnt,
                trend_delta=int(trend_delta),
                trend_pct=trend_pct,
                trend_label=trend_label,
                active_member_count=visible_pop,
                population_basis=pop_basis,  # type: ignore[arg-type]
                population_note=pop_note,
                contributing_factors=factors,
            )
        )

    items.sort(
        key=lambda x: (-x.attention_score, -x.open_high_critical_count, -x.report_count, x.department_name)
    )

    return DepartmentRiskResponse(
        filters=filters_meta,
        departments=items,
        unassigned_incidents_count=unassigned_period,
        scoring_methodology=(
            "Heuristic Security Attention Score (0-100) combining unresolved severity backlog (32 pts), "
            "open aging (24 pts), deduplicated M4 campaign/indicator spread (20 pts), M5 investigation "
            "priority (12 pts), and population-normalized report pressure (12 pts)."
        ),
        scoring_weights=SCORING_WEIGHTS_DOC,
        privacy_suppression_threshold=PRIVACY_SMALL_GROUP_THRESHOLD,
        limitations=(
            "This heuristic indicator guides triage review priority only. It is NOT a scientifically "
            "validated probability of cyberattack, does not measure unsubmitted incidents, and never "
            "ranks individual students or staff."
        ),
    )


def _to_slices(
    counts: dict[str, int],
    total: int,
    labels: dict[str, str],
    order: Sequence[str],
    param_name: str,
) -> list[DistributionSlice]:
    slices: list[DistributionSlice] = []
    for k in order:
        cnt = counts.get(k, 0)
        pct = round((cnt / total) * 100.0, 1) if total > 0 else 0.0
        slices.append(
            DistributionSlice(
                key=k,
                label=labels.get(k, k.replace("_", " ").title()),
                count=cnt,
                percentage=pct,
                filter_param=f"{param_name}={k}",
            )
        )
    return slices


def _compute_distribution_from_rows(
    period_rows: Sequence[tuple[IncidentType, IncidentSeverity, IncidentStatus, str | None]],
    *,
    filters_meta: AnalyticsFiltersMeta,
) -> DistributionAnalyticsResponse:
    """Compute incident distributions in memory from projected period incident tuples."""
    type_counts: dict[str, int] = {}
    sev_counts: dict[str, int] = {}
    status_counts: dict[str, int] = {}
    ai_cat_counts: dict[str, int] = {}

    for row_type, row_sev, row_status, row_cat in period_rows:
        t_val = row_type.value
        type_counts[t_val] = type_counts.get(t_val, 0) + 1
        s_val = row_sev.value
        sev_counts[s_val] = sev_counts.get(s_val, 0) + 1
        st_val = row_status.value
        status_counts[st_val] = status_counts.get(st_val, 0) + 1
        cat_key = row_cat if row_cat in ("scam_phishing", "threat_harassment", "none") else "unclassified"
        ai_cat_counts[cat_key] = ai_cat_counts.get(cat_key, 0) + 1

    total = len(period_rows)
    return DistributionAnalyticsResponse(
        filters=filters_meta,
        total_matching=total,
        by_type=_to_slices(
            type_counts,
            total,
            TYPE_LABELS,
            ("phishing", "suspicious_login", "malware", "data_exposure", "other"),
            "type",
        ),
        by_severity=_to_slices(
            sev_counts,
            total,
            SEVERITY_LABELS,
            ("critical", "high", "medium", "low"),
            "severity",
        ),
        by_status=_to_slices(
            status_counts,
            total,
            STATUS_LABELS,
            ("new", "under_review", "investigating", "resolved", "closed"),
            "status",
        ),
        by_analysis_category=_to_slices(
            ai_cat_counts,
            total,
            ANALYSIS_CATEGORY_LABELS,
            ("scam_phishing", "threat_harassment", "none", "unclassified"),
            "category",
        ),
        source_distribution_available=False,
        source_distribution_note=(
            "Submission channel metadata (e.g., email vs SMS vs chat) is intentionally not collected "
            "on incident intake forms to preserve report minimization; only actual recorded categories "
            "are shown above."
        ),
    )


def _build_distribution(
    db: Session,
    *,
    institution_id: str,
    filters_meta: AnalyticsFiltersMeta,
    w: ResolvedWindow,
) -> DistributionAnalyticsResponse:
    clauses = [
        *_incident_non_date_clauses(institution_id, w),
        Incident.created_at >= w.start_utc,
        Incident.created_at < w.end_utc,
    ]
    rows = db.execute(
        select(
            Incident.type,
            Incident.severity,
            Incident.status,
            Incident.category,
        ).where(*clauses)
    ).all()
    return _compute_distribution_from_rows(rows, filters_meta=filters_meta)


def _build_heatmap(
    created_timestamps: Sequence[datetime],
    *,
    filters_meta: AnalyticsFiltersMeta,
    w: ResolvedWindow,
) -> HeatmapResponse:
    """Compute exact 7x24 submission-time matrix converted into the selected IANA timezone."""
    grid: Counter[tuple[int, int]] = Counter()
    total = 0
    for ts in created_timestamps:
        local_dt = ensure_utc(ts).astimezone(w.tz)
        local_d = local_dt.date()
        if w.start_date <= local_d <= w.end_date:
            grid[(local_dt.weekday(), local_dt.hour)] += 1
            total += 1

    max_cnt = max(grid.values(), default=0)
    cells: list[HeatmapCell] = []
    peak: PeakActivityPeriod | None = None

    for wd in range(7):
        wd_label = WEEKDAY_NAMES[wd]
        for hr in range(24):
            cnt = grid.get((wd, hr), 0)
            pct = round((cnt / total) * 100.0, 1) if total > 0 else 0.0
            hr_label = f"{hr:02d}:00"
            cells.append(
                HeatmapCell(
                    weekday=wd,
                    weekday_label=wd_label,
                    hour=hr,
                    hour_label=hr_label,
                    count=cnt,
                    percentage=pct,
                )
            )
            if cnt > 0 and (peak is None or cnt > peak.count):
                peak = PeakActivityPeriod(
                    weekday=wd,
                    weekday_label=wd_label,
                    hour=hr,
                    hour_label=hr_label,
                    count=cnt,
                )

    return HeatmapResponse(
        filters=filters_meta,
        timezone=w.tz_name,
        total_reports=total,
        max_count=max_cnt,
        peak_period=peak,
        cells=cells,
        disclaimer=(
            f"Shows when campus users submitted reports in {w.tz_name}, not necessarily "
            "when an underlying phishing email or event occurred."
        ),
    )


def _chunked_ids(items: list[str], chunk_size: int = 400) -> list[list[str]]:
    return [items[i : i + chunk_size] for i in range(0, len(items), chunk_size)]


def _build_response_times(
    db: Session,
    *,
    institution_id: str,
    filters_meta: AnalyticsFiltersMeta,
    w: ResolvedWindow,
    preloaded_period_rows: Sequence[
        tuple[str, datetime | None, datetime | None, IncidentStatus, IncidentSeverity, str | None]
    ] | None = None,
    preloaded_open_rows: Sequence[tuple[datetime | None, IncidentSeverity]] | None = None,
) -> ResponseTimesResponse:
    """Calculate median triage/investigation/resolution durations & open backlog aging."""
    non_date = _incident_non_date_clauses(institution_id, w)

    if preloaded_period_rows is not None:
        period_inc_rows = preloaded_period_rows
    else:
        period_inc_rows = db.execute(
            select(
                Incident.id,
                Incident.created_at,
                Incident.resolved_at,
                Incident.status,
                Incident.severity,
                Incident.reporter_id,
            ).where(
                *non_date,
                Incident.created_at >= w.start_utc,
                Incident.created_at < w.end_utc,
            )
        ).all()

    events_by_inc: dict[str, list[tuple[IncidentEventType, str | None, str | None, str | None, datetime]]] = defaultdict(list)
    notes_by_inc: dict[str, list[tuple[str, datetime]]] = defaultdict(list)

    if period_inc_rows:
        period_inc_subq = select(Incident.id).where(
            *non_date,
            Incident.created_at >= w.start_utc,
            Incident.created_at < w.end_utc,
        )
        for i_id, ev_type, _fv, tv, actor_id, ev_at in db.execute(
            select(
                IncidentEvent.incident_id,
                IncidentEvent.event_type,
                IncidentEvent.from_value,
                IncidentEvent.to_value,
                IncidentEvent.actor_id,
                IncidentEvent.created_at,
            ).where(
                IncidentEvent.institution_id == institution_id,
                IncidentEvent.incident_id.in_(period_inc_subq),
            )
        ).all():
            if ev_at is not None:
                events_by_inc[i_id].append((ev_type, _fv, tv, actor_id, ensure_utc(ev_at)))

        for i_id, author_id, note_at in db.execute(
            select(
                IncidentNote.incident_id,
                IncidentNote.author_id,
                IncidentNote.created_at,
            ).where(
                IncidentNote.institution_id == institution_id,
                IncidentNote.incident_id.in_(period_inc_subq),
            )
        ).all():
            if note_at is not None:
                notes_by_inc[i_id].append((author_id, ensure_utc(note_at)))

    first_review_hours: list[float] = []
    investigating_hours: list[float] = []
    resolution_hours: list[float] = []
    resolved_period_cnt = 0
    reopened_cnt = 0
    skipped_invalid = 0

    for i_id, created_at, resolved_at, st, _sev, reporter_id in period_inc_rows:
        if created_at is None:
            skipped_invalid += 1
            continue
        c_utc = ensure_utc(created_at)

        if st in RESOLVED_STATUSES:
            resolved_period_cnt += 1
        if resolved_at is not None:
            r_utc = ensure_utc(resolved_at)
            delta_res = (r_utc - c_utc).total_seconds() / 3600.0
            if delta_res >= 0.0:
                resolution_hours.append(delta_res)
            else:
                skipped_invalid += 1

        ev_list = events_by_inc.get(i_id, [])
        if any(ev_type == IncidentEventType.REOPENED for ev_type, *_rest in ev_list):
            reopened_cnt += 1

        review_candidates: list[datetime] = []
        inv_candidates: list[datetime] = []

        for ev_type, _fv, tv, actor_id, ev_at in ev_list:
            if ev_at < c_utc:
                continue
            if (
                ev_type in (
                    IncidentEventType.ASSIGNED,
                    IncidentEventType.STATUS_CHANGED,
                    IncidentEventType.RESOLVED,
                    IncidentEventType.NOTE_ADDED,
                )
                and actor_id is not None
                and actor_id != reporter_id
            ):
                review_candidates.append(ev_at)
            elif (
                ev_type == IncidentEventType.SEVERITY_CHANGED
                and actor_id is not None
                and actor_id != reporter_id
                and (ev_at - c_utc).total_seconds() >= 5.0
            ):
                review_candidates.append(ev_at)

            if (
                ev_type in (IncidentEventType.STATUS_CHANGED, IncidentEventType.REOPENED)
                and tv == IncidentStatus.INVESTIGATING.value
            ):
                inv_candidates.append(ev_at)

        for author_id, note_at in notes_by_inc.get(i_id, []):
            if note_at >= c_utc and author_id != reporter_id:
                review_candidates.append(note_at)

        if review_candidates:
            first_rev = min(review_candidates)
            first_review_hours.append((first_rev - c_utc).total_seconds() / 3600.0)
        if inv_candidates:
            first_inv = min(inv_candidates)
            investigating_hours.append((first_inv - c_utc).total_seconds() / 3600.0)

    total_period = len(period_inc_rows)
    res_rate = (
        round((resolved_period_cnt / total_period) * 100.0, 1) if total_period > 0 else None
    )

    if preloaded_open_rows is not None:
        open_rows = preloaded_open_rows
    else:
        open_rows = db.execute(
            select(Incident.created_at, Incident.severity).where(
                *non_date,
                Incident.status.in_(OPEN_STATUSES),
            )
        ).all()
    open_ages: list[float] = []
    outstanding_high_prio = 0
    b_lt24 = 0
    b_1to3 = 0
    b_4to7 = 0
    b_gt7 = 0

    for created_at, sev in open_rows:
        if created_at is None:
            continue
        age_h = max(0.0, (w.now_utc - ensure_utc(created_at)).total_seconds() / 3600.0)
        open_ages.append(age_h)
        if sev in (IncidentSeverity.HIGH, IncidentSeverity.CRITICAL):
            outstanding_high_prio += 1
        if age_h < 24.0:
            b_lt24 += 1
        elif age_h <= 72.0:
            b_1to3 += 1
        elif age_h <= 168.0:
            b_4to7 += 1
        else:
            b_gt7 += 1

    open_total = len(open_ages)
    buckets = [
        AgingBucket(
            key="lt_24h",
            label="Less than 24 hours",
            count=b_lt24,
            percentage=round((b_lt24 / open_total) * 100.0, 1) if open_total else 0.0,
        ),
        AgingBucket(
            key="d1_to_3",
            label="1 to 3 days",
            count=b_1to3,
            percentage=round((b_1to3 / open_total) * 100.0, 1) if open_total else 0.0,
        ),
        AgingBucket(
            key="d4_to_7",
            label="4 to 7 days",
            count=b_4to7,
            percentage=round((b_4to7 / open_total) * 100.0, 1) if open_total else 0.0,
        ),
        AgingBucket(
            key="gt_7d",
            label="More than 7 days",
            count=b_gt7,
            percentage=round((b_gt7 / open_total) * 100.0, 1) if open_total else 0.0,
        ),
    ]

    return ResponseTimesResponse(
        filters=filters_meta,
        median_time_to_first_review_hours=(
            round(median(first_review_hours), 2) if first_review_hours else None
        ),
        first_review_sample_size=len(first_review_hours),
        median_time_to_investigation_hours=(
            round(median(investigating_hours), 2) if investigating_hours else None
        ),
        investigation_sample_size=len(investigating_hours),
        median_time_to_resolution_hours=(
            round(median(resolution_hours), 2) if resolution_hours else None
        ),
        resolution_sample_size=len(resolution_hours),
        resolution_rate_pct=res_rate,
        resolved_count=resolved_period_cnt,
        total_period_count=total_period,
        unresolved_count=open_total,
        unresolved_median_age_hours=round(median(open_ages), 2) if open_ages else None,
        unresolved_oldest_age_hours=round(max(open_ages), 2) if open_ages else None,
        reopened_count=reopened_cnt,
        reopened_supported=True,
        outstanding_high_priority_count=outstanding_high_prio,
        skipped_invalid_timestamps=skipped_invalid,
        aging_buckets=buckets,
        definitions={
            "first_review": "Median hours from submission to first recorded non-system administrator review, assignment, status advance, or note.",
            "investigation": "Median hours from submission to first transition into 'investigating' status.",
            "resolution": "Median hours from submission to recorded resolution timestamp (excludes unresolved open backlog).",
            "unresolved_age": "Time elapsed since creation for currently open incidents (`new`, `under_review`, `investigating`).",
        },
    )


def _map_graph_time_range(w: ResolvedWindow) -> TimeRangeOption:
    if w.date_range == "today":
        return "24h"
    if w.date_range == "7d":
        return "7d"
    if w.date_range == "30d":
        return "30d"
    if w.date_range == "90d":
        return "90d"
    if w.span_days <= 1:
        return "24h"
    if w.span_days <= 7:
        return "7d"
    if w.span_days <= 30:
        return "30d"
    return "90d"


def _build_campaign_analytics(
    db: Session,
    *,
    institution_id: str,
    filters_meta: AnalyticsFiltersMeta,
    w: ResolvedWindow,
) -> tuple[CampaignAnalyticsResponse, list[Any]]:
    """Integrate M4 Threat Graph results without creating a conflicting engine."""
    graph_range = _map_graph_time_range(w)
    graph = build_threat_graph(
        db,
        institution_id=institution_id,
        time_range=graph_range,
        department_id=w.department_id,
        severity=w.severity,
        status_filter=w.status_filter,
        min_confidence="all",
    )

    campaigns_list = list(graph.campaigns)
    linked_incident_ids: set[str] = set()
    indicator_inc_sets: dict[tuple[str, str], set[str]] = defaultdict(set)
    aff_depts: set[str] = set()

    for edge in graph.edges:
        if edge.type in ("shares_url", "shares_domain", "similar_message"):
            if edge.source.startswith("inc:"):
                linked_incident_ids.add(edge.source[4:])
            if edge.target.startswith("inc:"):
                linked_incident_ids.add(edge.target[4:])
            if edge.type == "shares_domain" and edge.target.startswith("dom:") and edge.source.startswith("inc:"):
                indicator_inc_sets[(edge.target[4:], "domain")].add(edge.source[4:])
            elif edge.type == "shares_url" and edge.target.startswith("dom:") and edge.source.startswith("inc:"):
                indicator_inc_sets[(edge.target[4:], "url_path")].add(edge.source[4:])
            elif edge.type == "similar_message" and edge.target.startswith("pat:") and edge.source.startswith("inc:"):
                pat_label = (edge.explanation or edge.label or edge.target[4:])[:64]
                indicator_inc_sets[(pat_label, "pattern")].add(edge.source[4:])

    sev_order = {"critical": 4, "high": 3, "medium": 2, "low": 1}
    prio_order = {"high": 3, "medium": 2, "low": 1}
    highlights: list[CampaignHighlight] = []
    trend_dates: Counter[str] = Counter()

    campaign_inc_ids: set[str] = set()
    for edge in graph.edges:
        if edge.type == "associated_with_campaign":
            if edge.source.startswith("inc:"):
                campaign_inc_ids.add(edge.source[4:])
            elif edge.target.startswith("inc:"):
                campaign_inc_ids.add(edge.target[4:])
    linked_incident_ids.update(campaign_inc_ids)

    for node in graph.nodes:
        if node.type == "incident" and node.incident is not None:
            raw_id = node.incident.id
            if raw_id in campaign_inc_ids:
                d_str = ensure_utc(node.incident.created_at).astimezone(w.tz).date().isoformat()
                trend_dates[d_str] += 1

    # Inspect CampaignDetail rows directly using canonical threat_graph schema fields
    for camp in campaigns_list:
        for d in camp.affected_departments:
            aff_depts.add(d)
        for ind in camp.shared_indicators:
            clean_ind = str(ind)
            if clean_ind.lower().startswith("domain:"):
                key_t = (clean_ind.split(":", 1)[1].strip(), "domain")
            elif clean_ind.lower().startswith("url:"):
                key_t = (clean_ind.split(":", 1)[1].strip(), "url_path")
            else:
                key_t = (clean_ind[:64], "pattern")
            if len(indicator_inc_sets[key_t]) < camp.incident_count:
                indicator_inc_sets[key_t].update(f"{camp.id}:{i}" for i in range(camp.incident_count))

        max_sev = "medium"
        if camp.related_incidents:
            best_rel = max(
                camp.related_incidents,
                key=lambda r: sev_order.get(r.severity.value, 0),
            )
            max_sev = best_rel.severity.value

        highlights.append(
            CampaignHighlight(
                campaign_id=camp.id,
                label=camp.title,
                incident_count=camp.incident_count,
                departments_affected=list(camp.affected_departments),
                max_severity=max_sev,
                confidence=str(camp.investigation_priority),
                status_summary=camp.evidence_summary,
            )
        )

    highlights.sort(
        key=lambda c: (
            -sev_order.get(c.max_severity, 0),
            -prio_order.get(c.confidence, 0),
            -c.incident_count,
        )
    )

    top_indicators = [
        CampaignIndicatorCount(
            indicator=ind_str,
            kind=ind_kind,  # type: ignore[arg-type]
            incident_count=len(inc_set),
        )
        for (ind_str, ind_kind), inc_set in sorted(
            indicator_inc_sets.items(),
            key=lambda kv: (-len(kv[1]), kv[0][0]),
        )[:6]
    ]

    campaign_trend = [
        CampaignTrendPoint(date=d, linked_incidents=cnt)
        for d, cnt in sorted(trend_dates.items())
    ]

    limitations = (
        f"Threat Graph correlates up to {MAX_CANDIDATE_INCIDENTS} most recent matching incidents within a {graph_range} window. "
        "Sanitized hostnames are rendered strictly as non-clickable text and never imply confirmed attacker attribution."
    )
    if graph.truncated and graph.summary.truncated_reasons:
        limitations = f"Bounded graph warning: {' '.join(graph.summary.truncated_reasons)} {limitations}"

    return (
        CampaignAnalyticsResponse(
            filters=filters_meta,
            graph_time_range=graph_range,
            potential_campaigns_count=len(highlights),
            linked_incidents_count=len(linked_incident_ids),
            top_shared_indicators=top_indicators,
            affected_departments=sorted(aff_depts),
            highest_priority_campaign=highlights[0] if highlights else None,
            campaigns=highlights[:8],
            campaign_trend=campaign_trend,
            truncated=bool(graph.truncated),
            truncated_reasons=list(graph.summary.truncated_reasons),
            total_matching_incidents=int(graph.total_matching_incidents),
            candidate_cap=MAX_CANDIDATE_INCIDENTS,
            limitations=limitations,
        ),
        campaigns_list,
    )


def _compute_investigation_analytics_from_rows(
    *,
    inv_rows: Sequence[tuple[InvestigationPriority, InvestigationReviewStatus, bool, datetime | None]],
    rec_rows: Sequence[tuple[RecommendationStatus, datetime | None, datetime | None]],
    filters_meta: AnalyticsFiltersMeta,
    w: ResolvedWindow,
) -> InvestigationAnalyticsResponse:
    """Compute M5 investigation & approval governance metrics from two compact table projections."""
    inv_created_period = 0
    inv_created_previous = 0
    by_priority = {p.value: 0 for p in InvestigationPriority}
    inv_total = 0
    active_inv = 0
    outdated_inv = 0

    for prio, rev_status, is_outdated, created_at in inv_rows:
        inv_total += 1
        by_priority[prio.value] = by_priority.get(prio.value, 0) + 1
        if rev_status == InvestigationReviewStatus.ACTIVE:
            active_inv += 1
        if is_outdated:
            outdated_inv += 1
        if created_at is not None:
            c_utc = ensure_utc(created_at)
            if w.start_utc <= c_utc < w.end_utc:
                inv_created_period += 1
            elif w.prev_start_utc <= c_utc < w.prev_end_utc:
                inv_created_previous += 1

    recs_by_status = {s.value: 0 for s in RecommendationStatus}
    review_hours: list[float] = []
    for st, sub_at, dec_at in rec_rows:
        recs_by_status[st.value] = recs_by_status.get(st.value, 0) + 1
        if sub_at is not None and dec_at is not None:
            delta_h = (ensure_utc(dec_at) - ensure_utc(sub_at)).total_seconds() / 3600.0
            if delta_h >= 0.0:
                review_hours.append(delta_h)
    del inv_created_previous  # computed below where needed in overview

    pending_cnt = recs_by_status[RecommendationStatus.PENDING.value]
    approved_cnt = recs_by_status[RecommendationStatus.APPROVED.value]
    rejected_cnt = recs_by_status[RecommendationStatus.REJECTED.value]
    rev_req_cnt = recs_by_status[RecommendationStatus.REVISION_REQUESTED.value]
    draft_cnt = recs_by_status[RecommendationStatus.DRAFT.value]

    recs_total = pending_cnt + approved_cnt + rejected_cnt + rev_req_cnt + draft_cnt
    submitted_or_decided = pending_cnt + approved_cnt + rejected_cnt + rev_req_cnt
    decided_total = approved_cnt + rejected_cnt + rev_req_cnt

    funnel = [
        WorkflowFunnelStep(
            step="Investigations generated",
            count=inv_total,
            note="Total structured M5 briefs created from authorized incidents and campaigns.",
        ),
        WorkflowFunnelStep(
            step="Advisory proposals drafted",
            count=recs_total,
            note="Server-catalogued defensive actions synthesized across investigations.",
        ),
        WorkflowFunnelStep(
            step="Submitted for human review",
            count=submitted_or_decided,
            note="Draft proposals submitted to the Approval Queue.",
        ),
        WorkflowFunnelStep(
            step="Human review completed",
            count=decided_total,
            note="Explicit administrator decisions recorded with rationale.",
        ),
        WorkflowFunnelStep(
            step="Authorized for manual execution",
            count=approved_cnt,
            note="Approved decisions logged; CampusGuard never auto-executes blocks or account actions.",
        ),
    ]

    return InvestigationAnalyticsResponse(
        filters=filters_meta,
        investigations_created_period=inv_created_period,
        investigations_total=inv_total,
        active_investigations=active_inv,
        outdated_investigations=outdated_inv,
        by_priority=by_priority,
        recommendations_by_status=recs_by_status,
        pending_recommendations=pending_cnt,
        approved_recommendations=approved_cnt,
        rejected_recommendations=rejected_cnt,
        revision_requested_recommendations=rev_req_cnt,
        median_review_time_hours=round(median(review_hours), 2) if review_hours else None,
        review_sample_size=len(review_hours),
        workflow_funnel=funnel,
        advisory_disclaimer=(
            "Approved recommendations represent human governance sign-off for manual operational "
            "follow-up; approval neither automates security enforcement nor guarantees attack prevention."
        ),
    )


def _build_investigation_analytics(
    db: Session,
    *,
    institution_id: str,
    filters_meta: AnalyticsFiltersMeta,
    w: ResolvedWindow,
) -> InvestigationAnalyticsResponse:
    """Aggregate M5 investigations, priority distribution, approval queue outcomes & funnel via consolidated queries."""
    inv_rows = db.execute(
        select(
            Investigation.priority,
            Investigation.review_status,
            Investigation.is_outdated,
            Investigation.created_at,
        ).where(Investigation.institution_id == institution_id)
    ).all()
    rec_rows = db.execute(
        select(
            ResponseRecommendation.approval_status,
            ResponseRecommendation.submitted_at,
            ResponseRecommendation.decided_at,
        ).where(ResponseRecommendation.institution_id == institution_id)
    ).all()
    return _compute_investigation_analytics_from_rows(
        inv_rows=inv_rows,
        rec_rows=rec_rows,
        filters_meta=filters_meta,
        w=w,
    )


def _format_duration_words(hours: float | None) -> str:
    if hours is None:
        return "N/A"
    if hours < 1.0:
        return f"{max(1, round(hours * 60))}m"
    if hours < 48.0:
        return f"{hours:.1f}h"
    return f"{hours / 24.0:.1f}d"


class _GeminiAnalyticsPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    summary: str = Field(min_length=20, max_length=700)


def _build_executive_summary(
    *,
    institution: Institution,
    actor: User,
    w: ResolvedWindow,
    overview: OverviewMetricsResponse,
    departments: DepartmentRiskResponse,
    response_times: ResponseTimesResponse,
    campaigns: CampaignAnalyticsResponse,
    investigations: InvestigationAnalyticsResponse,
    use_ai_summary: bool,
) -> ExecutiveSummaryBlock:
    """Generate deterministic evidence-backed executive summary (optional aggregate-only Gemini phrasing)."""
    h = overview.headline_stats
    period_label = (
        f"today ({w.start_date.isoformat()})"
        if w.date_range == "today"
        else f"the selected {w.span_days}-day window ({w.start_date.isoformat()} to {w.end_date.isoformat()})"
    )

    rep_cnt = h.incidents_reported_period
    dept_cnt = h.affected_departments_period
    open_cnt = h.open_incidents
    hi_open = h.high_critical_open
    pend_app = h.pending_approvals

    top_dept = departments.departments[0] if departments.departments else None
    rep_metric = next((m for m in overview.metrics if m.key == "incidents_reported"), None)

    sentences: list[str] = [
        (
            f"During {period_label} ({w.tz_name}), {rep_cnt} incident"
            f"{'' if rep_cnt == 1 else 's'} {'was' if rep_cnt == 1 else 'were'} reported across "
            f"{dept_cnt} department{'' if dept_cnt == 1 else 's'}."
        ),
        (
            f"{open_cnt} incident{'' if open_cnt == 1 else 's'} "
            f"{'remains' if open_cnt == 1 else 'remain'} open right now, "
            f"including {hi_open} high or critical report{'' if hi_open == 1 else 's'}."
        ),
    ]
    if pend_app > 0 or investigations.outdated_investigations > 0:
        sentences.append(
            f"{pend_app} response recommendation{'' if pend_app == 1 else 's'} {'awaits' if pend_app == 1 else 'await'} administrator review"
            + (
                f", and {investigations.outdated_investigations} investigation brief"
                f"{'' if investigations.outdated_investigations == 1 else 's'} need re-review after newer evidence."
                if investigations.outdated_investigations > 0
                else "."
            )
        )
    else:
        sentences.append("No response recommendations are currently pending administrator approval.")

    if top_dept is not None and top_dept.attention_score > 0:
        sentences.append(
            f"{top_dept.department_name} currently records the highest heuristic attention indicator "
            f"({top_dept.attention_score}/100, {top_dept.attention_label})."
        )

    highlights: list[str] = []
    if rep_metric is not None:
        if rep_metric.comparison_status == "compared" and rep_metric.pct_change is not None:
            highlights.append(
                f"Period volume change: {rep_metric.change_label} ({rep_metric.previous_value} prior -> {rep_cnt} current)."
            )
        else:
            highlights.append("Period volume comparison: No previous-period baseline recorded.")
    if response_times.median_time_to_resolution_hours is not None:
        highlights.append(
            f"Completed resolution median: {_format_duration_words(response_times.median_time_to_resolution_hours)} "
            f"(n={response_times.resolution_sample_size}, resolution rate {response_times.resolution_rate_pct}%)."
        )
    else:
        highlights.append("Completed resolution median: N/A (no completed resolutions inside selected period).")

    attention_areas: list[str] = []
    if top_dept is not None and top_dept.attention_score >= 25:
        attention_areas.append(
            f"{top_dept.department_name} ({top_dept.attention_label}, {top_dept.open_high_critical_count} open high/critical)"
        )
    if campaigns.highest_priority_campaign is not None:
        attention_areas.append(
            f"{campaigns.highest_priority_campaign.label} ({campaigns.highest_priority_campaign.incident_count} linked reports)"
        )
    if response_times.outstanding_high_priority_count > 0:
        attention_areas.append(
            f"{plural_count(response_times.outstanding_high_priority_count, 'unresolved high/critical report')}"
        )

    limitations = [
        f"Timestamps follow configured reporting timezone ({w.tz_name}) and reflect submission time rather than verified attacker event time.",
        f"Potential campaigns reflect up to {MAX_CANDIDATE_INCIDENTS} recent incidents in bounded correlation windows.",
        "Department attention scores prioritize triage focus only and never imply verified probability of breach.",
    ]
    if institution.is_demo:
        limitations.insert(0, "Synthetic judge demonstration data — not real institutional telemetry.")

    summary_text = " ".join(sentences)
    summary_source = "deterministic_template"
    eligible, eligibility_reason = evaluate_external_ai_eligibility(
        user=actor,
        institution=institution,
    )

    if use_ai_summary and eligible:
        api_key = settings.GEMINI_API_KEY.strip()
        if api_key and api_key != PLACEHOLDER_GEMINI_KEY:
            # Strictly aggregate non-PII numeric JSON ONLY (never raw descriptions, names, or URLs).
            safe_aggregates = {
                "period": period_label,
                "timezone": w.tz_name,
                "reported_count": rep_cnt,
                "previous_period_reported": h.incidents_reported_previous,
                "affected_departments": dept_cnt,
                "open_incidents": open_cnt,
                "high_critical_open": hi_open,
                "pending_approvals": pend_app,
                "outdated_investigations": investigations.outdated_investigations,
                "potential_campaigns": campaigns.potential_campaigns_count,
                "median_resolution": _format_duration_words(response_times.median_time_to_resolution_hours),
                "top_department_label": f"{top_dept.department_name} ({top_dept.attention_score}/100)" if top_dept else None,
            }
            try:
                raw_resp = GeminiHttpClient().generate_json(
                    system_instruction=(
                        "You are writing a calm, factual 3-sentence campus security executive brief strictly from "
                        "the provided aggregate statistics JSON. Do not invent numbers, do not claim confirmed "
                        "attacks, and return JSON strictly matching {\"summary\": \"...\"}."
                    ),
                    user_prompt=json.dumps(safe_aggregates, sort_keys=True),
                    timeout=GEMINI_TIMEOUT_SECONDS,
                )
                parsed = _GeminiAnalyticsPayload.model_validate_json(raw_resp)
                summary_text = sanitize_explanation(parsed.summary)
                summary_source = "gemini_sanitized_aggregates"
            except Exception as exc:
                logger.warning("Optional analytics Gemini summary fallback activated: %s", type(exc).__name__)

    return ExecutiveSummaryBlock(
        text=summary_text,
        summary_source=summary_source,  # type: ignore[arg-type]
        highlights=highlights,
        attention_areas=attention_areas,
        limitations=limitations,
        gemini_eligibility_reason=eligibility_reason,
    )


def _build_recent_security_activity(
    db: Session,
    *,
    institution_id: str,
    w: ResolvedWindow,
    limit: int = 16,
) -> list[SecurityActivityItem]:
    """Build chronological activity timeline without personal contact details."""
    event_query = (
        select(IncidentEvent)
        .options(joinedload(IncidentEvent.incident))
        .where(IncidentEvent.institution_id == institution_id)
    )
    if w.department_id or w.category or w.severity or w.status_filter:
        # Filter incident events when incident-scoped filters are active
        sub_filters = _incident_non_date_clauses(institution_id, w)
        matching_ids = select(Incident.id).where(*sub_filters)
        event_query = event_query.where(IncidentEvent.incident_id.in_(matching_ids))

    events = list(
        db.scalars(
            event_query.order_by(IncidentEvent.created_at.desc()).limit(limit)
        ).all()
    )

    m5_actions = (
        "investigation.created",
        "investigation.regenerated",
        "investigation.evidence_changed",
        "recommendation.approved",
        "recommendation.rejected",
        "recommendation.revision_requested",
        "analytics.report_exported",
    )
    audits = list(
        db.scalars(
            select(AuditLog)
            .where(
                AuditLog.institution_id == institution_id,
                AuditLog.action.in_(m5_actions),
            )
            .order_by(AuditLog.created_at.desc())
            .limit(limit)
        ).all()
    )

    items: list[SecurityActivityItem] = []
    for evt in events:
        if evt.event_type == IncidentEventType.CREATED:
            cat = "incident_created"
            label = "New incident submitted"
        elif evt.event_type == IncidentEventType.RESOLVED:
            cat = "incident_resolved"
            label = "Incident resolved"
        elif evt.event_type == IncidentEventType.REOPENED:
            cat = "incident_reopened"
            label = "Incident reopened"
        elif evt.event_type == IncidentEventType.STATUS_CHANGED:
            cat = "incident_status"
            label = "Incident status updated"
        elif evt.event_type == IncidentEventType.SEVERITY_CHANGED:
            cat = "incident_severity"
            label = "Incident severity updated"
        else:
            continue

        ref = evt.incident.reference if evt.incident else None
        transition = (
            f" ({evt.from_value} -> {evt.to_value})"
            if evt.from_value and evt.to_value
            else f" ({evt.to_value})" if evt.to_value else ""
        )
        summary = f"{ref or 'Incident'}: {label.lower()}{transition}"
        items.append(
            SecurityActivityItem(
                id=evt.id,
                source="incident_event",
                category=cat,
                label=label,
                summary=summary,
                reference=ref,
                entity_type="incident",
                entity_id=evt.incident_id,
                target_href=f"/app/incidents/{evt.incident_id}",
                created_at=ensure_utc(evt.created_at),
            )
        )

    audit_labels = {
        "investigation.created": "Investigation generated",
        "investigation.regenerated": "Investigation revised",
        "investigation.evidence_changed": "Investigation evidence updated",
        "recommendation.approved": "Recommendation approved",
        "recommendation.rejected": "Recommendation rejected",
        "recommendation.revision_requested": "Recommendation revision requested",
        "analytics.report_exported": "Security analytics report exported",
    }
    for row in audits:
        meta = row.metadata_json or {}
        ref = str(meta.get("reference") or "") or None
        label = audit_labels.get(row.action, row.action)
        if row.entity_type == "investigation":
            href = f"/app/ai-analyst?investigation={row.entity_id}"
        elif row.entity_type == "response_recommendation":
            href = "/app/approvals"
        else:
            href = "/app/audit-logs"
        items.append(
            SecurityActivityItem(
                id=row.id,
                source="audit_log",
                category=row.action,
                label=label,
                summary=f"{ref}: {label}" if ref else label,
                reference=ref,
                entity_type=row.entity_type,
                entity_id=row.entity_id,
                target_href=href,
                created_at=ensure_utc(row.created_at),
            )
        )

    items.sort(key=lambda i: i.created_at, reverse=True)
    return items[:limit]


def _build_overview_metrics(
    db: Session,
    *,
    institution_id: str,
    filters_meta: AnalyticsFiltersMeta,
    w: ResolvedWindow,
    trends: TrendAnalysisResponse,
    response_times: ResponseTimesResponse,
    departments: DepartmentRiskResponse,
    campaigns: CampaignAnalyticsResponse,
    investigations: InvestigationAnalyticsResponse,
    precomputed_counts: tuple[int, int, int, int] | None = None,
) -> OverviewMetricsResponse:
    """Assemble period vs stock executive KPIs with zero-safe deltas and sparklines."""
    if precomputed_counts is not None:
        total_all_time, res_prev, hi_prev, inv_prev = precomputed_counts
    else:
        non_date = _incident_non_date_clauses(institution_id, w)
        total_all_time = int(
            db.scalar(select(func.count(Incident.id)).where(*non_date)) or 0
        )
        res_prev = int(
            db.scalar(
                select(func.count(Incident.id)).where(
                    *non_date,
                    Incident.resolved_at.is_not(None),
                    Incident.resolved_at >= w.prev_start_utc,
                    Incident.resolved_at < w.prev_end_utc,
                )
            )
            or 0
        )
        hi_prev = int(
            db.scalar(
                select(func.count(Incident.id)).where(
                    *non_date,
                    Incident.severity.in_([IncidentSeverity.HIGH, IncidentSeverity.CRITICAL]),
                    Incident.created_at >= w.prev_start_utc,
                    Incident.created_at < w.prev_end_utc,
                )
            )
            or 0
        )
        inv_prev = int(
            db.scalar(
                select(func.count(Investigation.id)).where(
                    Investigation.institution_id == institution_id,
                    Investigation.created_at >= w.prev_start_utc,
                    Investigation.created_at < w.prev_end_utc,
                )
            )
            or 0
        )

    rep_cur = trends.totals["reported"]
    rep_prev = trends.totals["previous_reported"]
    res_cur = trends.totals["resolved"]
    hi_cur = trends.totals["high_priority"]
    affected_depts_cur = sum(1 for d in departments.departments if d.report_count > 0)
    affected_depts_prev = sum(
        1 for d in departments.departments if d.previous_period_reports > 0
    )

    open_stock = response_times.unresolved_count
    hi_open_stock = response_times.outstanding_high_priority_count
    active_inv_stock = investigations.active_investigations
    pend_app_stock = investigations.pending_recommendations
    camp_stock = campaigns.potential_campaigns_count

    rep_spark = [p.reported for p in trends.points[-10:]]
    res_spark = [p.resolved for p in trends.points[-10:]]
    hi_spark = [p.high_priority for p in trends.points[-10:]]

    rep_diff, rep_pct, rep_status, rep_label = _compute_period_comparison(rep_cur, rep_prev)
    res_diff, res_pct, res_status, res_label = _compute_period_comparison(res_cur, res_prev)
    hi_diff, hi_pct, hi_status, hi_label = _compute_period_comparison(hi_cur, hi_prev)
    inv_diff, inv_pct, inv_status, inv_label = _compute_period_comparison(
        investigations.investigations_created_period, inv_prev
    )
    dept_diff, dept_pct, dept_status, dept_label = _compute_period_comparison(
        affected_depts_cur, affected_depts_prev
    )

    metrics = [
        ComparisonMetric(
            key="incidents_reported",
            label="Incidents reported (period)",
            metric_kind="period",
            value=rep_cur,
            previous_value=rep_prev,
            absolute_change=rep_diff,
            pct_change=rep_pct,
            comparison_status=rep_status,  # type: ignore[arg-type]
            change_label=rep_label,
            explanation=f"Reports created between {w.start_date.isoformat()} and {w.end_date.isoformat()} ({w.tz_name}); {total_all_time} matching all-time.",
            sparkline=rep_spark,
            link_href=_incident_query_string(w),
        ),
        ComparisonMetric(
            key="open_incidents",
            label="Open triage queue (stock)",
            metric_kind="stock",
            value=open_stock,
            previous_value=None,
            absolute_change=None,
            pct_change=None,
            comparison_status="stock_snapshot",
            change_label="Current active backlog",
            explanation="Currently unresolved reports in New, Under review, or Investigating status (stock metric).",
            sparkline=[],
            link_href="/app/incidents?status=new",
        ),
        ComparisonMetric(
            key="high_critical_reported",
            label="High & critical reports (period)",
            metric_kind="period",
            value=hi_cur,
            previous_value=hi_prev,
            absolute_change=hi_diff,
            pct_change=hi_pct,
            comparison_status=hi_status,  # type: ignore[arg-type]
            change_label=hi_label,
            explanation=f"High/critical submissions in selected window; {hi_open_stock} high/critical remain open now.",
            sparkline=hi_spark,
            link_href=_incident_query_string(w, extra={"severity": "high"}),
        ),
        ComparisonMetric(
            key="resolved_in_period",
            label="Resolved incidents (period)",
            metric_kind="period",
            value=res_cur,
            previous_value=res_prev,
            absolute_change=res_diff,
            pct_change=res_pct,
            comparison_status=res_status,  # type: ignore[arg-type]
            change_label=res_label,
            explanation="Reports transitioning to resolved during the selected reporting window.",
            sparkline=res_spark,
            link_href=_incident_query_string(w, extra={"status": "resolved"}),
        ),
        ComparisonMetric(
            key="active_investigations",
            label="Active investigations (stock)",
            metric_kind="stock",
            value=active_inv_stock,
            previous_value=None,
            absolute_change=None,
            pct_change=None,
            comparison_status="stock_snapshot",
            change_label=f"{investigations.outdated_investigations} outdated awaiting re-review",
            explanation=f"{investigations.investigations_created_period} created in period ({inv_label}; {inv_diff:+d} vs prior {inv_prev}).",
            sparkline=[],
            link_href="/app/ai-analyst",
        ),
        ComparisonMetric(
            key="pending_approvals",
            label="Pending approvals (stock)",
            metric_kind="stock",
            value=pend_app_stock,
            previous_value=None,
            absolute_change=None,
            pct_change=None,
            comparison_status="stock_snapshot",
            change_label="Human authorization queue",
            explanation="Defensive response proposals awaiting administrator approve/reject/revise decision.",
            sparkline=[],
            link_href="/app/approvals?tab=pending",
        ),
        ComparisonMetric(
            key="potential_campaigns",
            label="Potential campaigns (graph)",
            metric_kind="stock",
            value=camp_stock,
            previous_value=None,
            absolute_change=None,
            pct_change=None,
            comparison_status="stock_snapshot",
            change_label=f"Bounded {campaigns.graph_time_range} window",
            explanation=f"{campaigns.linked_incidents_count} correlated reports across shared domains or patterns (max {MAX_CANDIDATE_INCIDENTS} candidates).",
            sparkline=[],
            link_href="/app/threat-graph",
        ),
        ComparisonMetric(
            key="affected_departments",
            label="Affected departments (period)",
            metric_kind="period",
            value=affected_depts_cur,
            previous_value=affected_depts_prev,
            absolute_change=dept_diff,
            pct_change=dept_pct,
            comparison_status=dept_status,  # type: ignore[arg-type]
            change_label=dept_label,
            explanation="Distinct departments with at least one matching submission during the selected window.",
            sparkline=[],
            link_href="/app/analytics#department-attention",
        ),
    ]

    return OverviewMetricsResponse(
        filters=filters_meta,
        metrics=metrics,
        headline_stats=OverviewHeadlineStats(
            total_incidents_all_time=total_all_time,
            incidents_reported_period=rep_cur,
            incidents_reported_previous=rep_prev,
            open_incidents=open_stock,
            high_critical_incidents_period=hi_cur,
            high_critical_open=hi_open_stock,
            resolved_in_period=res_cur,
            active_investigations=active_inv_stock,
            pending_approvals=pend_app_stock,
            potential_campaigns=camp_stock,
            affected_departments_period=affected_depts_cur,
        ),
    )


def build_analytics_bundle(
    db: Session,
    *,
    actor: User,
    institution_id: str,
    date_range: DateRangePreset = "30d",
    date_from: date | None = None,
    date_to: date | None = None,
    tz_name: str | None = None,
    granularity: TrendGranularity | None = None,
    department_id: str | None = None,
    category: str | None = None,
    severity: str | None = None,
    status_filter: str | None = None,
    use_ai_summary: bool = False,
    bypass_cache: bool = False,
) -> AnalyticsBundleResponse:
    """Compute or retrieve from short-TTL institution cache a synchronized full analytics payload."""
    institution = db.get(Institution, institution_id)
    if institution is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institution not found.")

    w = resolve_analytics_window(
        db,
        institution=institution,
        date_range=date_range,
        date_from=date_from,
        date_to=date_to,
        tz_name=tz_name,
        granularity=granularity,
        department_id=department_id,
        category=category,
        severity=severity,
        status_filter=status_filter,
    )

    cache_key = (
        institution_id,
        w.date_range,
        w.start_date.isoformat(),
        w.end_date.isoformat(),
        w.tz_name,
        w.granularity,
        w.department_id or "",
        w.category.value if w.category else "",
        w.severity.value if w.severity else "",
        w.status_filter.value if w.status_filter else "",
        "ai" if use_ai_summary else "det",
    )

    if not bypass_cache:
        now_mono = time.monotonic()
        with _ANALYTICS_LOCK:
            cached = _ANALYTICS_CACHE.get(cache_key)
            if cached is not None:
                cached_at, cached_bundle = cached
                if now_mono - cached_at <= ANALYTICS_CACHE_TTL_SECONDS:
                    return cached_bundle
                _ANALYTICS_CACHE.pop(cache_key, None)

    filters_meta = _to_filters_meta(institution, w)

    # 1. Consolidated narrow SQL projections (eliminates ~18 redundant per-widget round-trips)
    non_date = _incident_non_date_clauses(institution_id, w)
    all_inc_rows = db.execute(
        select(
            Incident.id,
            Incident.department_id,
            Incident.type,
            Incident.severity,
            Incident.status,
            Incident.category,
            Incident.created_at,
            Incident.resolved_at,
            Incident.reporter_id,
        ).where(*non_date)
    ).all()

    trend_created_rows: list[tuple[datetime | None, IncidentSeverity]] = []
    trend_resolved_rows: list[datetime | None] = []
    heatmap_timestamps: list[datetime] = []
    dist_period_rows: list[tuple[IncidentType, IncidentSeverity, IncidentStatus, str | None]] = []
    dept_inc_rows: list[tuple[str | None, IncidentSeverity, IncidentStatus, datetime | None]] = []
    period_resp_rows: list[
        tuple[str, datetime | None, datetime | None, IncidentStatus, IncidentSeverity, str | None]
    ] = []
    open_resp_rows: list[tuple[datetime | None, IncidentSeverity]] = []
    res_prev_cnt = 0
    hi_prev_cnt = 0

    for i_id, d_id, i_type, sev, st, cat, created_at, resolved_at, reporter_id in all_inc_rows:
        dept_inc_rows.append((d_id, sev, st, created_at))
        if st in OPEN_STATUSES:
            open_resp_rows.append((created_at, sev))

        if created_at is not None:
            c_utc = ensure_utc(created_at)
            if w.prev_start_utc <= c_utc < w.end_utc:
                trend_created_rows.append((created_at, sev))
            if w.start_utc <= c_utc < w.end_utc:
                heatmap_timestamps.append(created_at)
                dist_period_rows.append((i_type, sev, st, cat))
                period_resp_rows.append((i_id, created_at, resolved_at, st, sev, reporter_id))
            elif w.prev_start_utc <= c_utc < w.prev_end_utc:
                if sev in (IncidentSeverity.HIGH, IncidentSeverity.CRITICAL):
                    hi_prev_cnt += 1

        if resolved_at is not None:
            r_utc = ensure_utc(resolved_at)
            if w.start_utc <= r_utc < w.end_utc:
                trend_resolved_rows.append(resolved_at)
            elif w.prev_start_utc <= r_utc < w.prev_end_utc:
                res_prev_cnt += 1

    trends = _compute_trend_analysis_from_rows(
        created_rows=trend_created_rows,
        resolved_rows=trend_resolved_rows,
        filters_meta=filters_meta,
        w=w,
    )
    heatmap = _build_heatmap(heatmap_timestamps, filters_meta=filters_meta, w=w)
    distribution = _compute_distribution_from_rows(
        dist_period_rows, filters_meta=filters_meta
    )
    response_times = _build_response_times(
        db,
        institution_id=institution_id,
        filters_meta=filters_meta,
        w=w,
        preloaded_period_rows=period_resp_rows,
        preloaded_open_rows=open_resp_rows,
    )
    campaigns, graph_campaigns_raw = _build_campaign_analytics(
        db, institution_id=institution_id, filters_meta=filters_meta, w=w
    )

    all_inv_rows = db.execute(
        select(
            Investigation.priority,
            Investigation.review_status,
            Investigation.is_outdated,
            Investigation.affected_departments,
            Investigation.created_at,
        ).where(Investigation.institution_id == institution_id)
    ).all()
    all_rec_rows = db.execute(
        select(
            ResponseRecommendation.approval_status,
            ResponseRecommendation.submitted_at,
            ResponseRecommendation.decided_at,
        ).where(ResponseRecommendation.institution_id == institution_id)
    ).all()
    inv_prev_cnt = sum(
        1
        for _p, _rs, _o, _ad, c_at in all_inv_rows
        if c_at is not None and w.prev_start_utc <= ensure_utc(c_at) < w.prev_end_utc
    )

    investigations = _compute_investigation_analytics_from_rows(
        inv_rows=[(prio, rs, out, c_at) for prio, rs, out, _ad, c_at in all_inv_rows],
        rec_rows=all_rec_rows,
        filters_meta=filters_meta,
        w=w,
    )
    departments = _build_department_analytics(
        db,
        institution_id=institution_id,
        filters_meta=filters_meta,
        w=w,
        campaign_data=campaigns,
        graph_campaigns_raw=graph_campaigns_raw,
        preloaded_inc_rows=dept_inc_rows,
        preloaded_inv_rows=[(ad, prio, rs, out) for prio, rs, out, ad, _c in all_inv_rows],
    )
    overview = _build_overview_metrics(
        db,
        institution_id=institution_id,
        filters_meta=filters_meta,
        w=w,
        trends=trends,
        response_times=response_times,
        departments=departments,
        campaigns=campaigns,
        investigations=investigations,
        precomputed_counts=(len(all_inc_rows), res_prev_cnt, hi_prev_cnt, inv_prev_cnt),
    )
    executive_summary = _build_executive_summary(
        institution=institution,
        actor=actor,
        w=w,
        overview=overview,
        departments=departments,
        response_times=response_times,
        campaigns=campaigns,
        investigations=investigations,
        use_ai_summary=use_ai_summary,
    )
    recent_activity = _build_recent_security_activity(
        db, institution_id=institution_id, w=w
    )

    data_mode_label = (
        "Synthetic Judge Demo Workspace"
        if institution.is_demo
        else "Live Institution Telemetry"
    )
    bundle = AnalyticsBundleResponse(
        filters=filters_meta,
        overview=overview,
        trends=trends,
        departments=departments,
        distribution=distribution,
        heatmap=heatmap,
        response_times=response_times,
        campaigns=campaigns,
        investigations=investigations,
        executive_summary=executive_summary,
        recent_activity=recent_activity,
        generated_at=utc_now(),
        data_mode_label=data_mode_label,
    )

    if not bypass_cache:
        now_mono = time.monotonic()
        with _ANALYTICS_LOCK:
            if len(_ANALYTICS_CACHE) >= ANALYTICS_CACHE_MAX_ENTRIES:
                oldest_key = min(_ANALYTICS_CACHE.items(), key=lambda item: item[1][0])[0]
                _ANALYTICS_CACHE.pop(oldest_key, None)
            _ANALYTICS_CACHE[cache_key] = (now_mono, bundle)

    return bundle
