"""SQL-aggregated institution dashboard statistics and faculty department summary."""

from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, case, func, select
from sqlalchemy.orm import Session, joinedload

from app.models import (
    AuditLog,
    Department,
    Incident,
    IncidentEvent,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
)
from app.schemas.dashboard import (
    DashboardSummaryResponse,
    DashboardTimeseriesResponse,
    DepartmentRiskItem,
    FacultyDepartmentSummaryResponse,
    RecentActivityItem,
    TimeseriesPoint,
)
from app.services.common import ensure_utc, utc_now
from app.services.ai_analyst_service import get_investigation_summary_metrics

OPEN_STATUSES: tuple[IncidentStatus, ...] = (
    IncidentStatus.NEW,
    IncidentStatus.UNDER_REVIEW,
    IncidentStatus.INVESTIGATING,
)

# Severity weights used for department risk scoring:
#   risk_score = SUM(critical*10 + high*6 + medium*3 + low*1)
SEVERITY_WEIGHTS: dict[IncidentSeverity, int] = {
    IncidentSeverity.CRITICAL: 10,
    IncidentSeverity.HIGH: 6,
    IncidentSeverity.MEDIUM: 3,
    IncidentSeverity.LOW: 1,
}


def get_dashboard_summary(db: Session, *, institution_id: str) -> DashboardSummaryResponse:
    """Compute institution incident totals, counts, and average resolution time in SQL."""
    by_status = {item.value: 0 for item in IncidentStatus}
    by_severity = {item.value: 0 for item in IncidentSeverity}
    by_type = {item.value: 0 for item in IncidentType}

    seven_days_ago = utc_now() - timedelta(days=7)
    dialect_name = db.get_bind().dialect.name
    if dialect_name == "postgresql":
        duration_hours_expr = (
            func.extract("epoch", Incident.resolved_at - Incident.created_at) / 3600.0
        )
    else:
        duration_hours_expr = (
            func.julianday(Incident.resolved_at) - func.julianday(Incident.created_at)
        ) * 24.0

    grouped_rows = db.execute(
        select(
            Incident.status,
            Incident.severity,
            Incident.type,
            func.count(Incident.id),
            func.sum(
                case(
                    (
                        and_(
                            Incident.resolved_at.is_not(None),
                            Incident.resolved_at >= seven_days_ago,
                        ),
                        1,
                    ),
                    else_=0,
                )
            ),
            func.sum(
                case(
                    (Incident.resolved_at.is_not(None), duration_hours_expr),
                    else_=0.0,
                )
            ),
            func.sum(
                case(
                    (Incident.resolved_at.is_not(None), 1),
                    else_=0,
                )
            ),
        )
        .where(Incident.institution_id == institution_id)
        .group_by(Incident.status, Incident.severity, Incident.type)
    ).all()

    total_incidents = 0
    open_incidents = 0
    high_critical_open = 0
    resolved_last_7_days = 0
    total_resolution_hours = 0.0
    total_resolved_count = 0

    for (
        row_status,
        row_sev,
        row_type,
        cnt_raw,
        res_7d_raw,
        dur_sum_raw,
        res_cnt_raw,
    ) in grouped_rows:
        cnt = int(cnt_raw or 0)
        total_incidents += cnt
        by_status[row_status.value] = by_status.get(row_status.value, 0) + cnt
        by_severity[row_sev.value] = by_severity.get(row_sev.value, 0) + cnt
        by_type[row_type.value] = by_type.get(row_type.value, 0) + cnt
        if row_status in OPEN_STATUSES:
            open_incidents += cnt
            if row_sev in (IncidentSeverity.HIGH, IncidentSeverity.CRITICAL):
                high_critical_open += cnt
        resolved_last_7_days += int(res_7d_raw or 0)
        total_resolution_hours += float(dur_sum_raw or 0.0)
        total_resolved_count += int(res_cnt_raw or 0)

    avg_resolution_hours = (
        round(max(0.0, total_resolution_hours / total_resolved_count), 2)
        if total_resolved_count > 0
        else None
    )

    m5_metrics = get_investigation_summary_metrics(db, institution_id=institution_id)

    return DashboardSummaryResponse(
        total_incidents=total_incidents,
        open_incidents=open_incidents,
        high_critical_open=high_critical_open,
        resolved_last_7_days=resolved_last_7_days,
        avg_resolution_hours=avg_resolution_hours,
        by_status=by_status,
        by_severity=by_severity,
        by_type=by_type,
        active_investigations=m5_metrics.active_investigations,
        high_priority_investigations=m5_metrics.high_priority_investigations,
        pending_recommendations=m5_metrics.pending_recommendations,
    )


