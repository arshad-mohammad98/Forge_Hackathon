"""Shared audit log, UTC timestamp, and refresh-token revocation helpers."""

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models import AuditLog, RefreshToken


def utc_now() -> datetime:
    """Return current timezone-aware UTC timestamp."""
    return datetime.now(timezone.utc)


def ensure_utc(dt: datetime) -> datetime:
    """Normalize naive SQLite timestamps to UTC-aware datetimes for safe comparison."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def write_audit_log(
    db: Session,
    *,
    institution_id: str | None,
    actor_user_id: str | None,
    action: str,
    entity_type: str,
    entity_id: str,
    metadata: dict[str, Any],
    ip_address: str | None,
) -> None:
    """Stage an AuditLog entry on the current database session."""
    db.add(
        AuditLog(
            institution_id=institution_id,
            actor_user_id=actor_user_id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            metadata_json=metadata,
            ip_address=ip_address,
        )
    )


def revoke_all_user_refresh_tokens(db: Session, user_id: str, now: datetime) -> None:
    """Revoke every active refresh token belonging to user_id."""
    db.execute(
        update(RefreshToken)
        .where(
            RefreshToken.user_id == user_id,
            RefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )
