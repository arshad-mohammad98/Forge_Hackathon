"""Reporter-side incident submission, listing, detail, and attachment streaming API routes."""

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.api.deps import get_institution_scope, require_roles
from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import check_user_rate_limit
from app.models import IncidentStatus, IncidentType, User, UserRole
from app.schemas.incident import (
    AdminIncidentDetail,
    IncidentCreatePayload,
    IncidentCreateResponse,
    PaginatedReporterIncidentsResponse,
    ReporterIncidentDetail,
    ReporterIncidentNote,
    ReporterNoteCreateRequest,
)
from app.services import incident_service
from app.services.file_service import (
    build_safe_content_disposition,
    validate_and_save_incident_attachments,
)

router = APIRouter(prefix="/incidents", tags=["incidents"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


def _raise_validation_error(exc: ValidationError) -> None:
    errors = []
    for err in exc.errors():
        cleaned = dict(err)
        cleaned.pop("ctx", None)
        cleaned.pop("url", None)
        errors.append(cleaned)
    raise HTTPException(status_code=422, detail=errors)


@router.post(
    "",
    response_model=IncidentCreateResponse,
    status_code=status.HTTP_201_CREATED,
)
async def submit_incident(
    request: Request,
    background_tasks: BackgroundTasks,
    incident_type: Annotated[IncidentType, Form(alias="type")],
    description: Annotated[str, Form()],
    suspicious_url: Annotated[str | None, Form()] = None,
    files: Annotated[list[UploadFile], File()] = [],
    actor: User = Depends(require_roles(UserRole.STUDENT, UserRole.FACULTY)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> IncidentCreateResponse:
    """Submit a new cybersecurity incident report with up to 3 image screenshots."""
    if institution_scope is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Reporter account must belong to an institution.",
        )

    check_user_rate_limit(
        "incidents:create",
        actor.id,
        max_requests=10,
        window_seconds=3600,
    )

    try:
        payload = IncidentCreatePayload(
            type=incident_type,
            description=description,
            suspicious_url=suspicious_url,
        )
    except ValidationError as exc:
        _raise_validation_error(exc)

    has_files = any((f.filename or "").strip() for f in (files or []))
    if actor.is_demo and has_files and not settings.DEMO_ALLOW_ATTACHMENTS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Uploading files or attachments is disabled in the live demo environment.",
        )
    if actor.is_evaluation and has_files and not settings.EVALUATION_ALLOW_ATTACHMENTS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="File attachments are disabled for hackathon evaluation accounts.",
        )

    saved_files = await validate_and_save_incident_attachments(
        institution_id=institution_scope,
        files=files,
    )
    created = await run_in_threadpool(
        incident_service.create_incident,
        db,
        actor=actor,
        institution_id=institution_scope,
        payload=payload,
        saved_files=saved_files,
        ip_address=_client_ip(request),
    )
    background_tasks.add_task(
        incident_service.populate_incident_ai_summary,
        incident_id=created.id,
        db_bind=db.get_bind(),
    )
    return created


@router.get("/mine", response_model=PaginatedReporterIncidentsResponse)
def list_my_incidents(
    status_filter: IncidentStatus | None = Query(default=None, alias="status"),
    type_filter: IncidentType | None = Query(default=None, alias="type"),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    actor: User = Depends(require_roles(UserRole.STUDENT, UserRole.FACULTY)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> PaginatedReporterIncidentsResponse:
    """Return paginated incidents reported by the authenticated student or faculty."""
    if institution_scope is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Reporter account must belong to an institution.",
        )
    return incident_service.list_my_incidents(
        db,
        reporter_id=actor.id,
        institution_id=institution_scope,
        status_filter=status_filter,
        type_filter=type_filter,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{incident_id}",
    response_model=ReporterIncidentDetail | AdminIncidentDetail,
)
def get_incident(
    incident_id: str,
    actor: User = Depends(
        require_roles(UserRole.STUDENT, UserRole.FACULTY, UserRole.ADMIN)
    ),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> ReporterIncidentDetail | AdminIncidentDetail:
    """Retrieve one incident if the caller is the reporter or same-institution admin."""
    return incident_service.get_incident_detail(
        db,
        incident_id=incident_id,
        actor=actor,
        institution_scope=institution_scope,
    )


@router.post(
    "/{incident_id}/notes",
    response_model=ReporterIncidentNote,
    status_code=status.HTTP_201_CREATED,
)
def add_reporter_note(
    incident_id: str,
    payload: ReporterNoteCreateRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.STUDENT, UserRole.FACULTY)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> ReporterIncidentNote:
    """Allow the incident reporter to add a reporter_visible follow-up note before closure."""
    return incident_service.add_reporter_note(
        db,
        incident_id=incident_id,
        actor=actor,
        institution_scope=institution_scope,
        payload=payload,
        ip_address=_client_ip(request),
    )


@router.get("/{incident_id}/attachments/{attachment_id}", response_model=None)
def download_incident_attachment(
    incident_id: str,
    attachment_id: str,
    actor: User = Depends(
        require_roles(UserRole.STUDENT, UserRole.FACULTY, UserRole.ADMIN)
    ),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> Response:
    """Stream an incident image attachment after checking reporter/admin scoping."""
    attachment, download = incident_service.get_accessible_attachment(
        db,
        incident_id=incident_id,
        attachment_id=attachment_id,
        actor=actor,
        institution_scope=institution_scope,
    )
    headers = {
        "Content-Disposition": build_safe_content_disposition(
            attachment.original_filename
        ),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
    }
    if download.local_path is not None:
        return FileResponse(
            path=download.local_path,
            media_type=attachment.content_type,
            headers=headers,
        )
    return Response(
        content=download.content_bytes or b"",
        media_type=attachment.content_type,
        headers=headers,
    )
