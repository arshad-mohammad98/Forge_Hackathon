"""Pydantic schemas for Module M6: Security Analytics, Department Attention & Reporting."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel

DateRangePreset = Literal["today", "7d", "30d", "90d", "custom"]
TrendGranularity = Literal["day", "week", "month"]


class AnalyticsFiltersMeta(BaseModel):
    """Normalized active filter state echoed back cleanly from every analytics endpoint."""

    date_range: DateRangePreset
    date_from: str
    date_to: str
    previous_date_from: str
    previous_date_to: str
    timezone: str
    granularity: TrendGranularity
    department_id: str | None = None
    department_name: str | None = None
    category: str | None = None
    severity: str | None = None
    status: str | None = None
    institution_name: str
    is_demo: bool


class ComparisonMetric(BaseModel):
    """Single KPI metric with period-over-period delta and explicit zero/stock guards."""

    key: str
    label: str
    metric_kind: Literal["period", "stock"]
    value: int | float
    previous_value: int | float | None = None
    absolute_change: int | float | None = None
    pct_change: float | None = None
    comparison_status: Literal["compared", "no_previous_data", "stock_snapshot"]
    change_label: str
    explanation: str
    sparkline: list[int] = []
    link_href: str


class OverviewHeadlineStats(BaseModel):
    """Scalar headline figures across period metrics and current backlog stock."""

    total_incidents_all_time: int
    incidents_reported_period: int
    incidents_reported_previous: int
    open_incidents: int
    high_critical_incidents_period: int
    high_critical_open: int
    resolved_in_period: int
    active_investigations: int
    pending_approvals: int
    potential_campaigns: int
    affected_departments_period: int


class OverviewMetricsResponse(BaseModel):
    """Executive security overview cards and scalar counts."""

    filters: AnalyticsFiltersMeta
    metrics: list[ComparisonMetric]
    headline_stats: OverviewHeadlineStats


class TrendBucketPoint(BaseModel):
    """Zero-filled time-series bucket comparing reported, resolved, high-priority, and previous."""

    bucket_key: str
    label: str
    start_date: str
    end_date: str
    reported: int
    resolved: int
    high_priority: int
    previous_reported: int | None = None


class TrendAnalysisResponse(BaseModel):
    """Synchronized incident time-series dataset."""

    filters: AnalyticsFiltersMeta
    points: list[TrendBucketPoint]
    totals: dict[str, int]
    empty: bool


class AttentionFactor(BaseModel):
    """Single transparent scoring component for the 'Why this score?' drawer."""

    code: str
    label: str
    points: int
    max_points: int
    detail: str


class DepartmentAttentionItem(BaseModel):
    """Heuristic department-level Security Attention Score (never student ranking or attack probability)."""

    department_id: str
    department_name: str
    attention_score: int
    attention_label: Literal[
        "Low attention",
        "Moderate attention",
        "High attention",
        "Priority review",
    ]
    report_count: int
    open_count: int
    open_high_critical_count: int
    resolved_count: int
    resolution_rate: float | None = None
    previous_period_reports: int
    trend_delta: int
    trend_pct: float | None = None
    trend_label: str
    active_member_count: int | None = None
    population_basis: Literal["population_adjusted", "report_based"]
    population_note: str
    contributing_factors: list[AttentionFactor]


class DepartmentRiskResponse(BaseModel):
    """Department Security Attention ranking, methodology, and privacy suppression disclosure."""

    filters: AnalyticsFiltersMeta
    departments: list[DepartmentAttentionItem]
    unassigned_incidents_count: int
    scoring_methodology: str
    scoring_weights: list[dict[str, Any]]
    privacy_suppression_threshold: int
    limitations: str


class DistributionSlice(BaseModel):
    """Distribution category bucket with absolute count and share percentage."""

    key: str
    label: str
    count: int
    percentage: float
    filter_param: str


class DistributionAnalyticsResponse(BaseModel):
    """Incident type, severity, status, and honest source metadata availability."""

    filters: AnalyticsFiltersMeta
    total_matching: int
    by_type: list[DistributionSlice]
    by_severity: list[DistributionSlice]
    by_status: list[DistributionSlice]
    by_analysis_category: list[DistributionSlice]
    source_distribution_available: bool
    source_distribution_note: str


class HeatmapCell(BaseModel):
    """Single day-of-week x local hour cell for submission-time reporting activity."""

    weekday: int
    weekday_label: str
    hour: int
    hour_label: str
    count: int
    percentage: float


class PeakActivityPeriod(BaseModel):
    """Busiest local day/hour submission window."""

    weekday: int
    weekday_label: str
    hour: int
    hour_label: str
    count: int


class HeatmapResponse(BaseModel):
    """7x24 submission-time reporting heatmap converted to the selected timezone."""

    filters: AnalyticsFiltersMeta
    timezone: str
    total_reports: int
    max_count: int
    peak_period: PeakActivityPeriod | None = None
    cells: list[HeatmapCell]
    disclaimer: str


class AgingBucket(BaseModel):
    """Age bracket for currently unresolved matching incidents."""

    key: str
    label: str
    count: int
    percentage: float


class ResponseTimesResponse(BaseModel):
    """Event-based triage/investigation/resolution medians, sample sizes, and open backlog aging."""

    filters: AnalyticsFiltersMeta
    median_time_to_first_review_hours: float | None = None
    first_review_sample_size: int
    median_time_to_investigation_hours: float | None = None
    investigation_sample_size: int
    median_time_to_resolution_hours: float | None = None
    resolution_sample_size: int
    resolution_rate_pct: float | None = None
    resolved_count: int
    total_period_count: int
    unresolved_count: int
    unresolved_median_age_hours: float | None = None
    unresolved_oldest_age_hours: float | None = None
    reopened_count: int
    reopened_supported: bool
    outstanding_high_priority_count: int
    skipped_invalid_timestamps: int
    aging_buckets: list[AgingBucket]
    definitions: dict[str, str]


class CampaignIndicatorCount(BaseModel):
    """Sanitized repeated campaign indicator frequency (never clickable)."""

    indicator: str
    kind: Literal["domain", "url_path", "pattern"]
    incident_count: int


class CampaignHighlight(BaseModel):
    """Summary of one bounded potential campaign cluster from M4 Threat Graph."""

    campaign_id: str
    label: str
    incident_count: int
    departments_affected: list[str]
    max_severity: str
    confidence: str
    status_summary: str


class CampaignTrendPoint(BaseModel):
    """Daily count of potential-campaign-linked reports within the bounded graph window."""

    date: str
    linked_incidents: int


class CampaignAnalyticsResponse(BaseModel):
    """M4 Threat Graph integration metrics with explicit bounded-window disclosure."""

    filters: AnalyticsFiltersMeta
    graph_time_range: str
    potential_campaigns_count: int
    linked_incidents_count: int
    top_shared_indicators: list[CampaignIndicatorCount]
    affected_departments: list[str]
    highest_priority_campaign: CampaignHighlight | None = None
    campaigns: list[CampaignHighlight]
    campaign_trend: list[CampaignTrendPoint]
    truncated: bool
    truncated_reasons: list[str]
    total_matching_incidents: int
    candidate_cap: int
    limitations: str


class WorkflowFunnelStep(BaseModel):
    """Single step in the advisory investigation & human authorization funnel."""

    step: str
    count: int
    note: str


class InvestigationAnalyticsResponse(BaseModel):
    """M5 investigation volume, approval queue outcomes, review latency, and funnel."""

    filters: AnalyticsFiltersMeta
    investigations_created_period: int
    investigations_total: int
    active_investigations: int
    outdated_investigations: int
    by_priority: dict[str, int]
    recommendations_by_status: dict[str, int]
    pending_recommendations: int
    approved_recommendations: int
    rejected_recommendations: int
    revision_requested_recommendations: int
    median_review_time_hours: float | None = None
    review_sample_size: int
    workflow_funnel: list[WorkflowFunnelStep]
    advisory_disclaimer: str


class ExecutiveSummaryBlock(BaseModel):
    """Human-readable analytical summary grounded strictly in computed metrics."""

    text: str
    summary_source: Literal["deterministic_template", "gemini_sanitized_aggregates"]
    highlights: list[str]
    attention_areas: list[str]
    limitations: list[str]
    gemini_eligibility_reason: str


class SecurityActivityItem(BaseModel):
    """Non-sensitive chronological security event linking to authorized records."""

    id: str
    source: Literal["incident_event", "audit_log"]
    category: str
    label: str
    summary: str
    reference: str | None = None
    entity_type: str
    entity_id: str
    target_href: str | None = None
    created_at: datetime


class AnalyticsBundleResponse(BaseModel):
    """Consolidated single-request analytics dashboard payload."""

    filters: AnalyticsFiltersMeta
    overview: OverviewMetricsResponse
    trends: TrendAnalysisResponse
    departments: DepartmentRiskResponse
    distribution: DistributionAnalyticsResponse
    heatmap: HeatmapResponse
    response_times: ResponseTimesResponse
    campaigns: CampaignAnalyticsResponse
    investigations: InvestigationAnalyticsResponse
    executive_summary: ExecutiveSummaryBlock
    recent_activity: list[SecurityActivityItem]
    generated_at: datetime
    data_mode_label: str
