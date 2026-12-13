"""Read-only audit log query service and CSV-injection-safe exporter."""

import csv
import io
import json
from datetime import datetime
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.models import AuditLog, User
from app.schemas.audit import AuditLogItem, PaginatedAuditLogsResponse
from app.services.common import ensure_utc

CSV_EXPORT_MAX_ROWS = 5000
_CSV_INJECTION_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def sanitize_csv_cell(value: Any) -> str:
    """Neutralize spreadsheet formula injection by prefixing leading =, +, -, or @ with '."""
    if value is None:
        return ""
    if isinstance(value, (dict, list)):
        text = json.dumps(value, sort_keys=True)
    elif isinstance(value, datetime):
        text = value.isoformat()
    else:
        text = str(value)

    if text.startswith(_CSV_INJECTION_PREFIXES):
        return f"'{text}"
    return text


def _build_audit_filters(
    *,
    institution_scope: str | None,
    action: str | None,
    actor: str | None,
    entity_type: str | None,
    date_from: datetime | None,
    date_to: datetime | None,
) -> list[Any]:
    filters: list[Any] = []
    if institution_scope is not None:
        filters.append(AuditLog.institution_id == institution_scope)
    if action is not None and action.strip():
        filters.append(AuditLog.action == action.strip())
    if entity_type is not None and entity_type.strip():
        filters.append(AuditLog.entity_type == entity_type.strip())
    if date_from is not None:
        filters.append(AuditLog.created_at >= ensure_utc(date_from))
    if date_to is not None:
        filters.append(AuditLog.created_at <= ensure_utc(date_to))

    if actor is not None and actor.strip():
        cleaned_actor = actor.strip()
        filters.append(
            or_(
                AuditLog.actor_user_id == cleaned_actor,
                AuditLog.actor.has(User.email == cleaned_actor.lower()),
            )
        )
    return filters


def _to_audit_item(row: AuditLog) -> AuditLogItem:
    return AuditLogItem(
        id=row.id,
        institution_id=row.institution_id,
        actor_user_id=row.actor_user_id,
        actor_name=row.actor.full_name if row.actor else None,
        actor_email=row.actor.email if row.actor else None,
        action=row.action,
        entity_type=row.entity_type,
        entity_id=row.entity_id,
        metadata=row.metadata_json,
        ip_address=row.ip_address,
        created_at=row.created_at,
    )


def list_audit_logs(
    db: Session,
    *,
    institution_scope: str | None,
    action: str | None,
    actor: str | None,
    entity_type: str | None,
    date_from: datetime | None,
    date_to: datetime | None,
    limit: int,
    offset: int,
) -> PaginatedAuditLogsResponse:
    """List scoped audit logs newest first with filtering and pagination."""
    filters = _build_audit_filters(
        institution_scope=institution_scope,
        action=action,
        actor=actor,
        entity_type=entity_type,
        date_from=date_from,
        date_to=date_to,
    )
    total = int(db.scalar(select(func.count(AuditLog.id)).where(*filters)) or 0)
    rows = list(
        db.scalars(
            select(AuditLog)
            .options(joinedload(AuditLog.actor))
            .where(*filters)
            .order_by(AuditLog.created_at.desc())
            .limit(limit)
            .offset(offset)
        ).all()
    )
    return PaginatedAuditLogsResponse(
        items=[_to_audit_item(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


def export_audit_logs_csv(
    db: Session,
    *,
    institution_scope: str | None,
    action: str | None,
    actor: str | None,
    entity_type: str | None,
    date_from: datetime | None,
    date_to: datetime | None,
) -> str:
    """Export filtered audit logs as CSV capped at 5,000 rows with CSV injection safety."""
    filters = _build_audit_filters(
        institution_scope=institution_scope,
        action=action,
        actor=actor,
        entity_type=entity_type,
        date_from=date_from,
        date_to=date_to,
    )
    rows = list(
        db.scalars(
            select(AuditLog)
            .options(joinedload(AuditLog.actor))
            .where(*filters)
            .order_by(AuditLog.created_at.desc())
            .limit(CSV_EXPORT_MAX_ROWS)
        ).all()
    )

    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow(
        [
            "id",
            "created_at",
            "institution_id",
            "actor_user_id",
            "actor_email",
            "action",
            "entity_type",
            "entity_id",
            "metadata",
            "ip_address",
        ]
    )
    for row in rows:
        writer.writerow(
            [
                sanitize_csv_cell(row.id),
                sanitize_csv_cell(row.created_at),
                sanitize_csv_cell(row.institution_id),
                sanitize_csv_cell(row.actor_user_id),
                sanitize_csv_cell(row.actor.email if row.actor else None),
                sanitize_csv_cell(row.action),
                sanitize_csv_cell(row.entity_type),
                sanitize_csv_cell(row.entity_id),
                sanitize_csv_cell(row.metadata_json),
                sanitize_csv_cell(row.ip_address),
            ]
        )
    return buffer.getvalue()
