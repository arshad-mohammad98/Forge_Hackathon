"""Admin user approval, suspension, invitation, and institution onboarding services."""

import secrets
from datetime import timedelta
from typing import Literal

from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import require_institution_record
from app.core.public_cache import invalidate_public_catalog_cache
from app.core.security import hash_token
from app.models import (
    AccountStatus,
    AdminInvitation,
    Department,
    Institution,
    User,
    UserRole,
)
from app.schemas.admin import (
    AdminInvitationCreate,
    AdminInvitationCreatedResponse,
    AdminInvitationListItem,
    DepartmentsCreate,
    InstitutionCreate,
    PaginatedInvitationsResponse,
    PaginatedUsersResponse,
    UserActionResponse,
)
from app.schemas.auth import UserSummary
from app.services.analytics_service import invalidate_institution_analytics_cache
from app.services.common import (
    ensure_utc,
    revoke_all_user_refresh_tokens,
    utc_now,
    write_audit_log,
)
from app.services.email_service import EmailService, NoopEmailService


def _invitation_status(invite: AdminInvitation, now_dt) -> Literal["unused", "used", "expired"]:
    if invite.used_at is not None:
        return "used"
    if ensure_utc(invite.expires_at) <= now_dt:
        return "expired"
    return "unused"


def list_pending_users(
    db: Session,
    *,
    actor: User,
    institution_scope: str | None,
    limit: int,
    offset: int,
) -> PaginatedUsersResponse:
    """List pending_approval accounts visible to the calling admin or super_admin."""
    target_role = (
        UserRole.ADMIN if actor.role == UserRole.SUPER_ADMIN else UserRole.FACULTY
    )
    filters = [
        User.status == AccountStatus.PENDING_APPROVAL,
        User.role == target_role,
    ]
    if institution_scope is not None:
        filters.append(User.institution_id == institution_scope)

    total = db.scalar(select(func.count(User.id)).where(*filters)) or 0
    rows = list(
        db.scalars(
            select(User)
            .where(*filters)
            .order_by(User.created_at.asc())
            .limit(limit)
            .offset(offset)
        ).all()
    )
    return PaginatedUsersResponse(
        items=[UserSummary.model_validate(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


def review_pending_user(
    db: Session,
    *,
    actor: User,
    institution_scope: str | None,
    target_user_id: str,
    approve: bool,
    reason: str | None,
    email_service: EmailService,
    ip_address: str | None,
    background_tasks: BackgroundTasks | None = None,
) -> UserActionResponse:
    """Approve or reject a pending_approval user within strict role and tenant bounds."""
    target = require_institution_record(
        db.get(User, target_user_id),
        institution_scope,
        detail="User not found.",
    )
    if target.id == actor.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Users cannot approve or reject their own account.",
        )

    if actor.role == UserRole.ADMIN and target.role != UserRole.FACULTY:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Institution administrators can only review faculty accounts.",
        )
    if actor.role == UserRole.SUPER_ADMIN and target.role != UserRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Super administrators can only review administrator accounts.",
        )

    if target.status != AccountStatus.PENDING_APPROVAL:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Only pending_approval accounts can be reviewed "
                f"(current status: {target.status.value})."
            ),
        )
    if not target.email_verified:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User email must be verified before approval.",
        )

    target.status = AccountStatus.ACTIVE if approve else AccountStatus.SUSPENDED
    action = "user.approved" if approve else "user.rejected"
    write_audit_log(
        db,
        institution_id=target.institution_id,
        actor_user_id=actor.id,
        action=action,
        entity_type="user",
        entity_id=target.id,
        metadata={
            "target_user_id": target.id,
            "target_role": target.role.value,
            "reason": reason,
        },
        ip_address=ip_address,
    )
    db.commit()
    invalidate_institution_analytics_cache(target.institution_id)
    db.refresh(target)

    # Demo accounts must never emit external or console emails.
    effective_email_service: EmailService = (
        NoopEmailService()
        if (actor.is_demo or target.is_demo)
        else email_service
    )

    if background_tasks is not None:
        background_tasks.add_task(
            effective_email_service.send_account_status_email,
            target.email,
            full_name=target.full_name,
            approved=approve,
            reason=reason,
        )
    else:
        effective_email_service.send_account_status_email(
            target.email,
            full_name=target.full_name,
            approved=approve,
            reason=reason,
        )
    verb = "approved" if approve else "rejected"
    return UserActionResponse(
        message=f"User account {verb}.",
        user=UserSummary.model_validate(target),
    )


