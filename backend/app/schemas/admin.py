"""Pydantic schemas for admin user management, invitations, and institution onboarding."""

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.auth import UserSummary

_DOMAIN_PATTERN = re.compile(r"^[a-z0-9.-]+\.[a-z]{2,}$")


class ReasonRequest(BaseModel):
    """Optional reason body for approval, rejection, suspension, or revocation."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    reason: str | None = Field(default=None, max_length=500)

    @field_validator("reason")
    @classmethod
    def normalize_empty_reason(cls, value: str | None) -> str | None:
        return None if value == "" else value


class UserActionResponse(BaseModel):
    """Response returned after an admin user status transition."""

    message: str
    user: UserSummary


class PaginatedUsersResponse(BaseModel):
    """Paginated user listing with zero password or token fields."""

    items: list[UserSummary]
    total: int
    limit: int
    offset: int


class AdminInvitationCreate(BaseModel):
    """Super-admin request to issue a single-use administrator invitation."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    institution_id: str = Field(min_length=1, max_length=36)
    designation: str | None = Field(default=None, max_length=128)
    expires_in_days: int = Field(default=7, ge=1, le=90)

    @field_validator("designation")
    @classmethod
    def normalize_designation(cls, value: str | None) -> str | None:
        return None if value == "" else value


class AdminInvitationCreatedResponse(BaseModel):
    """Returned once upon invitation creation; contains the plain code once only."""

    id: str
    institution_id: str
    designation: str | None
    expires_at: datetime
    invitation_code: str


class AdminInvitationListItem(BaseModel):
    """Safe invitation list view showing status without exposing code or hash."""

    id: str
    institution_id: str
    designation: str | None
    status: Literal["unused", "used", "expired"]
    expires_at: datetime
    used_at: datetime | None
    created_at: datetime


class PaginatedInvitationsResponse(BaseModel):
    """Paginated invitation listing."""

    items: list[AdminInvitationListItem]
    total: int
    limit: int
    offset: int


class InstitutionCreate(BaseModel):
    """Super-admin request to onboard a new educational institution."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(min_length=2, max_length=255)
    code: str = Field(min_length=2, max_length=64)
    email_domain: str = Field(min_length=3, max_length=255)

    @field_validator("code")
    @classmethod
    def normalize_code(cls, value: str) -> str:
        normalized = value.upper()
        if not re.match(r"^[A-Z0-9_-]+$", normalized):
            raise ValueError(
                "Institution code must contain only letters, numbers, hyphens, or underscores."
            )
        return normalized

    @field_validator("email_domain")
    @classmethod
    def normalize_domain(cls, value: str) -> str:
        normalized = value.lstrip("@").lower()
        if ".." in normalized or not _DOMAIN_PATTERN.match(normalized):
            raise ValueError("Enter a valid institution email domain (e.g. demo-it.edu).")
        return normalized


class InstitutionDetail(BaseModel):
    """Institution details returned to super admins."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    code: str
    email_domain: str
    is_active: bool
    created_at: datetime
    updated_at: datetime


class DepartmentsCreate(BaseModel):
    """Super-admin request to add one or multiple departments to an institution."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=2, max_length=255)
    names: list[str] | None = Field(default=None, min_length=1, max_length=50)

    @model_validator(mode="after")
    def validate_at_least_one(self) -> "DepartmentsCreate":
        if not self.name and not self.names:
            raise ValueError("Provide either 'name' or 'names'.")
        return self

    def resolved_names(self) -> list[str]:
        """Return deduplicated non-empty department names preserving order."""
        raw: list[str] = []
        if self.name:
            raw.append(self.name)
        if self.names:
            raw.extend(self.names)

        seen: set[str] = set()
        result: list[str] = []
        for item in raw:
            cleaned = item.strip()
            if len(cleaned) < 2:
                raise ValueError("Each department name must be at least 2 characters.")
            key = cleaned.lower()
            if key not in seen:
                seen.add(key)
                result.append(cleaned)
        return result
