"""Pydantic schemas for incident submission and scoped incident views."""

from datetime import datetime
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.enums import (
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    ResolutionOutcome,
)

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
    """Reporter-safe incident detail view with attachment metadata only."""

    attachments: list[IncidentAttachmentPublic]


class AdminIncidentDetail(BaseModel):
    """Institution-admin incident detail view (excludes notes until implemented in P3)."""

    id: str
    institution_id: str
    reference: str
    reporter_id: str
    reporter_name: str
    department_id: str | None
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
    ai_risk_score: int | None
    ai_classification: str | None
    ai_summary: str | None
    attachments: list[IncidentAttachmentPublic]
    created_at: datetime
    updated_at: datetime


class PaginatedReporterIncidentsResponse(BaseModel):
    """Paginated list of a reporter's own incidents."""

    items: list[ReporterIncidentSummary]
    total: int
    limit: int
    offset: int
