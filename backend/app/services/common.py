"""Shared audit log, UTC timestamp, and refresh-token revocation helpers."""

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import update
from sqlalchemy.orm import Session

from app.core.privacy import redact_log_message
from app.models import AuditLog, RefreshToken

_SAFE_PASSTHROUGH_KEYS = frozenset(
    {
        "id",
        "user_id",
        "target_user_id",
        "from_assignee_id",
        "to_assignee_id",
        "author_id",
        "entity_id",
        "incident_id",
        "reference",
        "action",
        "type",
        "category",
        "classification",
        "model_version",
        "role",
        "target_role",
        "last_role",
        "from_severity",
        "to_severity",
        "from_status",
        "to_status",
        "visibility",
        "resolution_outcome",
        "scope",
        "erasure_mode",
        "status",
    }
)


def _sanitize_audit_value(key: str, value: Any) -> Any:
    if isinstance(value, str):
        if key in _SAFE_PASSTHROUGH_KEYS:
            return value
        return redact_log_message(value)
    if isinstance(value, dict):
        return {str(k): _sanitize_audit_value(str(k), v) for k, v in value.items()}
    if isinstance(value, list):
        return [_sanitize_audit_value(key, item) for item in value]
    return value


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
    """Stage an AuditLog entry with free-text metadata redacted for PII/secrets."""
    sanitized_metadata = {
        str(k): _sanitize_audit_value(str(k), v) for k, v in metadata.items()
    }
    db.add(
        AuditLog(
            institution_id=institution_id,
            actor_user_id=actor_user_id,
            action=action,
            entity_type=entity_type,
            entity_id=redact_log_message(entity_id)
            if entity_type != "user" or not entity_id.startswith("unregistered:")
            else entity_id,
            metadata_json=sanitized_metadata,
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
