"""Pydantic schemas for admin dashboard analytics and faculty aggregate summary."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class DashboardSummaryResponse(BaseModel):
    """Institution-scoped incident KPI summary computed via SQL aggregations."""

    total_incidents: int
    open_incidents: int
    high_critical_open: int
    resolved_last_7_days: int
    avg_resolution_hours: float | None
    by_status: dict[str, int]
    by_severity: dict[str, int]
    by_type: dict[str, int]
    active_investigations: int = 0
    high_priority_investigations: int = 0
    pending_recommendations: int = 0


class TimeseriesPoint(BaseModel):
    """Single calendar day incident count."""

    date: str
    count: int


class DashboardTimeseriesResponse(BaseModel):
    """Zero-filled daily incident counts over the requested lookback window."""

    days: int
    points: list[TimeseriesPoint]


class DepartmentRiskItem(BaseModel):
    """Severity-weighted incident burden per department."""

    department_id: str
    department_name: str
    incident_count: int
    open_count: int
    risk_score: int


class RecentActivityItem(BaseModel):
    """Sanitized recent event entry drawn from incident_events and audit_logs."""

    id: str
    source: Literal["incident_event", "audit_log"]
    action: str
    summary: str
    actor_name: str | None
    entity_type: str
    entity_id: str
    created_at: datetime


class FacultyDepartmentSummaryResponse(BaseModel):
    """Aggregate-only counts for a faculty member's own department."""

    department_id: str | None
    department_name: str | None
    total_incidents: int
    open_incidents: int
    resolved_incidents: int
    by_status: dict[str, int]
    by_severity: dict[str, int]
