"""Business logic for isolated Judge Demo workspaces, role switching, reset, and cleanup."""

from __future__ import annotations

from datetime import datetime, timedelta
import shutil
import secrets
import threading
import time

from fastapi import HTTPException, status
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.rate_limit import rate_limiter
from app.core.security import (
    create_access_token,
    generate_refresh_token,
    hash_token,
)
from app.models import (
    AdminInvitation,
    ApprovalDecision,
    AuditLog,
    AwarenessModuleProgress,
    AwarenessPreference,
    AwarenessQuizAttempt,
    DemoWorkspace,
    Department,
    EmailVerificationToken,
    Incident,
    IncidentAttachment,
    IncidentCounter,
    IncidentEvent,
    IncidentNote,
    Institution,
    Investigation,
    InvestigationCounter,
    InvestigationEvidence,
    LoginAnomaly,
    LoginHistory,
    MonitoringEvent,
    MonitoringExposure,
    MonitoringWorkspace,
    Notification,
    RefreshToken,
    ResponseRecommendation,
    ScanResult,
    StaffProfile,
    StudentProfile,
    User,
    UserRole,
)
from app.schemas.auth import UserSummary
from app.schemas.demo import (
    DemoConfigResponse,
    DemoDepartmentItem,
    DemoExitResponse,
    DemoStartRequest,
    DemoStartResponse,
    DemoSwitchRoleRequest,
    DemoWorkspaceSessionInfo,
)
from app.services.common import ensure_utc, utc_now, write_audit_log
from app.services.demo_seed_service import (
    DEMO_DEPARTMENTS,
    create_demo_institution_and_identities,
    seed_workspace_activity_data,
)
from app.services.file_service import get_uploads_root
from app.services.threat_graph_service import invalidate_institution_threat_graph_cache
from app.services.analytics_service import invalidate_institution_analytics_cache

ALLOWED_DEMO_ROLES: tuple[UserRole, ...] = (
    UserRole.STUDENT,
    UserRole.FACULTY,
    UserRole.ADMIN,
)

# Process-local synchronization preventing concurrent double-click duplicate workspaces.
_DEMO_START_LOCK = threading.Lock()
_RECENT_IDEMPOTENCY: dict[tuple[str, str], float] = {}
_IDEMPOTENCY_TTL_SECONDS = 15.0


def _ensure_demo_enabled() -> None:
    if not settings.DEMO_MODE_ENABLED:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Live demo mode is disabled in this environment.",
        )


def _validate_demo_role(role: UserRole) -> None:
    if role not in ALLOWED_DEMO_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Super administrator access is not permitted in the public demo.",
        )


def _prune_recent_idempotency(now_mono: float) -> None:
    expired_keys = [
        k for k, ts in _RECENT_IDEMPOTENCY.items() if now_mono - ts > _IDEMPOTENCY_TTL_SECONDS
    ]
    for key in expired_keys:
        _RECENT_IDEMPOTENCY.pop(key, None)


