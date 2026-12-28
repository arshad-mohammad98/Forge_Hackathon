"""Pydantic schemas for registration, email verification, and authentication."""

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.enums import AccountStatus, UserRole

_EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$")
MIN_PASSWORD_LENGTH = 10


def _validate_and_normalize_email(value: str) -> str:
    """Validate basic email syntax and normalize to lowercase."""
    normalized = value.strip().lower()
    if (
        not normalized
        or len(normalized) > 320
        or ".." in normalized
        or not _EMAIL_PATTERN.match(normalized)
    ):
        raise ValueError("Enter a valid email address.")
    return normalized


def _validate_password_complexity(value: str) -> str:
    """Enforce minimum password length with at least one letter and one number."""
    if len(value) < MIN_PASSWORD_LENGTH:
        raise ValueError(
            f"Password must be at least {MIN_PASSWORD_LENGTH} characters."
        )
    if not any(ch.isalpha() for ch in value):
        raise ValueError("Password must contain at least one letter.")
    if not any(ch.isdigit() for ch in value):
        raise ValueError("Password must contain at least one number.")
    return value


class _BaseRegisterRequest(BaseModel):
    """Shared registration fields and validation rules across roles."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    full_name: str = Field(min_length=2, max_length=255)
    email: str = Field(min_length=5, max_length=320)
    password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=128)
    confirm_password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=128)
    institution_id: str = Field(min_length=1, max_length=36)
    phone: str | None = Field(default=None, max_length=32)
    ai_redacted_llm_consent: bool = False
    optional_analytics_consent: bool = False
    is_minor: bool = False
    guardian_consent_confirmed: bool = False
    guardian_email: str | None = Field(default=None, max_length=320)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        return _validate_and_normalize_email(value)

    @field_validator("guardian_email")
    @classmethod
    def validate_optional_guardian_email(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return None
        return _validate_and_normalize_email(value)

    @field_validator("phone")
    @classmethod
    def normalize_optional_phone(cls, value: str | None) -> str | None:
        if value == "":
            return None
        return value

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        return _validate_password_complexity(value)

    @model_validator(mode="after")
    def validate_passwords_match(self) -> "_BaseRegisterRequest":
        if self.password != self.confirm_password:
            raise ValueError("confirm_password must match password.")
        if self.is_minor:
            if not self.guardian_consent_confirmed:
                raise ValueError(
                    "Parent or guardian consent confirmation is required to register an under-18 account."
                )
            if self.ai_redacted_llm_consent or self.optional_analytics_consent:
                raise ValueError(
                    "Optional external AI sharing and optional tracking cannot be enabled for accounts under 18."
                )
        return self


class StudentRegister(_BaseRegisterRequest):
    """Request payload for student registration."""

    department_id: str = Field(min_length=1, max_length=36)
    enrollment_number: str = Field(min_length=2, max_length=100)
    course: str = Field(min_length=2, max_length=255)
    current_year: str = Field(min_length=1, max_length=64)
    semester: str = Field(min_length=1, max_length=64)
    terms_accepted: bool

    @field_validator("terms_accepted")
    @classmethod
    def validate_terms_accepted(cls, value: bool) -> bool:
        if not value:
            raise ValueError("You must accept the terms and privacy policy.")
        return value


class FacultyRegister(_BaseRegisterRequest):
    """Request payload for faculty registration."""

    department_id: str = Field(min_length=1, max_length=36)
    employee_id: str = Field(min_length=2, max_length=100)
    designation: str = Field(min_length=2, max_length=128)
    terms_accepted: bool | None = None


class AdminRegister(_BaseRegisterRequest):
    """Request payload for invitation-only institution administrator registration."""

    department_id: str | None = Field(default=None, min_length=1, max_length=36)
    employee_id: str = Field(min_length=2, max_length=100)
    designation: str = Field(min_length=2, max_length=128)
    invitation_code: str = Field(min_length=4, max_length=128)
    terms_accepted: bool | None = None


class VerifyEmailRequest(BaseModel):
    """Request payload for verifying an account email address."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    token: str = Field(min_length=16, max_length=256)


class ResendVerificationRequest(BaseModel):
    """Request payload for resending an email verification link."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    email: str = Field(min_length=5, max_length=320)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        return _validate_and_normalize_email(value)


class LoginRequest(BaseModel):
    """Request payload for user login."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    email: str = Field(min_length=5, max_length=320)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        return _validate_and_normalize_email(value)


