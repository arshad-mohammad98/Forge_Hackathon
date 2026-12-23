"""Services for incident submission, reporter access, and admin triage workflows."""

import logging
from datetime import datetime
from pathlib import Path
from typing import Any, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException, status
from sqlalchemy import case, func, or_, select, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, joinedload, selectinload

from app.ai.explainer import build_template_explanation, explain
from app.api.deps import require_institution_record
from app.core.config import settings
from app.core.privacy import can_send_content_to_external_ai
from app.models import (
    AccountStatus,
    Incident,
    IncidentAttachment,
    IncidentEvent,
    IncidentEventType,
    IncidentNote,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    Institution,
    NoteVisibility,
    User,
    UserRole,
)
from app.schemas.incident import (
    AdminIncidentAIAnalysis,
    AdminIncidentDetail,
    AdminIncidentEvent,
    AdminIncidentListItem,
    AdminIncidentNote,
    AdminNoteCreateRequest,
    IncidentAssignRequest,
    IncidentAttachmentPublic,
    IncidentCreatePayload,
    IncidentCreateResponse,
    IncidentSeverityUpdateRequest,
    IncidentStatusUpdateRequest,
    PaginatedAdminIncidentsResponse,
    PaginatedReporterIncidentsResponse,
    ReporterIncidentDetail,
    ReporterIncidentEvent,
    ReporterIncidentNote,
    ReporterIncidentSummary,
    ReporterNoteCreateRequest,
)
from app.services import notification_service
from app.services.analysis_service import (
    AnalysisResult,
    AnalysisSignal,
    DISCLAIMER_TEXT,
    analyze_content,
)
from app.services.common import ensure_utc, utc_now, write_audit_log
from app.services.file_service import (
    SavedAttachmentFile,
    cleanup_saved_files,
    get_uploads_root,
)
from app.services.storage_service import AttachmentDownload, get_attachment_storage
from app.services.incident_rules import can_transition_incident_status
from app.services.severity_rules import determine_initial_severity
from app.services.threat_graph_service import invalidate_institution_threat_graph_cache
from app.services.analytics_service import invalidate_institution_analytics_cache
from app.services.ai_analyst_service import mark_investigations_outdated_for_incident_change

logger = logging.getLogger(__name__)

PRIORITY_REVIEW_NOTICE = "Our system flagged this report for priority review."
FALLBACK_AI_SUMMARY = (
    "Automated threat explanation is temporarily unavailable. "
    "An administrator can review the incident details directly."
)

_SEVERITY_RANK: dict[IncidentSeverity, int] = {
    IncidentSeverity.LOW: 1,
    IncidentSeverity.MEDIUM: 2,
    IncidentSeverity.HIGH: 3,
    IncidentSeverity.CRITICAL: 4,
}


def _severity_from_analysis(analysis: AnalysisResult) -> IncidentSeverity:
    """Map AI risk/threat classification & signals to severity tiers without mutating workflow."""
    if analysis.category == "threat_harassment":
        if analysis.classification == "threatening":
            has_weapon_or_group = any(
                sig.code == "THREAT_WEAPON_OR_MASS_HARM" for sig in analysis.signals
            )
            return IncidentSeverity.CRITICAL if has_weapon_or_group else IncidentSeverity.HIGH
        if analysis.classification == "concerning":
            return IncidentSeverity.MEDIUM
        return IncidentSeverity.LOW

    if analysis.classification == "phishing" or analysis.risk_score >= 70:
        return IncidentSeverity.CRITICAL if analysis.risk_score >= 85 else IncidentSeverity.HIGH
    if analysis.risk_score >= 35:
        return IncidentSeverity.MEDIUM
    return IncidentSeverity.LOW


def _combined_incident_text(description: str, suspicious_url: str | None) -> str:
    return f"{description}\n{suspicious_url}".strip() if suspicious_url else description


def _build_reporter_priority_notice(incident: Incident) -> str | None:
    if (
        incident.severity in (IncidentSeverity.HIGH, IncidentSeverity.CRITICAL)
        or (incident.ai_risk_score is not None and incident.ai_risk_score >= 70)
        or (incident.threat_score is not None and incident.threat_score >= 60)
    ):
        return PRIORITY_REVIEW_NOTICE
    return None

REPORTER_TIMELINE_EVENT_TYPES: tuple[IncidentEventType, ...] = (
    IncidentEventType.STATUS_CHANGED,
    IncidentEventType.RESOLVED,
    IncidentEventType.REOPENED,
)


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


def _to_attachment_public(attachment: IncidentAttachment) -> IncidentAttachmentPublic:
    return IncidentAttachmentPublic.model_validate(attachment)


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