def _revoke_workspace_refresh_tokens(
    db: Session,
    *,
    institution_id: str,
    now: datetime,
) -> None:
    demo_user_ids = list(
        db.scalars(
            select(User.id).where(
                User.institution_id == institution_id,
                User.is_demo.is_(True),
            )
        ).all()
    )
    if not demo_user_ids:
        return
    db.execute(
        update(RefreshToken)
        .where(
            RefreshToken.user_id.in_(demo_user_ids),
            RefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )


def _build_session_info(
    workspace: DemoWorkspace,
    inst: Institution,
    active_user: User,
    now: datetime,
) -> DemoWorkspaceSessionInfo:
    remaining = max(0, int((ensure_utc(workspace.expires_at) - now).total_seconds()))
    return DemoWorkspaceSessionInfo(
        workspace_id=workspace.id,
        institution_id=inst.id,
        institution_name=inst.name,
        current_role=workspace.current_role,
        expires_at=ensure_utc(workspace.expires_at),
        ttl_remaining_seconds=remaining,
        active_user_email=active_user.email,
        available_roles=list(ALLOWED_DEMO_ROLES),
    )


def _issue_demo_auth_payload(
    db: Session,
    *,
    workspace: DemoWorkspace,
    inst: Institution,
    active_user: User,
    now: datetime,
) -> tuple[DemoStartResponse, str]:
    raw_refresh = generate_refresh_token()
    db.add(
        RefreshToken(
            user_id=active_user.id,
            token_hash=hash_token(raw_refresh),
            expires_at=now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
        )
    )
    access_token = create_access_token(
        user_id=active_user.id,
        role=active_user.role.value,
        institution_id=active_user.institution_id,
        extra_claims={
            "demo": True,
            "dver": workspace.session_version,
        },
    )
    response = DemoStartResponse(
        access_token=access_token,
        user=UserSummary.model_validate(active_user),
        workspace=_build_session_info(workspace, inst, active_user, now),
    )
    return response, raw_refresh


def _delete_local_demo_uploads(institution_id: str) -> None:
    root = get_uploads_root()
    inst_dir = (root / "incidents" / institution_id).resolve()
    if inst_dir.is_relative_to(root) and inst_dir.is_dir():
        shutil.rmtree(inst_dir, ignore_errors=True)


def cleanup_expired_demo_workspaces(
    db: Session,
    *,
    limit: int = 10,
    now: datetime | None = None,
    commit: bool = True,
) -> int:
    """Safely purge bounded expired or exited demo workspaces without touching real tenants."""
    current_now = now or utc_now()
    workspaces = list(
        db.scalars(
            select(DemoWorkspace)
            .join(Institution, DemoWorkspace.institution_id == Institution.id)
            .where(
                Institution.is_demo.is_(True),
                or_(
                    DemoWorkspace.expires_at <= current_now,
                    DemoWorkspace.is_active.is_(False),
                ),
            )
            .order_by(DemoWorkspace.expires_at.asc())
            .limit(max(1, limit))
        ).all()
    )
    if not workspaces:
        return 0

    deleted_count = 0
    for ws in workspaces:
        inst = db.get(Institution, ws.institution_id)
        # Double verification invariant: never delete non-demo institutions.
        if inst is None or not inst.is_demo:
            continue

        inst_id = inst.id
        demo_user_ids = list(
            db.scalars(
                select(User.id).where(
                    User.institution_id == inst_id,
                    User.is_demo.is_(True),
                )
            ).all()
        )

        # Delete strictly in child-to-parent order because FKs use RESTRICT.
        db.execute(delete(AwarenessQuizAttempt).where(AwarenessQuizAttempt.institution_id == inst_id))
        db.execute(delete(AwarenessModuleProgress).where(AwarenessModuleProgress.institution_id == inst_id))
        db.execute(delete(AwarenessPreference).where(AwarenessPreference.institution_id == inst_id))
        db.execute(delete(ApprovalDecision).where(ApprovalDecision.institution_id == inst_id))
        db.execute(delete(ResponseRecommendation).where(ResponseRecommendation.institution_id == inst_id))
        db.execute(delete(InvestigationEvidence).where(InvestigationEvidence.institution_id == inst_id))
        db.execute(delete(MonitoringEvent).where(MonitoringEvent.institution_id == inst_id))
        db.execute(delete(MonitoringExposure).where(MonitoringExposure.institution_id == inst_id))
        db.execute(delete(MonitoringWorkspace).where(MonitoringWorkspace.institution_id == inst_id))
        db.execute(delete(Investigation).where(Investigation.institution_id == inst_id))
        db.execute(delete(InvestigationCounter).where(InvestigationCounter.institution_id == inst_id))
        db.execute(
            delete(IncidentAttachment).where(IncidentAttachment.institution_id == inst_id)
        )
        db.execute(delete(IncidentNote).where(IncidentNote.institution_id == inst_id))
        db.execute(delete(IncidentEvent).where(IncidentEvent.institution_id == inst_id))
        db.execute(delete(Notification).where(Notification.institution_id == inst_id))
        db.execute(delete(ScanResult).where(ScanResult.institution_id == inst_id))
        db.execute(delete(LoginAnomaly).where(LoginAnomaly.institution_id == inst_id))
        db.execute(delete(AuditLog).where(AuditLog.institution_id == inst_id))
        db.execute(delete(Incident).where(Incident.institution_id == inst_id))
        db.execute(delete(IncidentCounter).where(IncidentCounter.institution_id == inst_id))

        if demo_user_ids:
            db.execute(delete(LoginHistory).where(LoginHistory.user_id.in_(demo_user_ids)))
            db.execute(
                delete(EmailVerificationToken).where(
                    EmailVerificationToken.user_id.in_(demo_user_ids)
                )
            )
            db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(demo_user_ids)))
            db.execute(
                delete(StudentProfile).where(StudentProfile.user_id.in_(demo_user_ids))
            )
            db.execute(delete(StaffProfile).where(StaffProfile.user_id.in_(demo_user_ids)))

        db.execute(delete(DemoWorkspace).where(DemoWorkspace.id == ws.id))
        db.execute(
            delete(User).where(
                User.institution_id == inst_id,
                User.is_demo.is_(True),
            )
        )
        db.execute(delete(Department).where(Department.institution_id == inst_id))
        db.execute(
            delete(AdminInvitation).where(AdminInvitation.institution_id == inst_id)
        )
        db.execute(
            delete(Institution).where(
                Institution.id == inst_id,
                Institution.is_demo.is_(True),
            )
        )
        _delete_local_demo_uploads(inst_id)
        invalidate_institution_analytics_cache(inst_id)
        deleted_count += 1

    if commit:
        db.commit()
    return deleted_count