def get_dashboard_timeseries(
    db: Session,
    *,
    institution_id: str,
    days: int,
) -> DashboardTimeseriesResponse:
    """Return zero-filled daily incident submission counts for the last N UTC days."""
    end_day = utc_now().date()
    start_day = end_day - timedelta(days=days - 1)
    start_dt = datetime(
        start_day.year,
        start_day.month,
        start_day.day,
        tzinfo=timezone.utc,
    )

    dialect_name = db.get_bind().dialect.name
    day_expr = (
        func.date(func.timezone("UTC", Incident.created_at))
        if dialect_name == "postgresql"
        else func.date(Incident.created_at)
    )
    rows = db.execute(
        select(day_expr.label("day"), func.count(Incident.id).label("cnt"))
        .where(
            Incident.institution_id == institution_id,
            Incident.created_at >= start_dt,
        )
        .group_by(day_expr)
    ).all()

    counts_by_day = {str(day_val)[:10]: int(cnt) for day_val, cnt in rows if day_val is not None}

    points = [
        TimeseriesPoint(
            date=(start_day + timedelta(days=offset)).isoformat(),
            count=counts_by_day.get((start_day + timedelta(days=offset)).isoformat(), 0),
        )
        for offset in range(days)
    ]
    return DashboardTimeseriesResponse(days=days, points=points)


def get_department_risk(db: Session, *, institution_id: str) -> list[DepartmentRiskItem]:
    """Compute SQL-aggregated incident counts and severity-weighted risk per department.

    Risk score formula:
        SUM(critical=10, high=6, medium=3, low=1) across all incidents in the department.
    """
    weight_case = case(
        SEVERITY_WEIGHTS,
        value=Incident.severity,
        else_=0,
    )
    open_case = case(
        (Incident.status.in_(OPEN_STATUSES), 1),
        else_=0,
    )

    rows = db.execute(
        select(
            Department.id,
            Department.name,
            func.count(Incident.id).label("incident_count"),
            func.coalesce(func.sum(open_case), 0).label("open_count"),
            func.coalesce(func.sum(weight_case), 0).label("risk_score"),
        )
        .outerjoin(
            Incident,
            (Incident.department_id == Department.id)
            & (Incident.institution_id == institution_id),
        )
        .where(Department.institution_id == institution_id)
        .group_by(Department.id, Department.name)
        .order_by(
            func.coalesce(func.sum(weight_case), 0).desc(),
            func.count(Incident.id).desc(),
            Department.name.asc(),
        )
    ).all()

    return [
        DepartmentRiskItem(
            department_id=dept_id,
            department_name=dept_name,
            incident_count=int(inc_count),
            open_count=int(open_cnt),
            risk_score=int(risk),
        )
        for dept_id, dept_name, inc_count, open_cnt, risk in rows
    ]


