"""Read-only audit log viewer and CSV export routes for admins and super_admins."""

from datetime import datetime

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.api.deps import get_institution_scope, require_roles
from app.core.database import get_db
from app.models import User, UserRole
from app.schemas.audit import PaginatedAuditLogsResponse
from app.services import audit_service

router = APIRouter(prefix="/admin/audit-logs", tags=["admin-audit-logs"])


@router.get("", response_model=PaginatedAuditLogsResponse)
def list_audit_logs(
    action: str | None = Query(default=None, max_length=128),
    actor: str | None = Query(default=None, max_length=320),
    entity_type: str | None = Query(default=None, max_length=64),
    date_from: datetime | None = Query(default=None),
    date_to: datetime | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _caller: User = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> PaginatedAuditLogsResponse:
    """List audit logs newest first (admin: own institution only; super_admin: all)."""
    return audit_service.list_audit_logs(
        db,
        institution_scope=institution_scope,
        action=action,
        actor=actor,
        entity_type=entity_type,
        date_from=date_from,
        date_to=date_to,
        limit=limit,
        offset=offset,
    )


@router.get("/export")
def export_audit_logs(
    action: str | None = Query(default=None, max_length=128),
    actor: str | None = Query(default=None, max_length=320),
    entity_type: str | None = Query(default=None, max_length=64),
    date_from: datetime | None = Query(default=None),
    date_to: datetime | None = Query(default=None),
    _caller: User = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> Response:
    """Export filtered audit logs to CSV (max 5,000 rows, CSV-injection hardened)."""
    csv_body = audit_service.export_audit_logs_csv(
        db,
        institution_scope=institution_scope,
        action=action,
        actor=actor,
        entity_type=entity_type,
        date_from=date_from,
        date_to=date_to,
    )
    return Response(
        content=csv_body,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="audit-logs.csv"',
            "X-Content-Type-Options": "nosniff",
        },
    )
