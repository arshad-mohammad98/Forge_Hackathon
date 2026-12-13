"""Pydantic schemas for the read-only audit log viewer."""

from datetime import datetime
from typing import Any

from pydantic import BaseModel


class AuditLogItem(BaseModel):
    """Read-only audit log record without sensitive token/password values."""

    id: str
    institution_id: str | None
    actor_user_id: str | None
    actor_name: str | None
    actor_email: str | None
    action: str
    entity_type: str
    entity_id: str
    metadata: dict[str, Any]
    ip_address: str | None
    created_at: datetime


class PaginatedAuditLogsResponse(BaseModel):
    """Paginated audit log listing."""

    items: list[AuditLogItem]
    total: int
    limit: int
    offset: int