def get_recent_activity(
    db: Session,
    *,
    institution_id: str,
    limit: int = 15,
) -> list[RecentActivityItem]:
    """Return the latest 15 non-sensitive institution activities across events & audits."""
    events = list(
        db.scalars(
            select(IncidentEvent)
            .options(
                joinedload(IncidentEvent.actor),
                joinedload(IncidentEvent.incident),
            )
            .where(IncidentEvent.institution_id == institution_id)
            .order_by(IncidentEvent.created_at.desc())
            .limit(limit)
        ).all()
    )

    audits = list(
        db.scalars(
            select(AuditLog)
            .options(joinedload(AuditLog.actor))
            .where(AuditLog.institution_id == institution_id)
            .order_by(AuditLog.created_at.desc())
            .limit(limit)
        ).all()
    )

    combined: list[RecentActivityItem] = []

    for evt in events:
        ref = evt.incident.reference if evt.incident else evt.incident_id
        detail = ""
        if evt.from_value and evt.to_value:
            detail = f" ({evt.from_value} -> {evt.to_value})"
        elif evt.to_value:
            detail = f" ({evt.to_value})"
        combined.append(
            RecentActivityItem(
                id=evt.id,
                source="incident_event",
                action=evt.event_type.value,
                summary=f"{ref} {evt.event_type.value.replace('_', ' ')}{detail}",
                actor_name=evt.actor.full_name if evt.actor else None,
                entity_type="incident",
                entity_id=evt.incident_id,
                created_at=ensure_utc(evt.created_at),
            )
        )

    for log_row in audits:
        combined.append(
            RecentActivityItem(
                id=log_row.id,
                source="audit_log",
                action=log_row.action,
                summary=f"{log_row.action} on {log_row.entity_type}",
                actor_name=log_row.actor.full_name if log_row.actor else None,
                entity_type=log_row.entity_type,
                entity_id=log_row.entity_id,
                created_at=ensure_utc(log_row.created_at),
            )
        )

    combined.sort(key=lambda item: item.created_at, reverse=True)
    return combined[:limit]


def get_faculty_department_summary(
    db: Session,
    *,
    institution_id: str,
    department_id: str | None,
) -> FacultyDepartmentSummaryResponse:
    """Return aggregate-only incident counts for the faculty caller's own department."""
    by_status = {item.value: 0 for item in IncidentStatus}
    by_severity = {item.value: 0 for item in IncidentSeverity}

    if department_id is None:
        return FacultyDepartmentSummaryResponse(
            department_id=None,
            department_name=None,
            total_incidents=0,
            open_incidents=0,
            resolved_incidents=0,
            by_status=by_status,
            by_severity=by_severity,
        )

    dept = db.scalar(
        select(Department).where(
            Department.id == department_id,
            Department.institution_id == institution_id,
        )
    )
    if dept is None:
        return FacultyDepartmentSummaryResponse(
            department_id=None,
            department_name=None,
            total_incidents=0,
            open_incidents=0,
            resolved_incidents=0,
            by_status=by_status,
            by_severity=by_severity,
        )

    base_filter = (
        Incident.institution_id == institution_id,
        Incident.department_id == dept.id,
    )

    for row_status, cnt in db.execute(
        select(Incident.status, func.count(Incident.id))
        .where(*base_filter)
        .group_by(Incident.status)
    ).all():
        by_status[row_status.value] = int(cnt)

    for row_sev, cnt in db.execute(
        select(Incident.severity, func.count(Incident.id))
        .where(*base_filter)
        .group_by(Incident.severity)
    ).all():
        by_severity[row_sev.value] = int(cnt)

    total_incidents = sum(by_status.values())
    open_incidents = sum(by_status[s.value] for s in OPEN_STATUSES)
    resolved_incidents = (
        by_status[IncidentStatus.RESOLVED.value] + by_status[IncidentStatus.CLOSED.value]
    )

    return FacultyDepartmentSummaryResponse(
        department_id=dept.id,
        department_name=dept.name,
        total_incidents=total_incidents,
        open_incidents=open_incidents,
        resolved_incidents=resolved_incidents,
        by_status=by_status,
        by_severity=by_severity,
    )
