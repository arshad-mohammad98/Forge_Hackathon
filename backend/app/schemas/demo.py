"""Pydantic schemas for the isolated Interactive Judge Demo Environment."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.enums import UserRole
from app.schemas.auth import UserSummary


class DemoConfigResponse(BaseModel):
    """Public non-sensitive configuration metadata for the /demo landing experience."""

    enabled: bool
    ttl_minutes: int
    allow_attachments: bool
    allow_external_llm: bool


class DemoStartRequest(BaseModel):
    """Request payload to start an isolated demo workspace for a chosen role."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    role: UserRole
    idempotency_key: str | None = Field(default=None, max_length=64)

    @field_validator("idempotency_key")
    @classmethod
    def normalize_idempotency_key(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return None
        return value


class DemoSwitchRoleRequest(BaseModel):
    """Request payload to switch active role inside the current demo workspace."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    role: UserRole


class DemoResetRequest(BaseModel):
    """Explicit confirmation payload required to reset the judge's demo workspace."""

    model_config = ConfigDict(extra="forbid")

    confirm: Literal[True]


class DemoDepartmentItem(BaseModel):
    """Department belonging to the current judge's isolated demo institution."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    institution_id: str
    name: str


class DemoWorkspaceSessionInfo(BaseModel):
    """Active isolated workspace metadata returned to the frontend demo toolbar."""

    workspace_id: str
    institution_id: str
    institution_name: str
    current_role: UserRole
    expires_at: datetime
    ttl_remaining_seconds: int
    active_user_email: str
    available_roles: list[UserRole]


class DemoStartResponse(BaseModel):
    """Authenticated demo session payload issued upon start, switch-role, or reset."""

    access_token: str
    token_type: str = "bearer"
    user: UserSummary
    workspace: DemoWorkspaceSessionInfo


class DemoExitResponse(BaseModel):
    """Confirmation returned after ending a demo workspace session."""

    message: str