def set_user_suspension(
    db: Session,
    *,
    actor: User,
    institution_scope: str | None,
    target_user_id: str,
    suspend: bool,
    reason: str | None,
    ip_address: str | None,
) -> UserActionResponse:
    """Suspend or reactivate an account, revoking all refresh tokens on suspension."""
    target = require_institution_record(
        db.get(User, target_user_id),
        institution_scope,
        detail="User not found.",
    )
    if target.id == actor.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Users cannot suspend or reactivate their own account.",
        )

    if target.role == UserRole.SUPER_ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Super administrator accounts cannot be suspended via this endpoint.",
        )
    if actor.role == UserRole.ADMIN and target.role == UserRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrators cannot suspend or reactivate other administrators.",
        )

    now = utc_now()
    if suspend:
        if target.status == AccountStatus.SUSPENDED:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="User account is already suspended.",
            )
        target.status = AccountStatus.SUSPENDED
        revoke_all_user_refresh_tokens(db, target.id, now)
        action = "user.suspended"
        msg = "User account suspended and active sessions revoked."
    else:
        if target.status != AccountStatus.SUSPENDED:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Only suspended accounts can be reactivated.",
            )
        if target.erased_at is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot reactivate an erased account.",
            )
        if target.consent_withdrawn_at is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot reactivate an account whose processing consent was withdrawn.",
            )
        if not target.email_verified:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot reactivate an unverified account.",
            )
        target.status = AccountStatus.ACTIVE
        action = "user.reactivated"
        msg = "User account reactivated."

    write_audit_log(
        db,
        institution_id=target.institution_id,
        actor_user_id=actor.id,
        action=action,
        entity_type="user",
        entity_id=target.id,
        metadata={
            "target_user_id": target.id,
            "target_role": target.role.value,
            "reason": reason,
        },
        ip_address=ip_address,
    )
    db.commit()
    invalidate_institution_analytics_cache(target.institution_id)
    db.refresh(target)
    return UserActionResponse(
        message=msg,
        user=UserSummary.model_validate(target),
    )


def list_users(
    db: Session,
    *,
    institution_scope: str | None,
    role: UserRole | None,
    status_filter: AccountStatus | None,
    limit: int,
    offset: int,
) -> PaginatedUsersResponse:
    """List users scoped to institution (or platform-wide for super_admin)."""
    filters = []
    if institution_scope is not None:
        filters.append(User.institution_id == institution_scope)
    if role is not None:
        filters.append(User.role == role)
    if status_filter is not None:
        filters.append(User.status == status_filter)

    total = db.scalar(select(func.count(User.id)).where(*filters)) or 0
    rows = list(
        db.scalars(
            select(User)
            .where(*filters)
            .order_by(User.created_at.desc())
            .limit(limit)
            .offset(offset)
        ).all()
    )
    return PaginatedUsersResponse(
        items=[UserSummary.model_validate(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


def create_admin_invitation(
    db: Session,
    *,
    actor: User,
    payload: AdminInvitationCreate,
    ip_address: str | None,
) -> AdminInvitationCreatedResponse:
    """Issue a single-use admin invitation storing only the SHA-256 hash."""
    institution = db.get(Institution, payload.institution_id)
    if institution is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Institution not found.",
        )
    if not institution.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot issue invitation for an inactive institution.",
        )
    if institution.is_demo or institution.is_evaluation:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Administrator invitations cannot be issued for demo or evaluation institutions.",
        )

    now = utc_now()
    plain_code = f"{institution.code.upper()}-ADM-{secrets.token_urlsafe(18)}"
    expires_at = now + timedelta(days=payload.expires_in_days)

    invite = AdminInvitation(
        institution_id=institution.id,
        code_hash=hash_token(plain_code),
        designation=payload.designation,
        created_by=actor.id,
        expires_at=expires_at,
    )
    db.add(invite)
    db.flush()

    write_audit_log(
        db,
        institution_id=institution.id,
        actor_user_id=actor.id,
        action="admin_invitation.created",
        entity_type="admin_invitation",
        entity_id=invite.id,
        metadata={
            "target_institution_id": institution.id,
            "designation": payload.designation,
            "reason": None,
        },
        ip_address=ip_address,
    )
    db.commit()

    return AdminInvitationCreatedResponse(
        id=invite.id,
        institution_id=invite.institution_id,
        designation=invite.designation,
        expires_at=invite.expires_at,
        invitation_code=plain_code,
    )


