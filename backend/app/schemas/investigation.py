"""Strict Pydantic schemas for Module M5 AI Security Analyst & Human Approval Workflow."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.models.enums import (
    ApprovalDecisionAction,
    EvidenceCategory,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    InvestigationPriority,
    InvestigationReviewStatus,
    InvestigationSourceType,
    RecommendationStatus,
)
from app.schemas.threat_graph import TimeRangeOption


class InvestigationCreateRequest(BaseModel):
    """Authorized request payload to generate a new investigation brief from backend evidence."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    source_type: InvestigationSourceType
    incident_id: str | None = Field(default=None, max_length=36)
    campaign_id: str | None = Field(default=None, max_length=80)
    incident_ids: list[str] | None = Field(default=None, max_length=25)
    time_range: TimeRangeOption = "30d"
    allow_external_ai: bool = False

    @model_validator(mode="after")
    def validate_source_fields(self) -> "InvestigationCreateRequest":
        if self.source_type == InvestigationSourceType.INCIDENT:
            if not self.incident_id or not self.incident_id.strip():
                raise ValueError("incident_id is required when source_type is 'incident'.")
        elif self.source_type == InvestigationSourceType.CAMPAIGN:
            if not self.campaign_id or not self.campaign_id.strip():
                raise ValueError("campaign_id is required when source_type is 'campaign'.")
        elif self.source_type == InvestigationSourceType.INCIDENT_SET:
            cleaned = [x.strip() for x in (self.incident_ids or []) if x and x.strip()]
            if not cleaned:
                raise ValueError(
                    "At least one incident_id is required when source_type is 'incident_set'."
                )
            self.incident_ids = list(dict.fromkeys(cleaned))
        return self


class InvestigationRegenerateRequest(BaseModel):
    """Request to regenerate an investigation brief while preserving prior versions."""

    model_config = ConfigDict(extra="forbid")

    allow_external_ai: bool = False
    time_range: TimeRangeOption = "90d"


class SubmitRecommendationsRequest(BaseModel):
    """Submit reviewed draft or revision-requested recommendations to the human approval queue."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    recommendation_ids: list[str] = Field(min_length=1, max_length=20)
    submission_note: str | None = Field(default=None, max_length=500)


class ApprovalDecisionRequest(BaseModel):
    """Explicit confirmed administrator decision on a queued recommendation."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    confirm: bool
    reason: str | None = Field(default=None, max_length=1000)
    expected_decision_version: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def validate_confirmed(self) -> "ApprovalDecisionRequest":
        if not self.confirm:
            raise ValueError("Explicit confirmation is required before recording a decision.")
        return self


class EvidenceEntryPublic(BaseModel):
    """Normalized investigation evidence entry categorized to separate fact from inference."""

    model_config = ConfigDict(extra="forbid")

    id: str
    investigation_version: int
    incident_id: str | None = None
    incident_reference: str | None = None
    category: EvidenceCategory
    source_channel: str
    indicator_code: str
    label: str
    summary: str
    confidence: str | None = None
    weight: int | None = None
    sanitized_indicator: str | None = None
    department_name: str | None = None
    observed_at: datetime | None = None


class RelatedIncidentSummaryItem(BaseModel):
    """Sanitized source/related incident summary grounded in real institution records."""

    model_config = ConfigDict(extra="forbid")

    id: str
    reference: str
    type: IncidentType
    severity: IncidentSeverity
    status: IncidentStatus
    ai_risk_score: int | None = None
    threat_score: int | None = None
    ai_classification: str | None = None
    category: str | None = None
    department_name: str | None = None
    created_at: datetime
    relationship_summary: str


class MlRiskScoreOverview(BaseModel):
    """Aggregated ML classification overview derived strictly from backend incident records."""

    model_config = ConfigDict(extra="forbid")

    highest_risk_score: int | None = None
    average_risk_score: float | None = None
    highest_threat_score: int | None = None
    dominant_classification: str
    dominant_category: str
    scored_incident_count: int = 0
    total_incident_count: int = 0
    per_incident_scores: list[dict[str, Any]] = Field(default_factory=list)


