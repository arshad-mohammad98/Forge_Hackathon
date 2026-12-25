"""Pydantic schemas for privacy notice metadata, consent management, data export, erasure, and grievances."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.enums import GrievanceStatus, PrivacyRequestCategory


class ProcessingPurposeItem(BaseModel):
    """Single disclosed data processing purpose shown at collection and on /privacy."""

    key: str
    title: str
    description: str
    legal_basis: str
    optional: bool = False


class RetentionScheduleItem(BaseModel):
    """Documented retention rule entry for a category of stored records."""

    record_type: str
    retention_days: int
    purpose: str


class GrievanceOfficerInfo(BaseModel):
    """Accessible contact & SLA details for the Privacy & Grievance Officer."""

    name: str
    email: str | None = None
    privacy_contact_email: str | None = None
    grievance_portal_path: str = "/grievance"
    email_contact_configured: bool = False
    contact_note: str = ""
    response_sla_hours: int


class PrivacyPolicyResponse(BaseModel):
    """Public privacy notice and DPDP readiness disclosure payload."""

    policy_version: str
    legal_compliance_notice: str
    purposes: list[ProcessingPurposeItem]
    retention_schedule: list[RetentionScheduleItem]
    minor_protections: str
    ai_redaction_summary: str
    grievance_officer: GrievanceOfficerInfo


class UserConsentState(BaseModel):
    """Current consent & minor protection flags for an authenticated user."""

    core_processing_consented: bool
    consented_at: datetime | None
    ai_redacted_llm_consent: bool
    ai_redacted_llm_consented_at: datetime | None
    optional_analytics_consent: bool
    optional_analytics_consented_at: datetime | None
    consent_withdrawn_at: datetime | None
    is_minor: bool
    guardian_consent_confirmed: bool
    guardian_verification_status: Literal["not_applicable", "self_attested_unverified"] = (
        "not_applicable"
    )


class ConsentLedgerItem(BaseModel):
    """Immutable historical consent event belonging to the caller."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    purpose: str
    granted: bool
    policy_version: str
    source: str
    created_at: datetime


class PrivacyOverviewResponse(BaseModel):
    """Full signed-in privacy dashboard state for the caller."""

    policy_version: str
    legal_compliance_notice: str
    consents: UserConsentState
    recent_records: list[ConsentLedgerItem]
    retention_schedule: list[RetentionScheduleItem]
    grievance_officer: GrievanceOfficerInfo


class ConsentUpdateRequest(BaseModel):
    """Payload allowing a user to grant or withdraw optional unbundled consents."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    ai_redacted_llm_consent: bool | None = None
    optional_analytics_consent: bool | None = None
    source: str = Field(default="profile_controls", min_length=2, max_length=64)


class WithdrawConsentRequest(BaseModel):
    """Payload for withdrawing optional consents or withdrawing core processing consent."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    scope: Literal["optional", "all"] = "optional"
    current_password: str | None = Field(default=None, max_length=128)


class ConsentActionResponse(BaseModel):
    """Response confirming consent update or withdrawal."""

    message: str
    consents: UserConsentState
    revoked_session: bool = False


class ErasureRequest(BaseModel):
    """Explicit confirmation required before irreversible personal data erasure."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    confirm_phrase: Literal["DELETE MY DATA"]
    current_password: str = Field(min_length=1, max_length=128)


class ErasureResponse(BaseModel):
    """Response returned once personal data erasure finishes."""

    message: str
    erasure_mode: Literal["hard_deleted", "tombstone_anonymized"]
    purged_records: dict[str, int]


class PrivacyGrievanceCreateRequest(BaseModel):
    """Public or authenticated Data Principal rights/grievance submission."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    contact_name: str = Field(min_length=2, max_length=160)
    contact_email: str = Field(min_length=5, max_length=320)
    category: PrivacyRequestCategory
    details: str = Field(min_length=10, max_length=4000)
    institution_id: str | None = Field(default=None, max_length=36)

    @field_validator("contact_email")
    @classmethod
    def normalize_contact_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if "@" not in normalized or "." not in normalized.split("@", 1)[-1]:
            raise ValueError("Enter a valid contact email address.")
        return normalized


class PrivacyGrievanceItem(BaseModel):
    """Grievance record returned to the requester or scoped institution admin."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    reference: str
    institution_id: str | None
    category: PrivacyRequestCategory
    details: str
    status: GrievanceStatus
    resolution_note: str | None
    reviewed_at: datetime | None
    created_at: datetime
    updated_at: datetime


class AdminPrivacyGrievanceItem(PrivacyGrievanceItem):
    """Admin-scoped view including requester contact details inside their institution."""

    contact_name: str
    contact_email: str


class PaginatedAdminGrievancesResponse(BaseModel):
    """Paginated list of privacy grievances scoped to an admin's institution."""

    items: list[AdminPrivacyGrievanceItem]
    total: int
    limit: int
    offset: int


class GrievanceSubmitResponse(BaseModel):
    """Confirmation payload returned after grievance intake."""

    id: str
    reference: str
    status: GrievanceStatus
    response_sla_hours: int
    message: str


class GrievanceReviewRequest(BaseModel):
    """Admin / super_admin review decision on a privacy grievance."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    status: Literal[GrievanceStatus.IN_REVIEW, GrievanceStatus.RESOLVED]
    resolution_note: str = Field(min_length=5, max_length=2000)


class RetentionRunRequest(BaseModel):
    """Super-admin request to preview or apply configured retention windows."""

    model_config = ConfigDict(extra="forbid")

    dry_run: bool = True


class RetentionRunResponse(BaseModel):
    """Summary counts from running or previewing documented retention policies."""

    dry_run: bool
    applied_at: datetime
    counts: dict[str, int]


class PersonalDataExportPayload(BaseModel):
    """Structured JSON data export returned to the authenticated user."""

    exported_at: datetime
    policy_version: str
    legal_compliance_notice: str
    account: dict[str, Any]
    role_profile: dict[str, Any] | None
    consents: UserConsentState
    consent_history: list[ConsentLedgerItem]
    login_history: list[dict[str, Any]]
    scan_history: list[dict[str, Any]]
    reported_incidents: list[dict[str, Any]]
    notifications: list[dict[str, Any]]
    grievances: list[dict[str, Any]]
    awareness_progress: list[dict[str, Any]] = []
    awareness_quiz_attempts: list[dict[str, Any]] = []