def get_demo_config() -> DemoConfigResponse:
    """Return non-sensitive public configuration flags for /demo."""
    return DemoConfigResponse(
        enabled=settings.DEMO_MODE_ENABLED,
        ttl_minutes=settings.DEMO_SESSION_TTL_MINUTES,
        allow_attachments=settings.DEMO_ALLOW_ATTACHMENTS,
        allow_external_llm=settings.DEMO_ALLOW_EXTERNAL_LLM,
    )


def _resolve_verified_workspace(
    db: Session,
    *,
    current_user: User,
    raw_demo_cookie: str | None,
    now: datetime,
) -> tuple[DemoWorkspace, Institution]:
    _ensure_demo_enabled()
    if not current_user.is_demo or current_user.institution_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Endpoint requires an active demo workspace session.",
        )
    if not raw_demo_cookie:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing demo workspace session cookie.",
        )

    workspace = db.scalar(
        select(DemoWorkspace).where(
            DemoWorkspace.session_hash == hash_token(raw_demo_cookie),
            DemoWorkspace.institution_id == current_user.institution_id,
        )
    )
    if (
        workspace is None
        or not workspace.is_active
        or ensure_utc(workspace.expires_at) <= now
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Demo workspace session has expired or ended.",
        )
    if (
        current_user.role != workspace.current_role
        or current_user.id != workspace.user_id_for_role(workspace.current_role)
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Demo workspace role mismatch. Please refresh your session.",
        )

    inst = db.get(Institution, workspace.institution_id)
    if inst is None or not inst.is_demo or not inst.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Demo workspace institution is no longer available.",
        )
    return workspace, inst


