"""Services for incident creation, atomic referencing, scoped queries, and attachments."""

from pathlib import Path

from fastapi import HTTPException, status
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session, joinedload, selectinload

from app.api.deps import require_institution_record
from app.models import (
    Incident,
    IncidentAttachment,
    IncidentStatus,
    IncidentType,
    User,
    UserRole,
)
from app.schemas.incident import (
    AdminIncidentDetail,
    IncidentAttachmentPublic,
    IncidentCreatePayload,
    IncidentCreateResponse,
    PaginatedReporterIncidentsResponse,
    ReporterIncidentDetail,
    ReporterIncidentSummary,
)
from app.services.common import utc_now, write_audit_log
from app.services.file_service import (
    SavedAttachmentFile,
    cleanup_saved_files,
    resolve_attachment_path,
)
from app.services.severity_rules import determine_initial_severity


def _next_incident_reference(db: Session, institution_id: str, year: int) -> str:
    """Atomically increment per-institution yearly counter within the active transaction."""
    stmt = text(
        "INSERT INTO incident_counters (institution_id, year, last_number) "
        "VALUES (:institution_id, :year, 1) "
        "ON CONFLICT (institution_id, year) DO UPDATE "
        "SET last_number = incident_counters.last_number + 1 "
        "RETURNING last_number"
    )
    seq = int(
        db.execute(
            stmt,
            {"institution_id": institution_id, "year": year},
        ).scalar_one()
    )
    return f"INC-{year:04d}-{seq:04d}"


def _to_reporter_summary(incident: Incident) -> ReporterIncidentSummary:
    return ReporterIncidentSummary(
        id=incident.id,
        reference=incident.reference,
        type=incident.type,
        description=incident.description,
        suspicious_url=incident.suspicious_url,
        severity=incident.severity,
        status=incident.status,
        department_id=incident.department_id,
        # Expose only assignee display name to reporters, never internal IDs/emails.
        assignee_name=incident.assignee.full_name if incident.assignee else None,
        resolution_summary=incident.resolution_summary,
        resolution_outcome=incident.resolution_outcome,
        resolved_at=incident.resolved_at,
        closed_at=incident.closed_at,
        attachment_count=len(incident.attachments),
        created_at=incident.created_at,
        updated_at=incident.updated_at,
    )


def _to_attachment_public(attachment: IncidentAttachment) -> IncidentAttachmentPublic:
    return IncidentAttachmentPublic.model_validate(attachment)


def _to_reporter_detail(incident: Incident) -> ReporterIncidentDetail:
    summary = _to_reporter_summary(incident)
    return ReporterIncidentDetail(
        **summary.model_dump(),
        attachments=[_to_attachment_public(item) for item in incident.attachments],
    )


def _to_admin_detail(incident: Incident) -> AdminIncidentDetail:
    return AdminIncidentDetail(
        id=incident.id,
        institution_id=incident.institution_id,
        reference=incident.reference,
        reporter_id=incident.reporter_id,
        reporter_name=incident.reporter.full_name,
        department_id=incident.department_id,
        type=incident.type,
        description=incident.description,
        suspicious_url=incident.suspicious_url,
        severity=incident.severity,
        status=incident.status,
        assignee_id=incident.assignee_id,
        assignee_name=incident.assignee.full_name if incident.assignee else None,
        resolution_summary=incident.resolution_summary,
        resolution_outcome=incident.resolution_outcome,
        resolved_at=incident.resolved_at,
        closed_at=incident.closed_at,
        ai_risk_score=incident.ai_risk_score,
        ai_classification=incident.ai_classification,
        ai_summary=incident.ai_summary,
        attachments=[_to_attachment_public(item) for item in incident.attachments],
        created_at=incident.created_at,
        updated_at=incident.updated_at,
    )


