"""Strict Pydantic schemas for Module M7 Security Monitoring Simulator."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import (
    ExposureReviewStatus,
    ExposureStatus,
    IncidentSeverity,
    MonitoringEventStatus,
    MonitoringEventType,
    MonitoringScenarioKey,
)


class ScenarioOption(BaseModel):
    """Predefined educational monitoring scenario descriptor."""

    model_config = ConfigDict(extra="forbid")

    key: MonitoringScenarioKey
    label: str
    short_description: str
    expected_baseline_note: str
    highlight_badge: str


class MonitoringOverviewMetrics(BaseModel):
    """KPI metrics derived directly from active synthetic dataset and filters."""

    model_config = ConfigDict(extra="forbid")

    simulated_event_count: int
    total_scenario_events: int
    exposure_findings_count: int
    total_exposure_accounts: int
    unresolved_exposures_count: int
    anomaly_count: int
    events_requiring_review: int
    linked_incidents_count: int


class MonitoringSeverityBucket(BaseModel):
    """Severity distribution item computed from matching simulated events."""

    model_config = ConfigDict(extra="forbid")

    severity: IncidentSeverity
    label: str
    count: int
    percentage: float


class MonitoringDepartmentBreakdown(BaseModel):
    """Department comparison across simulated events and statistical telemetry."""

    model_config = ConfigDict(extra="forbid")

    department_name: str
    event_count: int
    open_review_count: int
    high_critical_count: int
    observed_activity: float
    expected_baseline: float
    deviation_pct: float
    z_score: float


class SimulatedActivityPoint(BaseModel):
    """Hourly synthetic aggregate activity point comparing expected vs observed telemetry."""

    model_config = ConfigDict(extra="forbid")

    slot_label: str
    hour_index: int
    expected_baseline: float
    observed_value: float
    z_score: float
    is_anomalous: bool
    unit_label: str


class AnomalyIndicatorItem(BaseModel):
    """Transparent statistical indicator explaining an anomaly finding."""

    model_config = ConfigDict(extra="forbid")

    code: str
    title: str
    metric_name: str
    expected_baseline: str
    observed_value: str
    z_score: float
    severity: IncidentSeverity
    explanation: str
    recommended_steps: list[str]


class NetworkAnomalyPanelData(BaseModel):
    """Aggregated educational network & velocity telemetry panel."""

    model_config = ConfigDict(extra="forbid")

    scenario_key: MonitoringScenarioKey
    scenario_title: str
    telemetry_unit: str
    baseline_mean: float
    baseline_stddev: float
    observed_peak: float
    peak_z_score: float
    overall_severity: IncidentSeverity
    statistical_summary: str
    classification_basis: str
    detection_method: Literal["statistical_z_score_and_synthetic_fixture"] = (
        "statistical_z_score_and_synthetic_fixture"
    )
    ml_claim: bool = False
    activity_series: list[SimulatedActivityPoint]
    indicators: list[AnomalyIndicatorItem]
    department_comparison: list[MonitoringDepartmentBreakdown]
    recommended_review_steps: list[str]


class MonitoringExposureItem(BaseModel):
    """Predefined fictional account exposure awareness item."""

    model_config = ConfigDict(extra="forbid")

    id: str
    reference: str
    scenario_key: MonitoringScenarioKey
    account_label: str
    fictional_email: str
    department_name: str
    exposure_status: ExposureStatus
    simulated_exposure_date: str | None = None
    exposure_category: str
    severity: str
    affected_data_categories: list[str]
    explanation: str
    recommended_actions: list[str]
    review_status: ExposureReviewStatus
    review_note: str | None = None
    reviewed_at: datetime | None = None


class MonitoringEventItem(BaseModel):
    """Chronological simulated security telemetry event record."""

    model_config = ConfigDict(extra="forbid")

    id: str
    reference: str
    scenario_key: MonitoringScenarioKey
    title: str
    event_type: MonitoringEventType
    severity: IncidentSeverity
    department_name: str
    department_id: str | None = None
    explanation: str
    statistical_basis: str
    evidence: list[str]
    recommended_action: str
    observed_value: float | None = None
    baseline_value: float | None = None
    z_score: float | None = None
    review_status: MonitoringEventStatus
    review_note: str | None = None
    dismiss_reason: str | None = None
    reviewed_at: datetime | None = None
    linked_incident_id: str | None = None
    linked_incident_reference: str | None = None
    linked_investigation_id: str | None = None
    linked_investigation_reference: str | None = None
    event_timestamp: datetime
    created_at: datetime


class MonitoringOverviewResponse(BaseModel):
    """Complete M7 Security Monitoring dashboard payload."""

    model_config = ConfigDict(extra="forbid")

    telemetry_banner: str = "Simulated Campus Telemetry"
    telemetry_disclaimer: str
    is_demo_workspace: bool
    can_create_demo_incident: bool
    demo_restriction_notice: str | None = None
    detection_method: Literal["statistical_z_score_and_synthetic_fixture"] = (
        "statistical_z_score_and_synthetic_fixture"
    )
    ml_claim: bool = False
    active_scenario: MonitoringScenarioKey
    last_updated_at: datetime
    available_scenarios: list[ScenarioOption]
    available_departments: list[str]
    metrics: MonitoringOverviewMetrics
    severity_distribution: list[MonitoringSeverityBucket]
    department_breakdown: list[MonitoringDepartmentBreakdown]
    network_anomalies: NetworkAnomalyPanelData
    exposures: list[MonitoringExposureItem]
    events: list[MonitoringEventItem]
    total_matching_events: int
    limit: int
    offset: int


class ScenarioSelectRequest(BaseModel):
    """Switch active educational simulation scenario."""

    model_config = ConfigDict(extra="forbid")

    scenario_key: MonitoringScenarioKey


class MonitoringResetRequest(BaseModel):
    """Reset institution/demo workspace M7 simulations cleanly."""

    model_config = ConfigDict(extra="forbid")

    confirm: bool


class ExposureReviewRequest(BaseModel):
    """Mark or reopen a fictional account exposure finding."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    review_status: ExposureReviewStatus
    review_note: str | None = Field(default=None, max_length=1000)


class EventReviewRequest(BaseModel):
    """Review or dismiss a simulated security event."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    action: Literal["review", "dismiss"]
    note: str | None = Field(default=None, max_length=1000)
    dismiss_reason: str | None = Field(default=None, max_length=1000)


class CreateDemoIncidentRequest(BaseModel):
    """Explicit confirmation to create a linked demonstration incident inside a demo workspace."""

    model_config = ConfigDict(extra="forbid")

    confirm: bool


class EventCreateIncidentResponse(BaseModel):
    """Outcome of converting a reviewed synthetic event into a demo incident."""

    model_config = ConfigDict(extra="forbid")

    message: str
    event: MonitoringEventItem
    incident_id: str
    incident_reference: str