def list_admin_invitations(
    db: Session,
    *,
    limit: int,
    offset: int,
) -> PaginatedInvitationsResponse:
    """List admin invitations with computed status (never exposing plain or hashed codes)."""
    now = utc_now()
    total = db.scalar(select(func.count(AdminInvitation.id))) or 0
    rows = list(
        db.scalars(
            select(AdminInvitation)
            .order_by(AdminInvitation.created_at.desc())
            .limit(limit)
            .offset(offset)
        ).all()
    )
    return PaginatedInvitationsResponse(
        items=[
            AdminInvitationListItem(
                id=row.id,
                institution_id=row.institution_id,
                designation=row.designation,
                status=_invitation_status(row, now),
                expires_at=row.expires_at,
                used_at=row.used_at,
                created_at=row.created_at,
            )
            for row in rows
        ],
        total=total,
        limit=limit,
        offset=offset,
    )


def revoke_admin_invitation(
    db: Session,
    *,
    actor: User,
    invitation_id: str,
    reason: str | None,
    ip_address: str | None,
) -> AdminInvitationListItem:
    """Revoke an unused admin invitation by expiring it immediately."""
    invite = db.get(AdminInvitation, invitation_id)
    if invite is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invitation not found.",
        )

    now = utc_now()
    if _invitation_status(invite, now) != "unused":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only unused invitations can be revoked.",
        )

    invite.expires_at = now
    write_audit_log(
        db,
        institution_id=invite.institution_id,
        actor_user_id=actor.id,
        action="admin_invitation.revoked",
        entity_type="admin_invitation",
        entity_id=invite.id,
        metadata={
            "target_institution_id": invite.institution_id,
            "reason": reason,
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(invite)

    return AdminInvitationListItem(
        id=invite.id,
        institution_id=invite.institution_id,
        designation=invite.designation,
        status=_invitation_status(invite, utc_now()),
        expires_at=invite.expires_at,
        used_at=invite.used_at,
        created_at=invite.created_at,
    )


def create_institution(
    db: Session,
    *,
    actor: User,
    payload: InstitutionCreate,
    ip_address: str | None,
) -> Institution:
    """Onboard a new institution (super_admin only)."""
    existing = db.scalar(
        select(Institution.id).where(Institution.code == payload.code)
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An institution with this code already exists.",
        )

    inst = Institution(
        name=payload.name,
        code=payload.code,
        email_domain=payload.email_domain,
        is_active=True,
    )
    db.add(inst)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An institution with this code already exists.",
        ) from exc

    write_audit_log(
        db,
        institution_id=inst.id,
        actor_user_id=actor.id,
        action="institution.created",
        entity_type="institution",
        entity_id=inst.id,
        metadata={
            "target_institution_id": inst.id,
            "code": inst.code,
            "email_domain": inst.email_domain,
            "reason": None,
        },
        ip_address=ip_address,
    )
    db.commit()
    invalidate_public_catalog_cache(db.get_bind())
    db.refresh(inst)
    return inst


def add_institution_departments(
    db: Session,
    *,
    actor: User,
    institution_id: str,
    payload: DepartmentsCreate,
    ip_address: str | None,
) -> list[Department]:
    """Add one or more departments to an existing institution."""
    inst = db.get(Institution, institution_id)
    if inst is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Institution not found.",
        )

    dept_names = payload.resolved_names()
    existing_names = {
        name.lower()
        for name in db.scalars(
            select(Department.name).where(Department.institution_id == inst.id)
        ).all()
    }
    duplicates = [name for name in dept_names if name.lower() in existing_names]
    if duplicates:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Department(s) already exist for this institution: {', '.join(duplicates)}.",
        )

    created: list[Department] = [
        Department(institution_id=inst.id, name=name) for name in dept_names
    ]
    db.add_all(created)
    db.flush()

    write_audit_log(
        db,
        institution_id=inst.id,
        actor_user_id=actor.id,
        action="institution.departments_added",
        entity_type="institution",
        entity_id=inst.id,
        metadata={
            "target_institution_id": inst.id,
            "departments": dept_names,
            "reason": None,
        },
        ip_address=ip_address,
    )
    db.commit()
    invalidate_public_catalog_cache(db.get_bind())
    for dept in created:
        db.refresh(dept)
    return created


def list_all_institutions(
    db: Session,
    *,
    limit: int,
    offset: int,
) -> list[Institution]:
    """Return all non-demo institutions for super_admin governance."""
    return list(
        db.scalars(
            select(Institution)
            .where(
                Institution.is_demo.is_(False),
                Institution.is_evaluation.is_(False),
            )
            .order_by(Institution.created_at.desc())
            .limit(limit)
            .offset(offset)
        ).all()
    )
