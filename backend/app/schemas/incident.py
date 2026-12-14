"""Pydantic schemas for incident submission, reporter views, and admin workflows."""

from datetime import datetime
from typing import Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.enums import (
    IncidentEventType,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    NoteVisibility,
    ResolutionOutcome,
    UserRole,
)
from app.services.analysis_service import AnalysisSignal, DISCLAIMER_TEXT

MAX_SUSPICIOUS_URL_LENGTH = 2048


class IncidentCreatePayload(BaseModel):
    """Validated text/form inputs for submitting an incident report."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    type: IncidentType
    description: str = Field(min_length=10, max_length=5000)
    suspicious_url: str | None = Field(default=None, max_length=MAX_SUSPICIOUS_URL_LENGTH)

    @field_validator("suspicious_url")
    @classmethod
    def validate_suspicious_url(cls, value: str | None) -> str | None:
        """Accept http/https URLs up to 2048 chars with zero embedded credentials."""
        if value is None or value == "":
            return None
        if len(value) > MAX_SUSPICIOUS_URL_LENGTH:
            raise ValueError(
                f"suspicious_url must not exceed {MAX_SUSPICIOUS_URL_LENGTH} characters."
            )
        if any(ch.isspace() or ord(ch) < 32 for ch in value):
            raise ValueError("suspicious_url must not contain spaces or control characters.")

        parsed = urlsplit(value)
        if parsed.scheme.lower() not in {"http", "https"}:
            raise ValueError("suspicious_url must use http or https.")
        if parsed.username is not None or parsed.password is not None or "@" in parsed.netloc:
            raise ValueError("suspicious_url must not include embedded credentials.")
        if not parsed.hostname:
            raise ValueError("suspicious_url must include a valid host.")
        return value


class IncidentCreateResponse(BaseModel):
    """Minimal safe response returned after incident creation."""

    id: str
    reference: str
    status: IncidentStatus
    severity: IncidentSeverity
    type: IncidentType
    attachment_count: int
    created_at: datetime


class IncidentAttachmentPublic(BaseModel):
    """Safe attachment metadata exposing no stored filenames or disk paths."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    original_filename: str
    content_type: str
    size_bytes: int
    created_at: datetime


class ReporterIncidentNote(BaseModel):
    """Reporter-safe plain-text note (visibility strictly restricted to reporter_visible)."""

    id: str
    author_name: str
    body: str
    visibility: Literal[NoteVisibility.REPORTER_VISIBLE]
    created_at: datetime


class ReporterIncidentEvent(BaseModel):
    """Reporter-safe incident timeline entry (status changes and resolution only)."""

    id: str
    event_type: Literal[
        IncidentEventType.STATUS_CHANGED,
        IncidentEventType.RESOLVED,
        IncidentEventType.REOPENED,
    ]
    from_value: str | None
    to_value: str | None
    created_at: datetime


class ReporterIncidentSummary(BaseModel):
    """Reporter-safe incident summary omitting internal notes and AI internals."""

    id: str
    reference: str
    type: IncidentType
    description: str
    suspicious_url: str | None
    severity: IncidentSeverity
    status: IncidentStatus
    department_id: str | None
    assignee_name: str | None
    resolution_summary: str | None
    resolution_outcome: ResolutionOutcome | None
    resolved_at: datetime | None
    closed_at: datetime | None
    attachment_count: int
    created_at: datetime
    updated_at: datetime


class ReporterIncidentDetail(ReporterIncidentSummary):
    """Reporter-safe incident detail view with visible notes and filtered timeline."""

    priority_notice: str | None = None
    attachments: list[IncidentAttachmentPublic]
    notes: list[ReporterIncidentNote]
    timeline: list[ReporterIncidentEvent]


class PaginatedReporterIncidentsResponse(BaseModel):
    """Paginated list of a reporter's own incidents."""

    items: list[ReporterIncidentSummary]
    total: int
    limit: int
    offset: int


class AdminIncidentNote(BaseModel):
    """Full investigation note visible to institution admins."""

    id: str
    incident_id: str
    author_id: str
    author_name: str
    author_email: str
    body: str
    visibility: NoteVisibility
    created_at: datetime


class AdminIncidentEvent(BaseModel):
    """Full per-incident lifecycle event visible to institution admins."""

    id: str
    incident_id: str
    actor_id: str | None
    actor_name: str | None
    event_type: IncidentEventType
    from_value: str | None
    to_value: str | None
    created_at: datetime


class AdminIncidentListItem(BaseModel):
    """Admin-scoped incident queue row including reporter and department info."""

    id: str
    institution_id: str
    reference: str
    reporter_id: str
    reporter_name: str
    reporter_email: str
    department_id: str | None
    department_name: str | None
    type: IncidentType
    description: str
    suspicious_url: str | None
    severity: IncidentSeverity
    status: IncidentStatus
    assignee_id: str | None
    assignee_name: str | None
    resolution_summary: str | None
    resolution_outcome: ResolutionOutcome | None
    resolved_at: datetime | None
    closed_at: datetime | None
    attachment_count: int
    created_at: datetime
    updated_at: datetime


class PaginatedAdminIncidentsResponse(BaseModel):
    """Paginated list of institution incidents for admin triage."""

    items: list[AdminIncidentListItem]
    total: int
    limit: int
    offset: int


class AdminIncidentAIAnalysis(BaseModel):
    """Advisory AI threat assessment exposed strictly to institution admins."""

    category: str | None = None
    score: int | None = None
    threat_score: int | None = None
    classification: str | None = None
    signals: list[AnalysisSignal] = Field(default_factory=list)
    summary: str | None = None
    model_version: str | None = None
    threat_model_version: str | None = None
    disclaimer: str = DISCLAIMER_TEXT


class AdminIncidentDetail(BaseModel):
    """Full institution-admin incident detail including internal notes and events."""

    id: str
    institution_id: str
    reference: str
    reporter_id: str
    reporter_name: str
    reporter_email: str
    reporter_role: UserRole
    department_id: str | None
    department_name: str | None
    type: IncidentType
    description: str
    suspicious_url: str | None
    severity: IncidentSeverity
    status: IncidentStatus
    assignee_id: str | None
    assignee_name: str | None
    resolution_summary: str | None
    resolution_outcome: ResolutionOutcome | None
    resolved_at: datetime | None
    closed_at: datetime | None
    category: str | None = None
    ai_risk_score: int | None
    threat_score: int | None = None
    ai_classification: str | None
    ai_signals: list[AnalysisSignal] = Field(default_factory=list)
    ai_summary: str | None
    ai_model_version: str | None = None
    ai_disclaimer: str = DISCLAIMER_TEXT
    ai_analysis: AdminIncidentAIAnalysis
    attachments: list[IncidentAttachmentPublic]
    notes: list[AdminIncidentNote]
    events: list[AdminIncidentEvent]
    created_at: datetime
    updated_at: datetime


class IncidentAssignRequest(BaseModel):
    """Admin request to assign an incident to a same-institution active admin or unassign."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    assignee_id: str | None = Field(default=None, max_length=36)

    @field_validator("assignee_id")
    @classmethod
    def normalize_empty_assignee(cls, value: str | None) -> str | None:
        return None if value == "" else value


class IncidentSeverityUpdateRequest(BaseModel):
    """Admin request to override incident severity with a required reason."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    severity: IncidentSeverity
    reason: str = Field(min_length=3, max_length=1000)


class IncidentStatusUpdateRequest(BaseModel):
    """Admin request to transition incident status and supply resolution details when resolving."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    status: IncidentStatus
    resolution_summary: str | None = Field(default=None, max_length=5000)
    resolution_outcome: ResolutionOutcome | None = None

    @field_validator("resolution_summary")
    @classmethod
    def normalize_empty_summary(cls, value: str | None) -> str | None:
        return None if value == "" else value


class AdminNoteCreateRequest(BaseModel):
    """Admin request to append a plain-text internal or reporter-visible note."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    body: str = Field(min_length=1, max_length=5000)
    visibility: NoteVisibility = NoteVisibility.INTERNAL


class ReporterNoteCreateRequest(BaseModel):
    """Reporter request to append a plain-text follow-up note (visibility forced server-side)."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    body: str = Field(min_length=1, max_length=5000)
