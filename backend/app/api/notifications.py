"""User notification inbox and institutional announcement API routes."""

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_institution_scope, require_roles
from app.core.database import get_db
from app.models import User, UserRole
from app.schemas.notification import (
    AnnouncementCreateRequest,
    AnnouncementCreatedResponse,
    MarkAllReadResponse,
    NotificationPublic,
    PaginatedNotificationsResponse,
    UnreadCountResponse,
)
from app.services import notification_service

router = APIRouter(prefix="/notifications", tags=["notifications"])
admin_announcements_router = APIRouter(prefix="/admin", tags=["admin-announcements"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.get("", response_model=PaginatedNotificationsResponse)
def list_notifications(
    unread_only: bool = Query(default=False),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PaginatedNotificationsResponse:
    """List paginated notifications belonging strictly to the current user."""
    return notification_service.list_user_notifications(
        db,
        user=current_user,
        unread_only=unread_only,
        limit=limit,
        offset=offset,
    )


@router.get("/unread-count", response_model=UnreadCountResponse)
def get_unread_count(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UnreadCountResponse:
    """Return unread notification count for the authenticated user."""
    count = notification_service.get_unread_count(db, user=current_user)
    return UnreadCountResponse(unread_count=count)


@router.post("/read-all", response_model=MarkAllReadResponse)
def mark_all_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MarkAllReadResponse:
    """Mark all unread notifications for the authenticated user as read."""
    updated = notification_service.mark_all_notifications_read(db, user=current_user)
    return MarkAllReadResponse(updated_count=updated)


@router.post("/{notification_id}/read", response_model=NotificationPublic)
def mark_read(
    notification_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationPublic:
    """Mark one notification belonging to the current user as read."""
    return notification_service.mark_notification_read(
        db,
        notification_id=notification_id,
        user=current_user,
    )


@admin_announcements_router.post(
    "/announcements",
    response_model=AnnouncementCreatedResponse,
    status_code=status.HTTP_201_CREATED,
)
def broadcast_announcement(
    payload: AnnouncementCreateRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> AnnouncementCreatedResponse:
    """Send a plain-text announcement notification to active users of the institution."""
    assert institution_scope is not None
    return notification_service.create_institution_announcement(
        db,
        actor=actor,
        institution_id=institution_scope,
        payload=payload,
        ip_address=_client_ip(request),
    )