class RecommendationItem(BaseModel):
    """Server-controlled defensive recommendation item awaiting review or decision."""

    model_config = ConfigDict(extra="forbid")

    id: str
    reference: str
    investigation_id: str
    investigation_reference: str
    investigation_title: str
    investigation_version: int
    catalog_key: str
    title: str
    explanation: str
    supporting_evidence_refs: list[str]
    suggested_priority: InvestigationPriority
    expected_benefit: str
    limitations: str
    approval_status: RecommendationStatus
    submitted_by_name: str | None = None
    submitted_at: datetime | None = None
    submission_note: str | None = None
    decision_version: int
    decided_by_name: str | None = None
    decided_at: datetime | None = None
    latest_decision_reason: str | None = None
    is_execution_advisory: bool = True
    requires_new_review: bool = False
    created_at: datetime
    updated_at: datetime


class ApprovalDecisionItem(BaseModel):
    """Immutable decision audit record for one review step."""

    model_config = ConfigDict(extra="forbid")

    id: str
    investigation_id: str
    investigation_reference: str
    investigation_version: int
    recommendation_id: str
    recommendation_reference: str
    recommendation_title: str
    reviewer_id: str | None = None
    reviewer_name: str
    action: ApprovalDecisionAction
    previous_status: RecommendationStatus
    new_status: RecommendationStatus
    reason: str | None = None
    decision_seq: int
    created_at: datetime


class InvestigationVersionSnapshot(BaseModel):
    """Immutable preserved summary of a prior investigation version."""

    model_config = ConfigDict(extra="forbid")

    version: int
    generated_at: datetime
    generated_by_name: str | None = None
    title: str
    priority: InvestigationPriority
    priority_score: int
    why_this_priority: str
    threat_classification: str
    analysis_method: str
    model_version: str
    executive_summary: str
    potential_impact: str
    ml_risk_scores: dict[str, Any] = Field(default_factory=dict)
    shared_indicators: list[str] = Field(default_factory=list)
    affected_departments: list[str] = Field(default_factory=list)
    false_positive_explanations: list[str] = Field(default_factory=list)
    uncertainty_limitations: str


class ExternalAiEligibilityStatus(BaseModel):
    """Transparent indicator of whether external Gemini analysis is permitted."""

    model_config = ConfigDict(extra="forbid")

    permitted: bool
    reason: str
    active_mode: str


class InvestigationListItem(BaseModel):
    """Compact investigation summary shown in the AI Analyst history pane."""

    model_config = ConfigDict(extra="forbid")

    id: str
    reference: str
    title: str
    source_type: InvestigationSourceType
    source_campaign_id: str | None = None
    source_incident_count: int
    version: int
    priority: InvestigationPriority
    priority_score: int
    review_status: InvestigationReviewStatus
    is_outdated: bool
    outdated_reason: str | None = None
    threat_classification: str
    analysis_method: str
    pending_recommendation_count: int
    draft_recommendation_count: int
    approved_recommendation_count: int
    affected_departments: list[str] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class InvestigationSummaryMetrics(BaseModel):
    """Real database metrics displayed across the AI Analyst top cards."""

    model_config = ConfigDict(extra="forbid")

    active_investigations: int = 0
    high_priority_investigations: int = 0
    pending_recommendations: int = 0
    reviewed_investigations: int = 0
    draft_recommendations: int = 0


class PaginatedInvestigationsResponse(BaseModel):
    """Paginated institution-scoped investigations with summary metrics."""

    model_config = ConfigDict(extra="forbid")

    items: list[InvestigationListItem]
    total: int
    limit: int
    offset: int
    summary: InvestigationSummaryMetrics