def start_demo_session(
    db: Session,
    *,
    payload: DemoStartRequest,
    raw_demo_cookie: str | None,
    ip_address: str | None,
) -> tuple[DemoStartResponse, str, str]:
    """Start or resume an isolated synthetic demo workspace for a judge browser session."""
    _ensure_demo_enabled()
    _validate_demo_role(payload.role)
    now = utc_now()
    client_ip = ip_address or "unknown"

    with _DEMO_START_LOCK:
        # 1. Reuse active unexpired workspace bound to this browser's httpOnly demo_session cookie.
        if raw_demo_cookie:
            existing_ws = db.scalar(
                select(DemoWorkspace).where(
                    DemoWorkspace.session_hash == hash_token(raw_demo_cookie),
                    DemoWorkspace.is_active.is_(True),
                )
            )
            if existing_ws is not None and ensure_utc(existing_ws.expires_at) > now:
                inst = db.get(Institution, existing_ws.institution_id)
                if inst is not None and inst.is_demo and inst.is_active:
                    prev_role = existing_ws.current_role
                    _revoke_workspace_refresh_tokens(
                        db,
                        institution_id=inst.id,
                        now=now,
                    )
                    existing_ws.current_role = payload.role
                    existing_ws.session_version += 1
                    existing_ws.last_activity_at = now
                    target_user_id = existing_ws.user_id_for_role(payload.role)
                    target_user = db.get(User, target_user_id) if target_user_id else None
                    if target_user is not None:
                        write_audit_log(
                            db,
                            institution_id=inst.id,
                            actor_user_id=target_user.id,
                            action="demo.session_resumed",
                            entity_type="demo_workspace",
                            entity_id=existing_ws.id,
                            metadata={
                                "previous_role": prev_role.value,
                                "active_role": payload.role.value,
                            },
                            ip_address=ip_address,
                        )
                        response, new_raw_refresh = _issue_demo_auth_payload(
                            db,
                            workspace=existing_ws,
                            inst=inst,
                            active_user=target_user,
                            now=now,
                        )
                        db.commit()
                        return response, raw_demo_cookie, new_raw_refresh

        # 2. Prevent concurrent double-clicks from allocating duplicate workspaces.
        if payload.idempotency_key:
            now_mono = time.monotonic()
            _prune_recent_idempotency(now_mono)
            idem_key = (client_ip, payload.idempotency_key)
            if idem_key in _RECENT_IDEMPOTENCY:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Demo workspace initialization is already in progress.",
                )
            _RECENT_IDEMPOTENCY[idem_key] = now_mono

        # 3. Bounded configurable per-IP rate limit (cannot be disabled cleanly; never <= 0).
        effective_start_limit = max(1, min(int(settings.DEMO_START_RATE_LIMIT), 200))
        effective_start_window = max(
            60, min(int(settings.DEMO_START_RATE_WINDOW_SECONDS), 86400)
        )
        window_minutes = max(1, round(effective_start_window / 60))
        window_label = (
            "hour"
            if effective_start_window == 3600
            else f"{window_minutes} minutes"
        )
        rate_limiter.check(
            "demo:start",
            client_ip,
            max_requests=effective_start_limit,
            window_seconds=effective_start_window,
            detail=(
                f"Demo session creation limit reached for this network "
                f"({effective_start_limit} new workspaces per {window_label}). "
                "Please wait a few minutes before starting another workspace, or continue inside your open demo browser tab."
            ),
        )

        # 4. Bounded lazy cleanup before checking workspace quota.
        cleanup_expired_demo_workspaces(db, limit=10, now=now, commit=False)

        effective_max_workspaces = max(
            1, min(int(settings.DEMO_MAX_ACTIVE_WORKSPACES), 500)
        )
        active_count = int(
            db.scalar(
                select(func.count(DemoWorkspace.id)).where(
                    DemoWorkspace.is_active.is_(True),
                    DemoWorkspace.expires_at > now,
                )
            )
            or 0
        )
        if active_count >= effective_max_workspaces:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    f"All {effective_max_workspaces} active demo workspace slots are currently in use. "
                    "Expired sessions clean up automatically; please wait briefly and try again."
                ),
            )

        # 5. Provision isolated synthetic institution, users, and seed dataset atomically.
        raw_demo_session = secrets.token_urlsafe(48)
        workspace_tag = secrets.token_hex(4)

        actors, departments, students, faculty_users = create_demo_institution_and_identities(
            db,
            workspace_tag=workspace_tag,
            now=now,
        )
        expires_at = now + timedelta(minutes=settings.DEMO_SESSION_TTL_MINUTES)

        workspace = DemoWorkspace(
            institution_id=actors.institution.id,
            session_hash=hash_token(raw_demo_session),
            student_user_id=actors.student_user.id,
            faculty_user_id=actors.faculty_user.id,
            admin_user_id=actors.admin_user.id,
            current_role=payload.role,
            session_version=1,
            is_active=True,
            expires_at=expires_at,
            last_activity_at=now,
        )
        db.add(workspace)
        db.flush()

        seed_workspace_activity_data(
            db,
            inst=actors.institution,
            departments=departments,
            students=students,
            faculty_users=faculty_users,
            admin_user=actors.admin_user,
            workspace_id=workspace.id,
            now=now,
        )

        active_user_id = workspace.user_id_for_role(payload.role)
        active_user = db.get(User, active_user_id) if active_user_id else None
        assert active_user is not None

        write_audit_log(
            db,
            institution_id=actors.institution.id,
            actor_user_id=active_user.id,
            action="demo.session_started",
            entity_type="demo_workspace",
            entity_id=workspace.id,
            metadata={
                "role": payload.role.value,
                "ttl_minutes": settings.DEMO_SESSION_TTL_MINUTES,
            },
            ip_address=ip_address,
        )
        response, raw_refresh = _issue_demo_auth_payload(
            db,
            workspace=workspace,
            inst=actors.institution,
            active_user=active_user,
            now=now,
        )
        db.commit()
        return response, raw_demo_session, raw_refresh


