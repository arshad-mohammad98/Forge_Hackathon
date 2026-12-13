"""Notification creation helper, incident triggers, announcements, and inbox queries."""

from fastapi import HTTPException, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.models import (
    AccountStatus,
    Incident,
    IncidentSeverity,
    IncidentStatus,
    Notification,
    NotificationType,
    User,
    UserRole,
)
from app.schemas.notification import (
    AnnouncementCreateRequest,
    AnnouncementCreatedResponse,
    NotificationPublic,
    PaginatedNotificationsResponse,
)
from app.services.common import utc_now, write_audit_log


def create_notification(
    db: Session,
    *,
    institution_id: str,
    user_id: str,
    notification_type: NotificationType,
    title: str,
    body: str,
    link: str | None = None,
) -> Notification:
    """Create and stage a scoped notification record on the current transaction."""
    notif = Notification(
        institution_id=institution_id,
        user_id=user_id,
        type=notification_type,
        title=title[:160],
        body=body[:1000],
        link=link,
    )
    db.add(notif)
    return notif


def _active_institution_admin_ids(db: Session, institution_id: str) -> list[str]:
    return list(
        db.scalars(
            select(User.id).where(
                User.institution_id == institution_id,
                User.role == UserRole.ADMIN,
                User.status == AccountStatus.ACTIVE,
                User.email_verified.is_(True),
            )
        ).all()
    )


def notify_incident_submitted(db: Session, *, incident: Incident) -> None:
    """Confirm receipt to the reporter and alert active admins for high/critical incidents."""
    create_notification(
        db,
        institution_id=incident.institution_id,
        user_id=incident.reporter_id,
        notification_type=NotificationType.INCIDENT_SUBMITTED,
        title=f"Incident {incident.reference} submitted",
        body=(
            f"Your {incident.type.value.replace('_', ' ')} report was received "
            f"with initial {incident.severity.value} severity."
        ),
        link=f"/app/reports/{incident.id}",
    )

    if incident.severity in (IncidentSeverity.HIGH, IncidentSeverity.CRITICAL):
        for admin_id in _active_institution_admin_ids(db, incident.institution_id):
            create_notification(
                db,
                institution_id=incident.institution_id,
                user_id=admin_id,
                notification_type=NotificationType.CRITICAL_ALERT,
                title=f"{incident.severity.value.upper()} alert: {incident.reference}",
                body=(
                    f"A new {incident.severity.value} "
                    f"{incident.type.value.replace('_', ' ')} incident requires triage."
                ),
                link=f"/app/incidents/{incident.id}",
            )


def notify_incident_status_changed(
    db: Session,
    *,
    incident: Incident,
    new_status: IncidentStatus,
) -> None:
    """Notify the incident reporter when status changes or resolves."""
    label = new_status.value.replace("_", " ")
    create_notification(
        db,
        institution_id=incident.institution_id,
        user_id=incident.reporter_id,
        notification_type=NotificationType.INCIDENT_STATUS,
        title=f"Incident {incident.reference} updated",
        body=f"Your incident status changed to {label}.",
        link=f"/app/reports/{incident.id}",
    )


def notify_incident_assigned(
    db: Session,
    *,
    incident: Incident,
    assignee_id: str,
) -> None:
    """Notify an administrator when an incident is assigned to them."""
    create_notification(
        db,
        institution_id=incident.institution_id,
        user_id=assignee_id,
        notification_type=NotificationType.INCIDENT_ASSIGNED,
        title=f"Assigned: {incident.reference}",
        body=(
            f"Incident {incident.reference} ({incident.severity.value} severity) "
            "has been assigned to you."
        ),
        link=f"/app/incidents/{incident.id}",
    )


def notify_admin_visible_note(db: Session, *, incident: Incident) -> None:
    """Notify reporter of an admin visible update without leaking note contents."""
    create_notification(
        db,
        institution_id=incident.institution_id,
        user_id=incident.reporter_id,
        notification_type=NotificationType.INCIDENT_NOTE,
        title=f"Update on {incident.reference}",
        body="An administrator added a visible note to your incident.",
        link=f"/app/reports/{incident.id}",
    )