class InvestigationDetailResponse(BaseModel):
    """Full structured investigation brief separating facts, ML outputs, inferences, and actions."""

    model_config = ConfigDict(extra="forbid")

    id: str
    institution_id: str
    reference: str
    title: str
    source_type: InvestigationSourceType
    source_campaign_id: str | None = None
    source_incident_ids: list[str]
    source_incident_references: list[str]
    created_by_name: str | None = None
    version: int
    priority: InvestigationPriority
    priority_score: int
    why_this_priority: str
    review_status: InvestigationReviewStatus
    is_outdated: bool
    outdated_reason: str | None = None
    outdated_at: datetime | None = None
    threat_classification: str
    executive_summary: str
    ml_risk_scores: MlRiskScoreOverview
    observed_facts: list[EvidenceEntryPublic]
    ml_classifications: list[EvidenceEntryPublic]
    inferred_relationships: list[EvidenceEntryPublic]
    correlation_indicators: list[EvidenceEntryPublic]
    shared_indicators: list[str]
    related_incidents: list[RelatedIncidentSummaryItem]
    affected_departments: list[str]
    reporting_window_start: datetime | None = None
    reporting_window_end: datetime | None = None
    potential_impact: str
    possible_false_positives: list[str]
    uncertainty_limitations: str
    analysis_method: str
    model_version: str
    external_ai_eligibility: ExternalAiEligibilityStatus
    recommendations: list[RecommendationItem]
    approval_history: list[ApprovalDecisionItem]
    version_history: list[InvestigationVersionSnapshot]
    advisory_notice: str
    created_at: datetime
    updated_at: datetime
    reviewed_at: datetime | None = None


class ApprovalQueueCounts(BaseModel):
    """Tab counts across all submitted recommendations in the institution."""

    model_config = ConfigDict(extra="forbid")

    pending: int = 0
    approved: int = 0
    rejected: int = 0
    revision_requested: int = 0
    all: int = 0


class ApprovalQueueItem(BaseModel):
    """Queued recommendation with source investigation metadata and latest decision summary."""

    model_config = ConfigDict(extra="forbid")

    id: str
    reference: str
    investigation_id: str
    investigation_reference: str
    investigation_title: str
    investigation_version: int
    current_investigation_version: int
    investigation_priority: InvestigationPriority
    investigation_outdated: bool
    requires_new_review: bool
    source_campaign_id: str | None = None
    source_incident_ids: list[str]
    source_incident_references: list[str]
    affected_departments: list[str]
    evidence_summary: str
    catalog_key: str
    title: str
    explanation: str
    supporting_evidence_refs: list[str]
    suggested_priority: InvestigationPriority
    expected_benefit: str
    limitations: str
    approval_status: RecommendationStatus
    submitted_by_name: str | None = None
    submitted_at: datetime | None = None
    submission_note: str | None = None
    decision_version: int
    decided_by_name: str | None = None
    decided_at: datetime | None = None
    latest_decision_reason: str | None = None
    review_history: list[ApprovalDecisionItem] = Field(default_factory=list)
    is_execution_advisory: bool = True
    created_at: datetime
    updated_at: datetime


class PaginatedApprovalsResponse(BaseModel):
    """Paginated approval queue results and tab counters."""

    model_config = ConfigDict(extra="forbid")

    items: list[ApprovalQueueItem]
    total: int
    limit: int
    offset: int
    counts: ApprovalQueueCounts


class ApprovalDetailResponse(BaseModel):
    """Detailed single recommendation approval view with full evidence and audit history."""

    model_config = ConfigDict(extra="forbid")

    item: ApprovalQueueItem
    investigation_executive_summary: str
    investigation_why_this_priority: str
    investigation_analysis_method: str
    observed_facts: list[EvidenceEntryPublic]
    ml_classifications: list[EvidenceEntryPublic]
    inferred_relationships: list[EvidenceEntryPublic]
    advisory_notice: str
