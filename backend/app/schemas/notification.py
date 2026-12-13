"""Pydantic schemas for notifications and institutional announcements."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import NotificationType


class NotificationPublic(BaseModel):
    """User-scoped notification response."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    institution_id: str
    user_id: str
    type: NotificationType
    title: str
    body: str
    link: str | None
    read_at: datetime | None
    created_at: datetime


class PaginatedNotificationsResponse(BaseModel):
    """Paginated notification inbox response."""

    items: list[NotificationPublic]
    total: int
    limit: int
    offset: int


class UnreadCountResponse(BaseModel):
    """Unread notification count response."""

    unread_count: int


class MarkAllReadResponse(BaseModel):
    """Count of notifications marked read."""

    updated_count: int


class AnnouncementCreateRequest(BaseModel):
    """Admin request to broadcast a plain-text announcement within their institution."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(min_length=2, max_length=120)
    body: str = Field(min_length=2, max_length=1000)


class AnnouncementCreatedResponse(BaseModel):
    """Response confirming how many institution users received the announcement."""

    message: str
    recipient_count: int