def _to_reporter_detail(db: Session, incident: Incident) -> ReporterIncidentDetail:
    visible_notes = list(
        db.scalars(
            select(IncidentNote)
            .options(joinedload(IncidentNote.author))
            .where(
                IncidentNote.incident_id == incident.id,
                IncidentNote.institution_id == incident.institution_id,
                IncidentNote.visibility == NoteVisibility.REPORTER_VISIBLE,
            )
            .order_by(IncidentNote.created_at.asc())
        ).all()
    )
    filtered_events = list(
        db.scalars(
            select(IncidentEvent)
            .where(
                IncidentEvent.incident_id == incident.id,
                IncidentEvent.institution_id == incident.institution_id,
                IncidentEvent.event_type.in_(REPORTER_TIMELINE_EVENT_TYPES),
            )
            .order_by(IncidentEvent.created_at.asc())
        ).all()
    )

    summary = _to_reporter_summary(incident)
    return ReporterIncidentDetail(
        **summary.model_dump(),
        priority_notice=_build_reporter_priority_notice(incident),
        attachments=[_to_attachment_public(item) for item in incident.attachments],
        notes=[
            ReporterIncidentNote(
                id=note.id,
                author_name=note.author.full_name,
                body=note.body,
                visibility=NoteVisibility.REPORTER_VISIBLE,
                created_at=note.created_at,
            )
            for note in visible_notes
        ],
        timeline=[
            ReporterIncidentEvent(
                id=evt.id,
                event_type=evt.event_type,  # type: ignore[arg-type]
                from_value=evt.from_value,
                to_value=evt.to_value,
                created_at=evt.created_at,
            )
            for evt in filtered_events
        ],
    )


def _to_admin_list_item(incident: Incident) -> AdminIncidentListItem:
    return AdminIncidentListItem(
        id=incident.id,
        institution_id=incident.institution_id,
        reference=incident.reference,
        reporter_id=incident.reporter_id,
        reporter_name=incident.reporter.full_name,
        reporter_email=incident.reporter.email,
        department_id=incident.department_id,
        department_name=incident.department.name if incident.department else None,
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
        attachment_count=len(incident.attachments),
        created_at=incident.created_at,
        updated_at=incident.updated_at,
    )


def _to_admin_note(note: IncidentNote, author: User) -> AdminIncidentNote:
    return AdminIncidentNote(
        id=note.id,
        incident_id=note.incident_id,
        author_id=note.author_id,
        author_name=author.full_name,
        author_email=author.email,
        body=note.body,
        visibility=note.visibility,
        created_at=note.created_at,
    )


def _to_admin_detail(db: Session, incident: Incident) -> AdminIncidentDetail:
    notes = list(
        db.scalars(
            select(IncidentNote)
            .options(joinedload(IncidentNote.author))
            .where(
                IncidentNote.incident_id == incident.id,
                IncidentNote.institution_id == incident.institution_id,
            )
            .order_by(IncidentNote.created_at.asc())
        ).all()
    )
    events = list(
        db.scalars(
            select(IncidentEvent)
            .options(joinedload(IncidentEvent.actor))
            .where(
                IncidentEvent.incident_id == incident.id,
                IncidentEvent.institution_id == incident.institution_id,
            )
            .order_by(IncidentEvent.created_at.asc())
        ).all()
    )

    parsed_signals = [
        AnalysisSignal.model_validate(item) for item in (incident.ai_signals or [])
    ]

    return AdminIncidentDetail(
        id=incident.id,
        institution_id=incident.institution_id,
        reference=incident.reference,
        reporter_id=incident.reporter_id,
        reporter_name=incident.reporter.full_name,
        reporter_email=incident.reporter.email,
        reporter_role=incident.reporter.role,
        department_id=incident.department_id,
        department_name=incident.department.name if incident.department else None,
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
        category=incident.category,
        ai_risk_score=incident.ai_risk_score,
        threat_score=incident.threat_score,
        ai_classification=incident.ai_classification,
        ai_signals=parsed_signals,
        ai_summary=incident.ai_summary,
        ai_model_version=incident.ai_model_version,
        ai_disclaimer=DISCLAIMER_TEXT,
        ai_analysis=AdminIncidentAIAnalysis(
            category=incident.category,
            score=incident.ai_risk_score,
            threat_score=incident.threat_score,
            classification=incident.ai_classification,
            signals=parsed_signals,
            summary=incident.ai_summary,
            model_version=incident.ai_model_version,
            threat_model_version="rules-only",
            disclaimer=DISCLAIMER_TEXT,
        ),
        attachments=[_to_attachment_public(item) for item in incident.attachments],
        notes=[_to_admin_note(note, note.author) for note in notes],
        events=[
            AdminIncidentEvent(
                id=evt.id,
                incident_id=evt.incident_id,
                actor_id=evt.actor_id,
                actor_name=(
                    evt.actor.full_name
                    if evt.actor
                    else (
                        "system-assigned"
                        if evt.event_type == IncidentEventType.SEVERITY_CHANGED
                        else None
                    )
                ),
                event_type=evt.event_type,
                from_value=evt.from_value,
                to_value=evt.to_value,
                created_at=evt.created_at,
            )
            for evt in events
        ],
        created_at=incident.created_at,
        updated_at=incident.updated_at,
    )


