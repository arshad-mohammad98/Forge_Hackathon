"""Strict Pydantic schemas for the administrator-only Threat Correlation Graph (Module M4)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import IncidentSeverity, IncidentStatus, IncidentType

TimeRangeOption = Literal["24h", "7d", "30d", "90d"]
CorrelationConfidence = Literal["high", "medium", "low"]
GraphMinConfidenceFilter = Literal["all", "medium", "high"]
GraphNodeType = Literal[
    "incident",
    "domain",
    "message_pattern",
    "department",
    "potential_campaign",
]
GraphEdgeType = Literal[
    "shares_url",
    "shares_domain",
    "similar_message",
    "belongs_to_department",
    "associated_with_campaign",
]
EvidenceStrength = Literal["strong", "supporting", "contextual", "structural"]
EvidenceCode = Literal[
    "IDENTICAL_URL",
    "SAME_HOST",
    "HIGH_MESSAGE_SIMILARITY",
    "TEMPORAL_PROXIMITY",
    "STRUCTURAL_MEMBERSHIP",
]


class ThreatGraphFilters(BaseModel):
    """Echoed active filter parameters used to build the graph response."""

    model_config = ConfigDict(extra="forbid")

    time_range: TimeRangeOption = "30d"
    department_id: str | None = None
    severity: IncidentSeverity | None = None
    status: IncidentStatus | None = None
    min_confidence: GraphMinConfidenceFilter = "all"
    search: str | None = None


class EvidenceItem(BaseModel):
    """Explainable deterministic evidence entry backing a link or campaign."""

    model_config = ConfigDict(extra="forbid")

    code: EvidenceCode
    strength: EvidenceStrength
    weight: int = Field(ge=0, le=100)
    explanation: str
    related_incident_id: str | None = None
    related_incident_reference: str | None = None
    indicator_value: str | None = None


class RelatedIncidentBrief(BaseModel):
    """Sanitized peer reference and relationship explanation without reporter PII."""

    model_config = ConfigDict(extra="forbid")

    incident_id: str
    reference: str
    type: IncidentType
    category: str | None = None
    severity: IncidentSeverity
    status: IncidentStatus
    ai_risk_score: int | None = None
    department_name: str | None = None
    created_at: datetime
    confidence: CorrelationConfidence
    relationship_score: int = Field(ge=0, le=100)
    shared_indicators: list[str] = Field(default_factory=list)
    explanation: str
    evidence: list[EvidenceItem] = Field(default_factory=list)


class IncidentNodeDetail(BaseModel):
    """Sanitized incident investigation payload (zero PII, zero raw description text)."""

    model_config = ConfigDict(extra="forbid")

    id: str
    reference: str
    type: IncidentType
    category: str | None = None
    severity: IncidentSeverity
    status: IncidentStatus
    ai_risk_score: int | None = None
    threat_score: int | None = None
    ai_classification: str | None = None
    department_id: str | None = None
    department_name: str | None = None
    created_at: datetime
    sanitized_domains: list[str] = Field(default_factory=list)
    sanitized_urls: list[str] = Field(default_factory=list)
    pattern_terms: list[str] = Field(default_factory=list)
    related_incident_references: list[str] = Field(default_factory=list)
    related_incidents: list[RelatedIncidentBrief] = Field(default_factory=list)
    associated_campaign_ids: list[str] = Field(default_factory=list)
    associated_campaign_titles: list[str] = Field(default_factory=list)
    evidence: list[EvidenceItem] = Field(default_factory=list)


class DomainIncidentRef(BaseModel):
    """Compact sanitized incident row listed under a shared domain node."""

    model_config = ConfigDict(extra="forbid")

    id: str
    reference: str
    severity: IncidentSeverity
    status: IncidentStatus
    ai_risk_score: int | None = None
    department_name: str | None = None
    created_at: datetime
    sanitized_url: str | None = None


class DomainNodeDetail(BaseModel):
    """Sanitized investigation details for a shared reported domain node."""

    model_config = ConfigDict(extra="forbid")

    hostname: str
    incident_count: int = Field(ge=0)
    highest_risk_score: int | None = None
    department_names: list[str] = Field(default_factory=list)
    earliest_report_at: datetime | None = None
    latest_report_at: datetime | None = None
    sanitized_urls: list[str] = Field(default_factory=list)
    related_incidents: list[DomainIncidentRef] = Field(default_factory=list)


class MessagePatternNodeDetail(BaseModel):
    """Details for a deterministic text similarity pattern linking incidents."""

    model_config = ConfigDict(extra="forbid")

    pattern_id: str
    label: str
    key_terms: list[str] = Field(default_factory=list)
    incident_count: int = Field(ge=0)
    department_names: list[str] = Field(default_factory=list)
    earliest_report_at: datetime | None = None
    latest_report_at: datetime | None = None
    explanation: str
    related_incidents: list[DomainIncidentRef] = Field(default_factory=list)


class DepartmentNodeDetail(BaseModel):
    """Department aggregation node details scoped strictly to the tenant institution."""

    model_config = ConfigDict(extra="forbid")

    id: str
    name: str
    incident_count: int = Field(ge=0)
    highest_severity: IncidentSeverity | None = None
    highest_risk_score: int | None = None
    campaign_count: int = Field(ge=0)
    related_incidents: list[DomainIncidentRef] = Field(default_factory=list)


class CampaignDetail(BaseModel):
    """Explainable potential campaign cluster derived from deterministic rules."""

    model_config = ConfigDict(extra="forbid")

    id: str
    badge_label: Literal["Potential campaign"] = "Potential campaign"
    title: str
    category_summary: str
    evidence_summary: str
    uncertainty_explanation: str
    investigation_priority: Literal["high", "medium", "low"]
    incident_count: int = Field(ge=2)
    department_count: int = Field(ge=0)
    affected_departments: list[str] = Field(default_factory=list)
    highest_risk_score: int | None = None
    earliest_report_at: datetime
    latest_report_at: datetime
    shared_indicators: list[str] = Field(default_factory=list)
    relationship_evidence: list[EvidenceItem] = Field(default_factory=list)
    related_incidents: list[DomainIncidentRef] = Field(default_factory=list)


class GraphNode(BaseModel):
    """Single node rendered on the interactive threat correlation canvas."""

    model_config = ConfigDict(extra="forbid")

    id: str
    type: GraphNodeType
    label: str
    subtitle: str | None = None
    importance: int = Field(default=3, ge=1, le=10)
    incident: IncidentNodeDetail | None = None
    domain: DomainNodeDetail | None = None
    message_pattern: MessagePatternNodeDetail | None = None
    department: DepartmentNodeDetail | None = None
    campaign: CampaignDetail | None = None


class GraphEdge(BaseModel):
    """Directed/undirected explainable edge connecting two correlation graph nodes."""

    model_config = ConfigDict(extra="forbid")

    id: str
    source: str
    target: str
    type: GraphEdgeType
    label: str
    confidence: CorrelationConfidence
    score: int = Field(ge=0, le=100)
    explanation: str
    evidence: list[EvidenceItem] = Field(default_factory=list)


class ThreatGraphSummary(BaseModel):
    """Filtered summary metrics and truncation/limit diagnostics."""

    model_config = ConfigDict(extra="forbid")

    related_incidents: int = Field(ge=0)
    shared_indicators: int = Field(ge=0)
    potential_campaigns: int = Field(ge=0)
    affected_departments: int = Field(ge=0)
    total_matching_incidents: int = Field(ge=0)
    isolated_incidents: int = Field(ge=0)
    candidate_limit: int = Field(ge=1)
    node_limit: int = Field(ge=1)
    edge_limit: int = Field(ge=1)
    truncated_reasons: list[str] = Field(default_factory=list)
    disclaimer: str


class ThreatGraphResponse(BaseModel):
    """Full graph payload returned by GET /api/admin/threat-graph."""

    model_config = ConfigDict(extra="forbid")

    nodes: list[GraphNode] = Field(default_factory=list)
    edges: list[GraphEdge] = Field(default_factory=list)
    campaigns: list[CampaignDetail] = Field(default_factory=list)
    isolated_incidents: list[IncidentNodeDetail] = Field(default_factory=list)
    summary: ThreatGraphSummary
    filters: ThreatGraphFilters
    generated_at: datetime
    truncated: bool = False
    total_matching_incidents: int = Field(ge=0)


class ThreatGraphSummaryResponse(BaseModel):
    """Compact summary endpoint payload for dashboard cards or M5 AI Analyst previews."""

    model_config = ConfigDict(extra="forbid")

    summary: ThreatGraphSummary
    top_campaigns: list[CampaignDetail] = Field(default_factory=list)
    filters: ThreatGraphFilters
    generated_at: datetime


class IncidentCorrelationResponse(BaseModel):
    """Structured correlation neighborhood for a single institution incident."""

    model_config = ConfigDict(extra="forbid")

    incident: IncidentNodeDetail
    direct_relationships: list[RelatedIncidentBrief] = Field(default_factory=list)
    shared_domains: list[DomainNodeDetail] = Field(default_factory=list)
    shared_patterns: list[MessagePatternNodeDetail] = Field(default_factory=list)
    associated_campaigns: list[CampaignDetail] = Field(default_factory=list)
    limitations: str
    generated_at: datetime


class CampaignCorrelationResponse(BaseModel):
    """Detailed correlation breakdown for one potential campaign."""

    model_config = ConfigDict(extra="forbid")

    campaign: CampaignDetail
    pairwise_links: list[RelatedIncidentBrief] = Field(default_factory=list)
    limitations: str
    generated_at: datetime
