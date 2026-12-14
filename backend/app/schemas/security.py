"""Pydantic schemas for login anomaly detection, review workflow, and summaries."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.enums import AnomalyStatus


class AnomalySignalItem(BaseModel):
    """Interpretable signal contributing to a login anomaly alert."""

    model_config = ConfigDict(extra="forbid")

    code: str
    label: str
    severity_weight: int = Field(ge=0, le=100)
    evidence: str


class LoginAnomalyItem(BaseModel):
    """Admin-scoped login anomaly record."""

    id: str
    institution_id: str
    user_id: str | None
    user_name: str | None = None
    email_attempted: str
    anomaly_score: int = Field(ge=0, le=100)
    signals: list[AnomalySignalItem]
    status: AnomalyStatus
    detected_at: datetime
    reviewed_by: str | None = None
    reviewer_name: str | None = None
    reviewed_at: datetime | None = None
    review_note: str | None = None


class PaginatedLoginAnomaliesResponse(BaseModel):
    """Paginated login anomaly list for an institution."""

    items: list[LoginAnomalyItem]
    total: int
    limit: int
    offset: int


class LoginAnomalyReviewRequest(BaseModel):
    """Admin review decision for an open or reviewed login anomaly."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    status: Literal[AnomalyStatus.REVIEWED, AnomalyStatus.DISMISSED]
    note: str | None = Field(default=None, max_length=2000)

    @field_validator("note")
    @classmethod
    def normalize_empty_note(cls, value: str | None) -> str | None:
        return None if value == "" else value


class LoginAnomalyScanResponse(BaseModel):
    """Summary returned after an admin-triggered batch login anomaly scan."""

    scanned_attempts: int
    anomalies_created: int
    critical_alerts_sent: int
    used_isolation_forest: bool
    message: str


class SignalCountItem(BaseModel):
    """Count of login anomalies per signal code in the summary window."""

    code: str
    count: int


class LoginAnomalySummaryResponse(BaseModel):
    """Institution-scoped login anomaly counts over a trailing day window."""

    days: int
    total: int
    high_risk_count: int
    by_status: dict[str, int]
    by_signal: list[SignalCountItem]