def _query_incident_with_relations(db: Session, incident_id: str) -> Incident | None:
    return db.scalar(
        select(Incident)
        .options(
            joinedload(Incident.reporter),
            joinedload(Incident.assignee),
            joinedload(Incident.department),
            selectinload(Incident.attachments),
        )
        .where(Incident.id == incident_id)
    )


def _load_accessible_incident(
    db: Session,
    *,
    incident_id: str,
    actor: User,
    institution_scope: str | None,
) -> Incident:
    record = _query_incident_with_relations(db, incident_id)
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


def _load_admin_incident(
    db: Session,
    *,
    incident_id: str,
    institution_scope: str | None,
) -> Incident:
    record = _query_incident_with_relations(db, incident_id)
    return require_institution_record(
        record,
        institution_scope,
        detail="Incident not found.",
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
    """Persist an incident, its attachments, initial event, atomic reference, and audit log."""
    now = utc_now()
    rule_severity = determine_initial_severity(payload.type, payload.suspicious_url)
    final_severity = rule_severity
    ai_category: str | None = None
    ai_risk_score: int | None = None
    ai_threat_score: int | None = None
    ai_classification: str | None = None
    ai_signals: list[dict[str, Any]] | None = None
    ai_model_version: str | None = None

    try:
        analysis = analyze_content(payload.description, payload.suspicious_url or "")
        ai_category = analysis.category
        ai_risk_score = analysis.risk_score
        ai_threat_score = analysis.threat_score
        ai_classification = analysis.classification
        ai_signals = [sig.model_dump() for sig in analysis.signals]
        ai_model_version = analysis.model_version
        ai_severity = _severity_from_analysis(analysis)
        if _SEVERITY_RANK[ai_severity] > _SEVERITY_RANK[rule_severity]:
            final_severity = ai_severity
    except Exception as exc:
        logger.warning(
            "Synchronous AI incident triage failed (%s); falling back to rule severity.",
            type(exc).__name__,
        )

    try:
        reference = _next_incident_reference(db, institution_id, now.year)

        incident = Incident(
            institution_id=institution_id,
            reference=reference,
            reporter_id=actor.id,
            department_id=actor.department_id,
            type=payload.type,
            description=payload.description,
            suspicious_url=payload.suspicious_url,
            severity=final_severity,
            status=IncidentStatus.NEW,
            category=ai_category,
            ai_risk_score=ai_risk_score,
            threat_score=ai_threat_score,
            ai_classification=ai_classification,
            ai_signals=ai_signals,
            ai_model_version=ai_model_version,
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

        db.add(
            IncidentEvent(
                incident_id=incident.id,
                institution_id=institution_id,
                actor_id=actor.id,
                event_type=IncidentEventType.CREATED,
                from_value=None,
                to_value=IncidentStatus.NEW.value,
            )
        )
        if final_severity != rule_severity:
            db.add(
                IncidentEvent(
                    incident_id=incident.id,
                    institution_id=institution_id,
                    actor_id=None,
                    event_type=IncidentEventType.SEVERITY_CHANGED,
                    from_value=rule_severity.value,
                    to_value=f"{final_severity.value} (system-assigned)",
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
                "severity": final_severity.value,
                "ai_risk_score": ai_risk_score,
            },
            ip_address=ip_address,
        )
        notification_service.notify_incident_submitted(db, incident=incident)

        response_payload = IncidentCreateResponse(
            id=incident.id,
            reference=incident.reference,
            status=incident.status,
            severity=incident.severity,
            type=incident.type,
            attachment_count=len(saved_files),
            created_at=incident.created_at,
        )
        db.commit()
        invalidate_institution_threat_graph_cache(institution_id)
        invalidate_institution_analytics_cache(institution_id)
        mark_investigations_outdated_for_incident_change(
            db,
            institution_id=institution_id,
            incident=incident,
            reason=f"New related incident {incident.reference} submitted",
            actor_user_id=actor.id,
            is_new_incident=True,
        )
    except Exception:
        db.rollback()
        cleanup_saved_files(saved_files)
        raise

    return response_payload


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
        return _to_admin_detail(db, incident)
    return _to_reporter_detail(db, incident)


def get_accessible_attachment(
    db: Session,
    *,
    incident_id: str,
    attachment_id: str,
    actor: User,
    institution_scope: str | None,
) -> tuple[IncidentAttachment, AttachmentDownload]:
    """Verify incident & institution ownership and retrieve attachment privately."""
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

    download = get_attachment_storage(local_root=get_uploads_root()).read_for_download(
        institution_id=incident.institution_id,
        stored_filename=attachment.stored_filename,
        content_type=attachment.content_type,
    )
    return attachment, download


def add_reporter_note(
    db: Session,
    *,
    incident_id: str,
    actor: User,
    institution_scope: str | None,
    payload: ReporterNoteCreateRequest,
    ip_address: str | None,
) -> ReporterIncidentNote:
    """Allow the reporter to add a reporter_visible follow-up note if incident is not closed."""
    incident = _load_accessible_incident(
        db,
        incident_id=incident_id,
        actor=actor,
        institution_scope=institution_scope,
    )
    if incident.status == IncidentStatus.CLOSED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot add notes to a closed incident.",
        )

    note = IncidentNote(
        incident_id=incident.id,
        institution_id=incident.institution_id,
        author_id=actor.id,
        body=payload.body,
        visibility=NoteVisibility.REPORTER_VISIBLE,
    )
    db.add(note)
    db.flush()

    db.add(
        IncidentEvent(
            incident_id=incident.id,
            institution_id=incident.institution_id,
            actor_id=actor.id,
            event_type=IncidentEventType.NOTE_ADDED,
            from_value=None,
            to_value=NoteVisibility.REPORTER_VISIBLE.value,
        )
    )
    write_audit_log(
        db,
        institution_id=incident.institution_id,
        actor_user_id=actor.id,
        action="incident.note_added",
        entity_type="incident_note",
        entity_id=note.id,
        metadata={
            "incident_id": incident.id,
            "reference": incident.reference,
            "visibility": NoteVisibility.REPORTER_VISIBLE.value,
            "author_id": actor.id,
        },
        ip_address=ip_address,
    )
    notification_service.notify_reporter_followup_note(db, incident=incident)
    db.commit()
    db.refresh(note)

    return ReporterIncidentNote(
        id=note.id,
        author_name=actor.full_name,
        body=note.body,
        visibility=NoteVisibility.REPORTER_VISIBLE,
        created_at=note.created_at,
    )


def list_admin_incidents(
    db: Session,
    *,
    institution_id: str,
    status_filter: IncidentStatus | None,
    severity: IncidentSeverity | None,
    incident_type: IncidentType | None,
    assignee_id: str | None,
    department_id: str | None,
    date_from: datetime | None,
    date_to: datetime | None,
    search: str | None,
    sort: Literal["newest", "severity"],
    limit: int,
    offset: int,
    category: str | None = None,
    weekday: int | None = None,
    hour: int | None = None,
    tz: str | None = None,
) -> PaginatedAdminIncidentsResponse:
    """List and filter incidents strictly scoped to the admin's institution."""
    filters: list[Any] = [Incident.institution_id == institution_id]
    if status_filter is not None:
        filters.append(Incident.status == status_filter)
    if severity is not None:
        filters.append(Incident.severity == severity)
    if incident_type is not None:
        filters.append(Incident.type == incident_type)
    if category is not None and category.strip():
        cat_val = category.strip().lower()
        if cat_val == "unclassified":
            filters.append(Incident.category.is_(None))
        else:
            filters.append(Incident.category == cat_val)
    if assignee_id is not None:
        if assignee_id == "unassigned":
            filters.append(Incident.assignee_id.is_(None))
        else:
            filters.append(Incident.assignee_id == assignee_id)
    if department_id is not None:
        filters.append(Incident.department_id == department_id)

    tz_info: ZoneInfo | None = None
    if tz and tz.strip():
        try:
            tz_info = ZoneInfo(tz.strip())
        except ZoneInfoNotFoundError as exc:
            raise HTTPException(
                status_code=422,
                detail="Unsupported timezone filter.",
            ) from exc

    if date_from is not None:
        if tz_info is not None and date_from.tzinfo is None:
            filters.append(Incident.created_at >= ensure_utc(date_from.replace(tzinfo=tz_info)))
        else:
            filters.append(Incident.created_at >= ensure_utc(date_from))
    if date_to is not None:
        if tz_info is not None and date_to.tzinfo is None:
            filters.append(Incident.created_at <= ensure_utc(date_to.replace(tzinfo=tz_info)))
        else:
            filters.append(Incident.created_at <= ensure_utc(date_to))

    if search is not None and search.strip():
        escaped = (
            search.strip()
            .replace("\\", "\\\\")
            .replace("%", "\\%")
            .replace("_", "\\_")
        )
        pattern = f"%{escaped}%"
        filters.append(
            or_(
                Incident.reference.ilike(pattern, escape="\\"),
                Incident.description.ilike(pattern, escape="\\"),
            )
        )

    if weekday is not None or hour is not None:
        effective_tz = tz_info or ZoneInfo(settings.REPORTING_TIMEZONE or "Asia/Kolkata")
        id_ts_rows = db.execute(
            select(Incident.id, Incident.created_at)
            .where(*filters)
            .order_by(Incident.created_at.desc())
            .limit(2000)
        ).all()
        matched_ids: list[str] = []
        for row_id, created_at in id_ts_rows:
            if created_at is None:
                continue
            local_dt = ensure_utc(created_at).astimezone(effective_tz)
            if weekday is not None and local_dt.weekday() != weekday:
                continue
            if hour is not None and local_dt.hour != hour:
                continue
            matched_ids.append(row_id)
        if not matched_ids:
            return PaginatedAdminIncidentsResponse(
                items=[], total=0, limit=limit, offset=offset
            )
        filters.append(Incident.id.in_(matched_ids))

    total = db.scalar(select(func.count(Incident.id)).where(*filters)) or 0

    if sort == "severity":
        severity_rank = case(
            {
                IncidentSeverity.CRITICAL: 4,
                IncidentSeverity.HIGH: 3,
                IncidentSeverity.MEDIUM: 2,
                IncidentSeverity.LOW: 1,
            },
            value=Incident.severity,
            else_=0,
        )
        order_by_clauses = [severity_rank.desc(), Incident.created_at.desc()]
    else:
        order_by_clauses = [Incident.created_at.desc()]

    rows = list(
        db.scalars(
            select(Incident)
            .options(
                joinedload(Incident.reporter),
                joinedload(Incident.assignee),
                joinedload(Incident.department),
                selectinload(Incident.attachments),
            )
            .where(*filters)
            .order_by(*order_by_clauses)
            .limit(limit)
            .offset(offset)
        ).all()
    )
    return PaginatedAdminIncidentsResponse(
        items=[_to_admin_list_item(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


def get_admin_incident_detail(
    db: Session,
    *,
    incident_id: str,
    institution_scope: str | None,
) -> AdminIncidentDetail:
    """Load full institution-scoped incident detail without auto-changing status."""
    incident = _load_admin_incident(
        db,
        incident_id=incident_id,
        institution_scope=institution_scope,
    )
    return _to_admin_detail(db, incident)


def assign_incident(
    db: Session,
    *,
    incident_id: str,
    actor: User,
    institution_scope: str | None,
    payload: IncidentAssignRequest,
    ip_address: str | None,
) -> AdminIncidentDetail:
    """Assign an incident to an active admin of the same institution, or unassign."""
    incident = _load_admin_incident(
        db,
        incident_id=incident_id,
        institution_scope=institution_scope,
    )
    if payload.assignee_id is not None:
        assignee = require_institution_record(
            db.get(User, payload.assignee_id),
            institution_scope,
            detail="Assignee user not found.",
        )
        if (
            assignee.role != UserRole.ADMIN
            or not assignee.email_verified
            or assignee.status != AccountStatus.ACTIVE
        ):
            raise HTTPException(
                status_code=422,
                detail="Assignee must be an active administrator of the same institution.",
            )

    old_assignee_id = incident.assignee_id
    incident.assignee_id = payload.assignee_id
    db.add(
        IncidentEvent(
            incident_id=incident.id,
            institution_id=incident.institution_id,
            actor_id=actor.id,
            event_type=IncidentEventType.ASSIGNED,
            from_value=old_assignee_id,
            to_value=payload.assignee_id,
        )
    )
    write_audit_log(
        db,
        institution_id=incident.institution_id,
        actor_user_id=actor.id,
        action="incident.assigned",
        entity_type="incident",
        entity_id=incident.id,
        metadata={
            "reference": incident.reference,
            "from_assignee_id": old_assignee_id,
            "to_assignee_id": payload.assignee_id,
        },
        ip_address=ip_address,
    )
    if payload.assignee_id is not None:
        notification_service.notify_incident_assigned(
            db,
            incident=incident,
            assignee_id=payload.assignee_id,
        )
    db.commit()
    invalidate_institution_analytics_cache(incident.institution_id)

    refreshed = _load_admin_incident(
        db,
        incident_id=incident.id,
        institution_scope=institution_scope,
    )
    return _to_admin_detail(db, refreshed)


def override_incident_severity(
    db: Session,
    *,
    incident_id: str,
    actor: User,
    institution_scope: str | None,
    payload: IncidentSeverityUpdateRequest,
    ip_address: str | None,
) -> AdminIncidentDetail:
    """Override incident severity with a required reason and record event + audit log."""
    incident = _load_admin_incident(
        db,
        incident_id=incident_id,
        institution_scope=institution_scope,
    )
    old_severity = incident.severity
    incident.severity = payload.severity

    db.add(
        IncidentEvent(
            incident_id=incident.id,
            institution_id=incident.institution_id,
            actor_id=actor.id,
            event_type=IncidentEventType.SEVERITY_CHANGED,
            from_value=old_severity.value,
            to_value=payload.severity.value,
        )
    )
    write_audit_log(
        db,
        institution_id=incident.institution_id,
        actor_user_id=actor.id,
        action="incident.severity_overridden",
        entity_type="incident",
        entity_id=incident.id,
        metadata={
            "reference": incident.reference,
            "from_severity": old_severity.value,
            "to_severity": payload.severity.value,
            "reason": payload.reason,
        },
        ip_address=ip_address,
    )
    db.commit()
    invalidate_institution_threat_graph_cache(incident.institution_id)
    invalidate_institution_analytics_cache(incident.institution_id)
    mark_investigations_outdated_for_incident_change(
        db,
        institution_id=incident.institution_id,
        incident=incident,
        reason=f"Severity overridden on {incident.reference} to {payload.severity.value}",
        actor_user_id=actor.id,
    )

    refreshed = _load_admin_incident(
        db,
        incident_id=incident.id,
        institution_scope=institution_scope,
    )
    return _to_admin_detail(db, refreshed)


def change_incident_status(
    db: Session,
    *,
    incident_id: str,
    actor: User,
    institution_scope: str | None,
    payload: IncidentStatusUpdateRequest,
    ip_address: str | None,
) -> AdminIncidentDetail:
    """Transition incident status enforcing INCIDENT_STATUS_TRANSITIONS and resolution rules."""
    incident = _load_admin_incident(
        db,
        incident_id=incident_id,
        institution_scope=institution_scope,
    )
    old_status = incident.status
    target_status = payload.status

    if not can_transition_incident_status(old_status, target_status):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Invalid status transition from '{old_status.value}' "
                f"to '{target_status.value}'."
            ),
        )

    now = utc_now()
    if target_status == IncidentStatus.RESOLVED:
        if not payload.resolution_summary or payload.resolution_outcome is None:
            raise HTTPException(
                status_code=422,
                detail="Moving an incident to resolved requires resolution_summary and resolution_outcome.",
            )
        incident.status = IncidentStatus.RESOLVED
        incident.resolution_summary = payload.resolution_summary
        incident.resolution_outcome = payload.resolution_outcome
        incident.resolved_at = now

        db.add(
            IncidentEvent(
                incident_id=incident.id,
                institution_id=incident.institution_id,
                actor_id=actor.id,
                event_type=IncidentEventType.RESOLVED,
                from_value=old_status.value,
                to_value=IncidentStatus.RESOLVED.value,
            )
        )
        write_audit_log(
            db,
            institution_id=incident.institution_id,
            actor_user_id=actor.id,
            action="incident.resolved",
            entity_type="incident",
            entity_id=incident.id,
            metadata={
                "reference": incident.reference,
                "from_status": old_status.value,
                "to_status": IncidentStatus.RESOLVED.value,
                "resolution_outcome": payload.resolution_outcome.value,
            },
            ip_address=ip_address,
        )
    elif (
        old_status == IncidentStatus.RESOLVED
        and target_status == IncidentStatus.INVESTIGATING
    ):
        incident.status = IncidentStatus.INVESTIGATING
        incident.resolved_at = None

        db.add(
            IncidentEvent(
                incident_id=incident.id,
                institution_id=incident.institution_id,
                actor_id=actor.id,
                event_type=IncidentEventType.REOPENED,
                from_value=old_status.value,
                to_value=IncidentStatus.INVESTIGATING.value,
            )
        )
        write_audit_log(
            db,
            institution_id=incident.institution_id,
            actor_user_id=actor.id,
            action="incident.status_changed",
            entity_type="incident",
            entity_id=incident.id,
            metadata={
                "reference": incident.reference,
                "from_status": old_status.value,
                "to_status": IncidentStatus.INVESTIGATING.value,
                "reopened": True,
            },
            ip_address=ip_address,
        )
    else:
        incident.status = target_status
        if target_status == IncidentStatus.CLOSED:
            incident.closed_at = now

        db.add(
            IncidentEvent(
                incident_id=incident.id,
                institution_id=incident.institution_id,
                actor_id=actor.id,
                event_type=IncidentEventType.STATUS_CHANGED,
                from_value=old_status.value,
                to_value=target_status.value,
            )
        )
        write_audit_log(
            db,
            institution_id=incident.institution_id,
            actor_user_id=actor.id,
            action="incident.status_changed",
            entity_type="incident",
            entity_id=incident.id,
            metadata={
                "reference": incident.reference,
                "from_status": old_status.value,
                "to_status": target_status.value,
            },
            ip_address=ip_address,
        )

    notification_service.notify_incident_status_changed(
        db,
        incident=incident,
        new_status=target_status,
    )
    db.commit()
    invalidate_institution_threat_graph_cache(incident.institution_id)
    invalidate_institution_analytics_cache(incident.institution_id)
    mark_investigations_outdated_for_incident_change(
        db,
        institution_id=incident.institution_id,
        incident=incident,
        reason=f"Status updated on {incident.reference} to {target_status.value}",
        actor_user_id=actor.id,
    )
    refreshed = _load_admin_incident(
        db,
        incident_id=incident.id,
        institution_scope=institution_scope,
    )
    return _to_admin_detail(db, refreshed)


def add_admin_note(
    db: Session,
    *,
    incident_id: str,
    actor: User,
    institution_scope: str | None,
    payload: AdminNoteCreateRequest,
    ip_address: str | None,
) -> AdminIncidentNote:
    """Append an internal or reporter_visible plain-text investigation note."""
    incident = _load_admin_incident(
        db,
        incident_id=incident_id,
        institution_scope=institution_scope,
    )
    note = IncidentNote(
        incident_id=incident.id,
        institution_id=incident.institution_id,
        author_id=actor.id,
        body=payload.body,
        visibility=payload.visibility,
    )
    db.add(note)
    db.flush()

    db.add(
        IncidentEvent(
            incident_id=incident.id,
            institution_id=incident.institution_id,
            actor_id=actor.id,
            event_type=IncidentEventType.NOTE_ADDED,
            from_value=None,
            to_value=payload.visibility.value,
        )
    )
    write_audit_log(
        db,
        institution_id=incident.institution_id,
        actor_user_id=actor.id,
        action="incident.note_added",
        entity_type="incident_note",
        entity_id=note.id,
        metadata={
            "incident_id": incident.id,
            "reference": incident.reference,
            "visibility": payload.visibility.value,
            "author_id": actor.id,
        },
        ip_address=ip_address,
    )
    if payload.visibility == NoteVisibility.REPORTER_VISIBLE:
        notification_service.notify_admin_visible_note(db, incident=incident)
    db.commit()
    invalidate_institution_analytics_cache(incident.institution_id)
    db.refresh(note)

    return _to_admin_note(note, actor)


def populate_incident_ai_summary(*, incident_id: str, db_bind: Engine) -> None:
    """Background task generating ai_summary after HTTP submission returns safely."""
    bg_db = Session(bind=db_bind)
    try:
        incident = bg_db.get(Incident, incident_id)
        if incident is None:
            return

        raw_text = _combined_incident_text(incident.description, incident.suspicious_url)
        summary = FALLBACK_AI_SUMMARY
        analysis: AnalysisResult | None = None

        try:
            valid_classes = ("safe", "suspicious", "phishing", "concerning", "threatening")
            valid_cats = ("scam_phishing", "threat_harassment", "none")
            if (
                incident.ai_risk_score is not None
                and incident.ai_classification in valid_classes
            ):
                target_type: Literal["url", "message", "combined"] = (
                    "combined" if incident.suspicious_url else "message"
                )
                analysis = AnalysisResult(
                    target_type=target_type,
                    category=(
                        incident.category  # type: ignore[arg-type]
                        if incident.category in valid_cats
                        else "none"
                    ),
                    risk_score=incident.ai_risk_score,
                    threat_score=incident.threat_score or 0,
                    classification=incident.ai_classification,  # type: ignore[arg-type]
                    signals=[
                        AnalysisSignal.model_validate(item)
                        for item in (incident.ai_signals or [])
                    ],
                    model_version=incident.ai_model_version or "rules-only",
                    threat_model_version="rules-only",
                )
            else:
                analysis = analyze_content(
                    incident.description,
                    incident.suspicious_url or "",
                )
        except Exception as exc:
            logger.warning(
                "Background AI analysis preparation failed (%s); using fallback summary.",
                type(exc).__name__,
            )

        if analysis is not None:
            inst = bg_db.get(Institution, incident.institution_id)
            reporter = bg_db.get(User, incident.reporter_id)
            is_demo_inst = bool(inst and inst.is_demo)
            is_eval_inst = bool(inst and inst.is_evaluation)
            allow_llm = can_send_content_to_external_ai(
                is_minor=bool(reporter.is_minor) if reporter else False,
                ai_redacted_llm_consent=(
                    bool(reporter.ai_redacted_llm_consent) if reporter else False
                ),
                consent_withdrawn_at=reporter.consent_withdrawn_at if reporter else None,
                erased_at=reporter.erased_at if reporter else None,
                is_demo=is_demo_inst,
                is_evaluation=is_eval_inst,
                demo_allow_external_llm=settings.DEMO_ALLOW_EXTERNAL_LLM,
                evaluation_allow_external_llm=settings.EVALUATION_ALLOW_EXTERNAL_LLM,
            )
            try:
                summary = explain(analysis, raw_text, allow_llm=allow_llm)
            except Exception as exc:
                logger.warning(
                    "Background AI summary generation failed (%s); falling back to template.",
                    type(exc).__name__,
                )
                summary = build_template_explanation(analysis)

        incident.ai_summary = summary
        bg_db.commit()
    except Exception as exc:
        logger.warning("Background AI summary persistence failed (%s).", type(exc).__name__)
        bg_db.rollback()
    finally:
        bg_db.close()


def reanalyze_incident(
    db: Session,
    *,
    incident_id: str,
    actor: User,
    institution_scope: str | None,
    ip_address: str | None,
) -> AdminIncidentDetail:
    """Re-run threat analysis + explanation for an incident without altering severity/status."""
    incident = _load_admin_incident(
        db,
        incident_id=incident_id,
        institution_scope=institution_scope,
    )
    raw_text = _combined_incident_text(incident.description, incident.suspicious_url)
    analysis = analyze_content(incident.description, incident.suspicious_url or "")
    reporter = incident.reporter
    allow_llm = can_send_content_to_external_ai(
        is_minor=bool(reporter.is_minor) if reporter else False,
        ai_redacted_llm_consent=(
            bool(reporter.ai_redacted_llm_consent) if reporter else False
        ),
        consent_withdrawn_at=reporter.consent_withdrawn_at if reporter else None,
        erased_at=reporter.erased_at if reporter else None,
        is_demo=bool(actor.is_demo or (reporter and reporter.is_demo)),
        is_evaluation=bool(actor.is_evaluation or (reporter and reporter.is_evaluation)),
        demo_allow_external_llm=settings.DEMO_ALLOW_EXTERNAL_LLM,
        evaluation_allow_external_llm=settings.EVALUATION_ALLOW_EXTERNAL_LLM,
    )
    try:
        summary = explain(analysis, raw_text, allow_llm=allow_llm)
    except Exception as exc:
        logger.warning(
            "Incident reanalyze explanation failed (%s); falling back to template.",
            type(exc).__name__,
        )
        summary = build_template_explanation(analysis)

    previous_value = (
        f"{incident.ai_classification or 'unknown'} ({incident.ai_risk_score})"
        if incident.ai_risk_score is not None
        else None
    )
    incident.category = analysis.category
    incident.ai_risk_score = analysis.risk_score
    incident.threat_score = analysis.threat_score
    incident.ai_classification = analysis.classification
    incident.ai_signals = [sig.model_dump() for sig in analysis.signals]
    incident.ai_model_version = analysis.model_version
    incident.ai_summary = summary

    db.add(
        IncidentEvent(
            incident_id=incident.id,
            institution_id=incident.institution_id,
            actor_id=actor.id,
            event_type=IncidentEventType.AI_REANALYZED,
            from_value=previous_value,
            to_value=f"{analysis.classification} ({analysis.risk_score})",
        )
    )
    write_audit_log(
        db,
        institution_id=incident.institution_id,
        actor_user_id=actor.id,
        action="incident.ai_reanalyzed",
        entity_type="incident",
        entity_id=incident.id,
        metadata={
            "reference": incident.reference,
            "category": analysis.category,
            "risk_score": analysis.risk_score,
            "threat_score": analysis.threat_score,
            "classification": analysis.classification,
            "model_version": analysis.model_version,
        },
        ip_address=ip_address,
    )
    db.commit()
    invalidate_institution_threat_graph_cache(incident.institution_id)
    invalidate_institution_analytics_cache(incident.institution_id)
    mark_investigations_outdated_for_incident_change(
        db,
        institution_id=incident.institution_id,
        incident=incident,
        reason=f"AI threat analysis re-run on {incident.reference}",
        actor_user_id=actor.id,
    )

    refreshed = _load_admin_incident(
        db,
        incident_id=incident.id,
        institution_scope=institution_scope,
    )
    return _to_admin_detail(db, refreshed)