def notify_reporter_followup_note(db: Session, *, incident: Incident) -> None:
    """Notify assignee (or all active admins if unassigned) of a reporter follow-up."""
    recipients = (
        [incident.assignee_id]
        if incident.assignee_id is not None
        else _active_institution_admin_ids(db, incident.institution_id)
    )
    for recipient_id in recipients:
        create_notification(
            db,
            institution_id=incident.institution_id,
            user_id=recipient_id,
            notification_type=NotificationType.INCIDENT_NOTE,
            title=f"Reporter reply on {incident.reference}",
            body=f"The reporter added a follow-up note to {incident.reference}.",
            link=f"/app/incidents/{incident.id}",
        )


def list_user_notifications(
    db: Session,
    *,
    user: User,
    unread_only: bool,
    limit: int,
    offset: int,
) -> PaginatedNotificationsResponse:
    """List notifications strictly scoped to the caller's user_id (and institution)."""
    filters = [Notification.user_id == user.id]
    if user.institution_id is not None:
        filters.append(Notification.institution_id == user.institution_id)
    if unread_only:
        filters.append(Notification.read_at.is_(None))

    total = db.scalar(select(func.count(Notification.id)).where(*filters)) or 0
    rows = list(
        db.scalars(
            select(Notification)
            .where(*filters)
            .order_by(Notification.created_at.desc())
            .limit(limit)
            .offset(offset)
        ).all()
    )
    return PaginatedNotificationsResponse(
        items=[NotificationPublic.model_validate(item) for item in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


def get_unread_count(db: Session, *, user: User) -> int:
    """Return SQL count of unread notifications for the authenticated user."""
    filters = [
        Notification.user_id == user.id,
        Notification.read_at.is_(None),
    ]
    if user.institution_id is not None:
        filters.append(Notification.institution_id == user.institution_id)
    return int(db.scalar(select(func.count(Notification.id)).where(*filters)) or 0)


def mark_notification_read(
    db: Session,
    *,
    notification_id: str,
    user: User,
) -> NotificationPublic:
    """Mark one notification read only if it belongs to the caller; otherwise 404."""
    filters = [
        Notification.id == notification_id,
        Notification.user_id == user.id,
    ]
    if user.institution_id is not None:
        filters.append(Notification.institution_id == user.institution_id)

    notif = db.scalar(select(Notification).where(*filters))
    if notif is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Notification not found.",
        )

    if notif.read_at is None:
        notif.read_at = utc_now()
        db.commit()
        db.refresh(notif)
    return NotificationPublic.model_validate(notif)


def mark_all_notifications_read(db: Session, *, user: User) -> int:
    """Mark every unread notification belonging to user as read via SQL update."""
    now = utc_now()
    filters = [
        Notification.user_id == user.id,
        Notification.read_at.is_(None),
    ]
    if user.institution_id is not None:
        filters.append(Notification.institution_id == user.institution_id)

    res = db.execute(update(Notification).where(*filters).values(read_at=now))
    db.commit()
    return int(res.rowcount or 0)


def create_institution_announcement(
    db: Session,
    *,
    actor: User,
    institution_id: str,
    payload: AnnouncementCreateRequest,
    ip_address: str | None,
) -> AnnouncementCreatedResponse:
    """Broadcast a plain-text announcement notification to active institution users."""
    recipient_ids = list(
        db.scalars(
            select(User.id).where(
                User.institution_id == institution_id,
                User.status == AccountStatus.ACTIVE,
                User.email_verified.is_(True),
            )
        ).all()
    )

    for recipient_id in recipient_ids:
        create_notification(
            db,
            institution_id=institution_id,
            user_id=recipient_id,
            notification_type=NotificationType.ANNOUNCEMENT,
            title=payload.title,
            body=payload.body,
            link="/app/alerts",
        )

    write_audit_log(
        db,
        institution_id=institution_id,
        actor_user_id=actor.id,
        action="announcement.created",
        entity_type="institution",
        entity_id=institution_id,
        metadata={
            "title": payload.title,
            "recipient_count": len(recipient_ids),
        },
        ip_address=ip_address,
    )
    db.commit()

    return AnnouncementCreatedResponse(
        message="Institutional announcement sent.",
        recipient_count=len(recipient_ids),
    )