class ChangePasswordRequest(BaseModel):
    """Request payload for changing an authenticated user's password."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=128)
    confirm_new_password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=128)

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, value: str) -> str:
        return _validate_password_complexity(value)

    @model_validator(mode="after")
    def validate_confirm_matches(self) -> "ChangePasswordRequest":
        if self.new_password != self.confirm_new_password:
            raise ValueError("confirm_new_password must match new_password.")
        return self


class UserSummary(BaseModel):
    """Safe user profile summary containing no password or token hashes."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    institution_id: str | None
    department_id: str | None
    role: UserRole
    status: AccountStatus
    full_name: str
    email: str
    email_verified: bool
    is_demo: bool = False
    is_evaluation: bool = False
    phone: str | None
    consented_at: datetime | None = None
    ai_redacted_llm_consent: bool = False
    optional_analytics_consent: bool = False
    is_minor: bool = False
    guardian_consent_confirmed: bool = False
    consent_withdrawn_at: datetime | None = None
    last_login_at: datetime | None
    created_at: datetime


class LoginResponse(BaseModel):
    """Access token response; refresh token is delivered strictly via httpOnly cookie."""

    access_token: str
    token_type: str = "bearer"
    user: UserSummary


class LoginHistoryItem(BaseModel):
    """Login attempt entry exposed to the authenticated user."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    email_attempted: str
    success: bool
    ip_address: str | None
    user_agent: str | None
    created_at: datetime


class RegisterResponse(BaseModel):
    """Safe registration response containing no secrets or hashes."""

    message: str
    status: AccountStatus
    role: UserRole
    email_delivery_status: Literal["sent", "queued", "failed"] = "sent"
    email_delivery_tracking_id: str | None = None


class VerificationDeliveryStatusResponse(BaseModel):
    """Non-PII delivery status response for a recently created registration."""

    status: Literal["queued", "sent", "failed"]


class VerifyEmailResponse(BaseModel):
    """Response returned after email verification succeeds."""

    message: str
    status: AccountStatus


class MessageResponse(BaseModel):
    """Generic message response preventing account enumeration."""

    message: str


class EvaluationDepartmentItem(BaseModel):
    """Department choice exposed for personal-email evaluation signup."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str


class EvaluationConfigResponse(BaseModel):
    """Public configuration for personal-email evaluation registration."""

    enabled: bool
    institution_name: str | None = None
    departments: list[EvaluationDepartmentItem] = []
    allow_attachments: bool = False
    allow_external_llm: bool = False


class EvaluationRegister(BaseModel):
    """Strict schema for personal-email evaluation student registration."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    full_name: str = Field(min_length=2, max_length=150)
    email: str
    department_id: str = Field(min_length=1, max_length=36)
    password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=128)
    confirm_password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=128)
    accepted_notice: bool
    ai_redacted_llm_consent: bool = False
    optional_analytics_consent: bool = False
    is_minor: bool = False
    guardian_consent_confirmed: bool = False
    guardian_email: str | None = Field(default=None, max_length=320)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return _validate_and_normalize_email(value)

    @field_validator("guardian_email")
    @classmethod
    def validate_optional_guardian_email(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return None
        return _validate_and_normalize_email(value)

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        return _validate_password_complexity(value)

    @model_validator(mode="after")
    def validate_registration_rules(self) -> "EvaluationRegister":
        if self.password != self.confirm_password:
            raise ValueError("confirm_password must match password.")
        if not self.accepted_notice:
            raise ValueError(
                "You must accept the hackathon evaluation terms and notice to register."
            )
        if self.is_minor:
            if not self.guardian_consent_confirmed:
                raise ValueError(
                    "Parent or guardian consent confirmation is required to register an under-18 account."
                )
            if self.ai_redacted_llm_consent or self.optional_analytics_consent:
                raise ValueError(
                    "Optional external AI sharing and optional tracking cannot be enabled for accounts under 18."
                )
        return self


class ForgotPasswordRequest(BaseModel):
    """Request schema for initiating a password reset link without account enumeration."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    email: str

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return _validate_and_normalize_email(value)


class ResetPasswordRequest(BaseModel):
    """Request schema for completing a single-use token password reset."""

    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=10, max_length=512)
    new_password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=128)
    confirm_new_password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=128)

    @field_validator("token")
    @classmethod
    def strip_token(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 10:
            raise ValueError("Reset token is invalid.")
        return cleaned

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, value: str) -> str:
        return _validate_password_complexity(value)

    @model_validator(mode="after")
    def validate_confirm_matches(self) -> "ResetPasswordRequest":
        if self.new_password != self.confirm_new_password:
            raise ValueError("confirm_new_password must match new_password.")
        return self