def switch_demo_role(
    db: Session,
    *,
    current_user: User,
    raw_demo_cookie: str | None,
    payload: DemoSwitchRoleRequest,
    ip_address: str | None,
) -> tuple[DemoStartResponse, str]:
    """Switch active role within the same workspace and revoke all previous tokens."""
    _validate_demo_role(payload.role)
    now = utc_now()
    workspace, inst = _resolve_verified_workspace(
        db,
        current_user=current_user,
        raw_demo_cookie=raw_demo_cookie,
        now=now,
    )
    rate_limiter.check(
        "demo:switch_role",
        workspace.id,
        max_requests=60,
        window_seconds=3600,
        detail="Too many demo role switches in a short period. Please wait a minute and try again.",
    )

    previous_role = workspace.current_role
    _revoke_workspace_refresh_tokens(db, institution_id=inst.id, now=now)

    workspace.current_role = payload.role
    workspace.session_version += 1
    workspace.last_activity_at = now

    new_user_id = workspace.user_id_for_role(payload.role)
    new_user = db.get(User, new_user_id) if new_user_id else None
    if new_user is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Synthetic demo identity is missing for the requested role.",
        )

    write_audit_log(
        db,
        institution_id=inst.id,
        actor_user_id=current_user.id,
        action="demo.role_switched",
        entity_type="demo_workspace",
        entity_id=workspace.id,
        metadata={
            "from_role": previous_role.value,
            "to_role": payload.role.value,
            "new_actor_id": new_user.id,
            "session_version": workspace.session_version,
        },
        ip_address=ip_address,
    )
    response, new_raw_refresh = _issue_demo_auth_payload(
        db,
        workspace=workspace,
        inst=inst,
        active_user=new_user,
        now=now,
    )
    db.commit()
    invalidate_institution_threat_graph_cache(inst.id)
    invalidate_institution_analytics_cache(inst.id)
    return response, new_raw_refresh


def get_demo_session(
    db: Session,
    *,
    current_user: User,
    raw_demo_cookie: str | None,
) -> DemoWorkspaceSessionInfo:
    """Return active isolated demo session status and TTL remaining."""
    now = utc_now()
    workspace, inst = _resolve_verified_workspace(
        db,
        current_user=current_user,
        raw_demo_cookie=raw_demo_cookie,
        now=now,
    )
    return _build_session_info(workspace, inst, current_user, now)


def get_demo_departments(
    db: Session,
    *,
    current_user: User,
    raw_demo_cookie: str | None,
) -> list[DemoDepartmentItem]:
    """Return departments strictly for the judge's isolated demo workspace."""
    now = utc_now()
    workspace, inst = _resolve_verified_workspace(
        db,
        current_user=current_user,
        raw_demo_cookie=raw_demo_cookie,
        now=now,
    )
    depts = list(
        db.scalars(
            select(Department)
            .where(Department.institution_id == inst.id)
            .order_by(Department.name.asc())
        ).all()
    )
    return [DemoDepartmentItem.model_validate(d) for d in depts]


