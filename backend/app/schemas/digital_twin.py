"""Strict Pydantic schemas for Module M8 Campus Digital Twin & Resilience Simulator."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import IncidentSeverity, MonitoringScenarioKey

DigitalTwinScenarioKey = Literal[
    "normal_baseline",
    "phishing_awareness",
    "portal_unavailability",
    "unusual_auth_activity",
    "exam_disruption",
    "comms_interruption",
]

DigitalTwinAuditEventType = Literal[
    "simulation_started",
    "decision_recorded",
    "simulation_completed",
    "scenario_replayed",
]


class DigitalTwinScenarioPreset(BaseModel):
    """Metadata descriptor for one educational resilience simulation scenario."""

    model_config = ConfigDict(extra="forbid")

    key: DigitalTwinScenarioKey
    title: str
    category: str
    severity: IncidentSeverity
    summary: str
    linked_m7_scenario: MonitoringScenarioKey
    duration_seconds_estimate: int
    safety_note: str


class DigitalTwinCrossLinkIncident(BaseModel):
    """Sanitized synthetic Judge Demo incident reference linked to Digital Twin."""

    model_config = ConfigDict(extra="forbid")

    id: str
    reference: str
    type: str
    severity: str
    status: str
    preview: str


class DigitalTwinCrossLinkInvestigation(BaseModel):
    """Sanitized synthetic Judge Demo M5 investigation reference."""

    model_config = ConfigDict(extra="forbid")

    id: str
    reference: str
    title: str
    priority: str
    review_status: str


class DigitalTwinContextResponse(BaseModel):
    """Server-verified admin context and safe demo workspace cross-links for M8."""

    model_config = ConfigDict(extra="forbid")

    environment_label: Literal["Campus Digital Twin — Simulated Environment"] = (
        "Campus Digital Twin — Simulated Environment"
    )
    simulated_environment: bool = True
    synthetic_scope_note: str
    institution_id: str
    institution_name: str
    is_demo: bool
    recommended_scenario: DigitalTwinScenarioKey
    active_m7_scenario: MonitoringScenarioKey | None
    available_scenarios: list[DigitalTwinScenarioPreset]
    incident_count: int
    investigation_count: int
    m7_open_events_count: int
    linked_demo_incidents: list[DigitalTwinCrossLinkIncident]
    linked_demo_investigations: list[DigitalTwinCrossLinkInvestigation]


class DigitalTwinAuditRequest(BaseModel):
    """Bounded non-PII payload recording educational simulation milestones."""

    model_config = ConfigDict(extra="forbid")

    event_type: DigitalTwinAuditEventType
    scenario_key: DigitalTwinScenarioKey
    decision_id: str | None = Field(
        default=None,
        max_length=64,
        pattern=r"^[a-z0-9_-]{2,64}$",
    )
    decision_label: str | None = Field(default=None, max_length=120)
    recovery_score: int | None = Field(default=None, ge=0, le=100)


class DigitalTwinAuditResponse(BaseModel):
    """Confirmation of recorded educational simulation audit entry."""

    model_config = ConfigDict(extra="forbid")

    recorded: bool
    action: str
    scenario_key: DigitalTwinScenarioKey