def create_incident(
    db: Session,
    *,
    actor: User,
    institution_id: str,
    payload: IncidentCreatePayload,
    saved_files: list[SavedAttachmentFile],
    ip_address: str | None,
) -> IncidentCreateResponse:
    """Persist an incident, its attachments, atomic reference, and audit log entry."""
    now = utc_now()
    try:
        reference = _next_incident_reference(db, institution_id, now.year)
        severity = determine_initial_severity(payload.type, payload.suspicious_url)

        incident = Incident(
            institution_id=institution_id,
            reference=reference,
            reporter_id=actor.id,
            department_id=actor.department_id,
            type=payload.type,
            description=payload.description,
            suspicious_url=payload.suspicious_url,
            severity=severity,
            status=IncidentStatus.NEW,
        )
        db.add(incident)
        db.flush()

        for item in saved_files:
            db.add(
                IncidentAttachment(
                    incident_id=incident.id,
                    institution_id=institution_id,
                    original_filename=item.original_filename,
                    stored_filename=item.stored_filename,
                    content_type=item.content_type,
                    size_bytes=item.size_bytes,
                )
            )

        write_audit_log(
            db,
            institution_id=institution_id,
            actor_user_id=actor.id,
            action="incident.created",
            entity_type="incident",
            entity_id=incident.id,
            metadata={
                "type": incident.type.value,
                "reference": incident.reference,
            },
            ip_address=ip_address,
        )
        db.commit()
        db.refresh(incident)
    except Exception:
        db.rollback()
        cleanup_saved_files(saved_files)
        raise

    return IncidentCreateResponse(
        id=incident.id,
        reference=incident.reference,
        status=incident.status,
        severity=incident.severity,
        type=incident.type,
        attachment_count=len(saved_files),
        created_at=incident.created_at,
    )


def list_my_incidents(
    db: Session,
    *,
    reporter_id: str,
    institution_id: str,
    status_filter: IncidentStatus | None,
    type_filter: IncidentType | None,
    limit: int,
    offset: int,
) -> PaginatedReporterIncidentsResponse:
    """List incidents reported by the current user within their institution."""
    filters = [
        Incident.institution_id == institution_id,
        Incident.reporter_id == reporter_id,
    ]
    if status_filter is not None:
        filters.append(Incident.status == status_filter)
    if type_filter is not None:
        filters.append(Incident.type == type_filter)

    total = db.scalar(select(func.count(Incident.id)).where(*filters)) or 0
    rows = list(
        db.scalars(
            select(Incident)
            .options(
                joinedload(Incident.assignee),
                selectinload(Incident.attachments),
            )
            .where(*filters)
            .order_by(Incident.created_at.desc())
            .limit(limit)
            .offset(offset)
        ).all()
    )
    return PaginatedReporterIncidentsResponse(
        items=[_to_reporter_summary(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


def _load_accessible_incident(
    db: Session,
    *,
    incident_id: str,
    actor: User,
    institution_scope: str | None,
) -> Incident:
    record = db.scalar(
        select(Incident)
        .options(
            joinedload(Incident.reporter),
            joinedload(Incident.assignee),
            selectinload(Incident.attachments),
        )
        .where(Incident.id == incident_id)
    )
    incident = require_institution_record(
        record,
        institution_scope,
        detail="Incident not found.",
    )
    if actor.role != UserRole.ADMIN and incident.reporter_id != actor.id:
        # Return 404 rather than 403 to prevent same-institution incident enumeration.
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Incident not found.",
        )
    return incident


def get_incident_detail(
    db: Session,
    *,
    incident_id: str,
    actor: User,
    institution_scope: str | None,
) -> ReporterIncidentDetail | AdminIncidentDetail:
    """Return reporter-safe or admin-level incident details after access verification."""
    incident = _load_accessible_incident(
        db,
        incident_id=incident_id,
        actor=actor,
        institution_scope=institution_scope,
    )
    if actor.role == UserRole.ADMIN:
        return _to_admin_detail(incident)
    return _to_reporter_detail(incident)


def get_accessible_attachment(
    db: Session,
    *,
    incident_id: str,
    attachment_id: str,
    actor: User,
    institution_scope: str | None,
) -> tuple[IncidentAttachment, Path]:
    """Verify incident & institution ownership and resolve the attachment file on disk."""
    incident = _load_accessible_incident(
        db,
        incident_id=incident_id,
        actor=actor,
        institution_scope=institution_scope,
    )
    attachment = db.scalar(
        select(IncidentAttachment).where(
            IncidentAttachment.id == attachment_id,
            IncidentAttachment.incident_id == incident.id,
            IncidentAttachment.institution_id == incident.institution_id,
        )
    )
    if attachment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Attachment not found.",
        )

    disk_path = resolve_attachment_path(
        incident.institution_id,
        attachment.stored_filename,
    )
    return attachment, disk_path