def reset_demo_workspace(
    db: Session,
    *,
    current_user: User,
    raw_demo_cookie: str | None,
    ip_address: str | None,
) -> tuple[DemoStartResponse, str]:
    """Reset only the judge's active demo workspace back to initial seeded synthetic state."""
    now = utc_now()
    workspace, inst = _resolve_verified_workspace(
        db,
        current_user=current_user,
        raw_demo_cookie=raw_demo_cookie,
        now=now,
    )
    rate_limiter.check(
        "demo:reset",
        workspace.id,
        max_requests=15,
        window_seconds=3600,
        detail="Demo workspace reset limit reached (15 resets per hour). Please wait briefly before resetting again.",
    )
    inst_id = inst.id

    _revoke_workspace_refresh_tokens(db, institution_id=inst_id, now=now)

    demo_user_ids = list(
        db.scalars(
            select(User.id).where(
                User.institution_id == inst_id,
                User.is_demo.is_(True),
            )
        ).all()
    )

    # Clear transactional tables for this isolated workspace only.
    db.execute(delete(AwarenessQuizAttempt).where(AwarenessQuizAttempt.institution_id == inst_id))
    db.execute(delete(AwarenessModuleProgress).where(AwarenessModuleProgress.institution_id == inst_id))
    db.execute(delete(AwarenessPreference).where(AwarenessPreference.institution_id == inst_id))
    db.execute(delete(ApprovalDecision).where(ApprovalDecision.institution_id == inst_id))
    db.execute(delete(ResponseRecommendation).where(ResponseRecommendation.institution_id == inst_id))
    db.execute(delete(InvestigationEvidence).where(InvestigationEvidence.institution_id == inst_id))
    db.execute(delete(MonitoringEvent).where(MonitoringEvent.institution_id == inst_id))
    db.execute(delete(MonitoringExposure).where(MonitoringExposure.institution_id == inst_id))
    db.execute(delete(MonitoringWorkspace).where(MonitoringWorkspace.institution_id == inst_id))
    db.execute(delete(Investigation).where(Investigation.institution_id == inst_id))
    db.execute(delete(InvestigationCounter).where(InvestigationCounter.institution_id == inst_id))
    db.execute(
        delete(IncidentAttachment).where(IncidentAttachment.institution_id == inst_id)
    )
    db.execute(delete(IncidentNote).where(IncidentNote.institution_id == inst_id))
    db.execute(delete(IncidentEvent).where(IncidentEvent.institution_id == inst_id))
    db.execute(delete(Notification).where(Notification.institution_id == inst_id))
    db.execute(delete(ScanResult).where(ScanResult.institution_id == inst_id))
    db.execute(delete(LoginAnomaly).where(LoginAnomaly.institution_id == inst_id))
    db.execute(delete(AuditLog).where(AuditLog.institution_id == inst_id))
    db.execute(delete(Incident).where(Incident.institution_id == inst_id))
    db.execute(delete(IncidentCounter).where(IncidentCounter.institution_id == inst_id))
    if demo_user_ids:
        db.execute(delete(LoginHistory).where(LoginHistory.user_id.in_(demo_user_ids)))
    _delete_local_demo_uploads(inst_id)

    # Re-order departments and identities identically to initial seed order.
    dept_map = {
        d.name: d
        for d in db.scalars(
            select(Department).where(Department.institution_id == inst_id)
        ).all()
    }
    ordered_depts = [dept_map[name] for name in DEMO_DEPARTMENTS if name in dept_map]

    students = list(
        db.scalars(
            select(User)
            .where(
                User.institution_id == inst_id,
                User.role == UserRole.STUDENT,
                User.is_demo.is_(True),
            )
            .order_by(User.email.asc())
        ).all()
    )
    faculty_users = list(
        db.scalars(
            select(User)
            .where(
                User.institution_id == inst_id,
                User.role == UserRole.FACULTY,
                User.is_demo.is_(True),
            )
            .order_by(User.email.asc())
        ).all()
    )
    admin_user = db.get(User, workspace.admin_user_id)
    assert admin_user is not None

    workspace.session_version += 1
    workspace.last_activity_at = now

    seed_workspace_activity_data(
        db,
        inst=inst,
        departments=ordered_depts,
        students=students,
        faculty_users=faculty_users,
        admin_user=admin_user,
        workspace_id=workspace.id,
        now=now,
    )

    write_audit_log(
        db,
        institution_id=inst_id,
        actor_user_id=current_user.id,
        action="demo.workspace_reset",
        entity_type="demo_workspace",
        entity_id=workspace.id,
        metadata={
            "role": workspace.current_role.value,
            "session_version": workspace.session_version,
        },
        ip_address=ip_address,
    )
    response, new_raw_refresh = _issue_demo_auth_payload(
        db,
        workspace=workspace,
        inst=inst,
        active_user=current_user,
        now=now,
    )
    db.commit()
    invalidate_institution_threat_graph_cache(inst_id)
    invalidate_institution_analytics_cache(inst_id)
    return response, new_raw_refresh


def exit_demo_session(
    db: Session,
    *,
    current_user: User,
    raw_demo_cookie: str | None,
    ip_address: str | None,
) -> DemoExitResponse:
    """Terminate the current demo workspace session and revoke all active demo tokens."""
    now = utc_now()
    workspace, inst = _resolve_verified_workspace(
        db,
        current_user=current_user,
        raw_demo_cookie=raw_demo_cookie,
        now=now,
    )
    _revoke_workspace_refresh_tokens(db, institution_id=inst.id, now=now)
    workspace.is_active = False
    workspace.session_version += 1
    workspace.last_activity_at = now

    write_audit_log(
        db,
        institution_id=inst.id,
        actor_user_id=current_user.id,
        action="demo.session_exited",
        entity_type="demo_workspace",
        entity_id=workspace.id,
        metadata={"last_role": workspace.current_role.value},
        ip_address=ip_address,
    )
    db.commit()
    invalidate_institution_threat_graph_cache(inst.id)
    invalidate_institution_analytics_cache(inst.id)
    return DemoExitResponse(message="Demo session ended.")
