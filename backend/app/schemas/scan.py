"""Pydantic schemas for standalone threat scanning, user history, and model metadata."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.enums import ScanInputType
from app.services.analysis_service import (
    AnalysisCategory,
    AnalysisClassification,
    AnalysisSignal,
)


class ScanRequest(BaseModel):
    """Input payload for POST /api/scan; requires at least content or url."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    content: str | None = Field(default=None, max_length=10_000)
    url: str | None = Field(default=None, max_length=2_048)

    @field_validator("content", "url")
    @classmethod
    def normalize_blank_to_none(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if "\x00" in cleaned:
            raise ValueError("Null bytes are not permitted in scan input.")
        return cleaned

    @field_validator("url")
    @classmethod
    def validate_safe_url_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        lowered = value.lower()
        if lowered.startswith(("javascript:", "data:", "vbscript:")):
            raise ValueError("Unsupported URL scheme.")
        if any(ch.isspace() for ch in value):
            raise ValueError("URL must not contain whitespace characters.")
        return value

    @model_validator(mode="after")
    def require_at_least_one_input(self) -> "ScanRequest":
        if self.content is None and self.url is None:
            raise ValueError("Provide either content or url to scan.")
        return self


class ScanResultResponse(BaseModel):
    """Result returned when executing a new standalone scan."""

    model_config = ConfigDict(extra="forbid")

    id: str
    input_type: ScanInputType
    input_preview: str
    input_sha256: str
    category: AnalysisCategory = "none"
    risk_score: int = Field(ge=0, le=100)
    threat_score: int = Field(default=0, ge=0, le=100)
    classification: AnalysisClassification
    signals: list[AnalysisSignal]
    recommendations: list[str]
    explanation: str
    model_version: str
    threat_model_version: str = "rules-only"
    disclaimer: str
    truncated: bool = False
    warnings: list[str] = Field(default_factory=list)
    created_at: datetime


class ScanHistoryItem(BaseModel):
    """Persisted scan summary returned in the user's personal scan history."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    input_type: ScanInputType
    input_preview: str
    input_sha256: str
    category: str | None = None
    risk_score: int
    threat_score: int | None = None
    classification: str
    signals: list[AnalysisSignal]
    explanation: str
    model_version: str
    created_at: datetime


class PaginatedScanHistoryResponse(BaseModel):
    """Paginated standalone scan history scoped strictly to the authenticated user."""

    items: list[ScanHistoryItem]
    total: int
    limit: int
    offset: int


class ModelInfoResponse(BaseModel):
    """Admin-only transparency metadata about loaded ML threat models and metrics."""

    model_version: str
    threat_model_version: str = "rules-only"
    data_source: str
    models_loaded: dict[str, bool] = Field(default_factory=dict)
    degraded_mode: bool = False
    degraded_reason: str | None = None
    dataset_names: dict[str, str]
    trained_at: str | None = None
    feature_set: str | None = None
    feature_names: list[str] = Field(default_factory=list)
    removed_features: list[str] = Field(default_factory=list)
    removal_reason: str | None = None
    metrics: dict[str, Any]
