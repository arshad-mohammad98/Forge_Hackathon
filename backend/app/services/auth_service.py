"""Registration and email verification business logic."""

import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import hash_password, hash_token
from app.models import (
    AccountStatus,
    AdminInvitation,
    AuditLog,
    Department,
    EmailVerificationToken,
    Institution,
    StaffProfile,
    StudentProfile,
    User,
    UserRole,
)
from app.schemas.auth import (
    AdminRegister,
    FacultyRegister,
    MessageResponse,
    RegisterResponse,
    StudentRegister,
    VerifyEmailResponse,
)
from app.services.email_service import EmailService

VERIFICATION_TOKEN_TTL_HOURS = 24
_DUPLICATE_ACCOUNT_DETAIL = (
    "Unable to complete registration with the provided email or institutional ID."
)
_GENERIC_RESEND_MESSAGE = (
    "If an unverified account exists for that email, a verification link has been sent."
)


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_utc(dt: datetime) -> datetime:
    """Normalize naive SQLite timestamps to UTC-aware datetimes for safe comparison."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _write_audit_log(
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


def _get_active_institution_and_verify_domain(
    db: Session,
    institution_id: str,
    email: str,
) -> Institution:
    institution = db.scalar(
        select(Institution).where(
            Institution.id == institution_id,
            Institution.is_active.is_(True),
        )
    )
    if institution is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or inactive institution.",
        )

    email_domain = email.rsplit("@", 1)[1].lower()
    expected_domain = institution.email_domain.strip().lower()
    if email_domain != expected_domain:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Email domain does not match the selected institution's domain "
                f"(@{institution.email_domain})."
            ),
        )
    return institution


def _validate_department(
    db: Session,
    institution_id: str,
    department_id: str | None,
) -> None:
    if department_id is None:
        return
    dept = db.scalar(
        select(Department).where(
            Department.id == department_id,
            Department.institution_id == institution_id,
        )
    )
    if dept is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected department does not belong to the selected institution.",
        )


def _ensure_email_unused(db: Session, email: str) -> None:
    existing = db.scalar(select(User.id).where(User.email == email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=_DUPLICATE_ACCOUNT_DETAIL,
        )


def _ensure_enrollment_unused(
    db: Session,
    institution_id: str,
    enrollment_number: str,
) -> None:
    existing = db.scalar(
        select(StudentProfile.user_id)
        .join(User, User.id == StudentProfile.user_id)
        .where(
            User.institution_id == institution_id,
            StudentProfile.enrollment_number == enrollment_number,
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=_DUPLICATE_ACCOUNT_DETAIL,
        )


def _ensure_employee_id_unused(
    db: Session,
    institution_id: str,
    employee_id: str,
) -> None:
    existing = db.scalar(
        select(StaffProfile.user_id)
        .join(User, User.id == StaffProfile.user_id)
        .where(
            User.institution_id == institution_id,
            StaffProfile.employee_id == employee_id,
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=_DUPLICATE_ACCOUNT_DETAIL,
        )


def _issue_verification_token(db: Session, user_id: str, now: datetime) -> str:
    raw_token = secrets.token_urlsafe(32)
    db.add(
        EmailVerificationToken(
            user_id=user_id,
            token_hash=hash_token(raw_token),
            expires_at=now + timedelta(hours=VERIFICATION_TOKEN_TTL_HOURS),
        )
    )
    return raw_token


def _create_pending_user(
    db: Session,
    *,
    institution_id: str,
    department_id: str | None,
    role: UserRole,
    full_name: str,
    email: str,
    password: str,
    phone: str | None,
    consented: bool,
    now: datetime,
) -> User:
    """Create a pending_verification user and flush to detect uniqueness conflicts."""
    user = User(
        institution_id=institution_id,
        department_id=department_id,
        role=role,
        status=AccountStatus.PENDING_VERIFICATION,
        full_name=full_name,
        email=email,
        password_hash=hash_password(password),
        email_verified=False,
        phone=phone,
        consented_at=now if consented else None,
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=_DUPLICATE_ACCOUNT_DETAIL,
        ) from exc
    return user


def _finalize_registration(
    db: Session,
    *,
    user: User,
    institution_id: str,
    now: datetime,
    ip_address: str | None,
    email_service: EmailService,
) -> RegisterResponse:
    """Issue verification token, log registration audit event, commit, and email user."""
    raw_token = _issue_verification_token(db, user.id, now)
    _write_audit_log(
        db,
        institution_id=institution_id,
        actor_user_id=user.id,
        action="user.registered",
        entity_type="user",
        entity_id=user.id,
        metadata={"role": user.role.value},
        ip_address=ip_address,
    )
    db.commit()
    email_service.send_verification_email(user.email, raw_token)
    return RegisterResponse(
        message="Registration successful. Please verify your email address.",
        status=user.status,
        role=user.role,
    )


def register_student(
    db: Session,
    payload: StudentRegister,
    email_service: EmailService,
    ip_address: str | None,
) -> RegisterResponse:
    """Register a student user in pending_verification status and send verification link."""
    institution = _get_active_institution_and_verify_domain(
        db, payload.institution_id, payload.email
    )
    _validate_department(db, institution.id, payload.department_id)
    _ensure_email_unused(db, payload.email)
    _ensure_enrollment_unused(db, institution.id, payload.enrollment_number)

    now = _utc_now()
    user = _create_pending_user(
        db,
        institution_id=institution.id,
        department_id=payload.department_id,
        role=UserRole.STUDENT,
        full_name=payload.full_name,
        email=payload.email,
        password=payload.password,
        phone=payload.phone,
        consented=payload.terms_accepted,
        now=now,
    )
    db.add(
        StudentProfile(
            user_id=user.id,
            enrollment_number=payload.enrollment_number,
            course=payload.course,
            current_year=payload.current_year,
            semester=payload.semester,
        )
    )
    return _finalize_registration(
        db,
        user=user,
        institution_id=institution.id,
        now=now,
        ip_address=ip_address,
        email_service=email_service,
    )


def register_faculty(
    db: Session,
    payload: FacultyRegister,
    email_service: EmailService,
    ip_address: str | None,
) -> RegisterResponse:
    """Register a faculty user in pending_verification status and send verification link."""
    institution = _get_active_institution_and_verify_domain(
        db, payload.institution_id, payload.email
    )
    _validate_department(db, institution.id, payload.department_id)
    _ensure_email_unused(db, payload.email)
    _ensure_employee_id_unused(db, institution.id, payload.employee_id)

    now = _utc_now()
    user = _create_pending_user(
        db,
        institution_id=institution.id,
        department_id=payload.department_id,
        role=UserRole.FACULTY,
        full_name=payload.full_name,
        email=payload.email,
        password=payload.password,
        phone=payload.phone,
        consented=bool(payload.terms_accepted),
        now=now,
    )
    db.add(
        StaffProfile(
            user_id=user.id,
            employee_id=payload.employee_id,
            designation=payload.designation,
        )
    )
    return _finalize_registration(
        db,
        user=user,
        institution_id=institution.id,
        now=now,
        ip_address=ip_address,
        email_service=email_service,
    )


def register_admin(
    db: Session,
    payload: AdminRegister,
    email_service: EmailService,
    ip_address: str | None,
) -> RegisterResponse:
    """Register an invitation-only institution administrator in pending_verification status."""
    institution = _get_active_institution_and_verify_domain(
        db, payload.institution_id, payload.email
    )
    _validate_department(db, institution.id, payload.department_id)

    now = _utc_now()
    invite = db.scalar(
        select(AdminInvitation).where(
            AdminInvitation.institution_id == institution.id,
            AdminInvitation.code_hash == hash_token(payload.invitation_code),
        )
    )
    if (
        invite is None
        or invite.used_at is not None
        or _ensure_utc(invite.expires_at) <= now
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid, expired, or already used admin invitation code.",
        )

    _ensure_email_unused(db, payload.email)
    _ensure_employee_id_unused(db, institution.id, payload.employee_id)

    user = _create_pending_user(
        db,
        institution_id=institution.id,
        department_id=payload.department_id,
        role=UserRole.ADMIN,
        full_name=payload.full_name,
        email=payload.email,
        password=payload.password,
        phone=payload.phone,
        consented=bool(payload.terms_accepted),
        now=now,
    )
    db.add(
        StaffProfile(
            user_id=user.id,
            employee_id=payload.employee_id,
            designation=payload.designation,
        )
    )

    # Mark invitation used only after user and profile creation succeed.
    invite.used_at = now
    invite.used_by = user.id

    _write_audit_log(
        db,
        institution_id=institution.id,
        actor_user_id=user.id,
        action="admin_invitation.used",
        entity_type="admin_invitation",
        entity_id=invite.id,
        metadata={"user_id": user.id},
        ip_address=ip_address,
    )
    return _finalize_registration(
        db,
        user=user,
        institution_id=institution.id,
        now=now,
        ip_address=ip_address,
        email_service=email_service,
    )


def verify_email(
    db: Session,
    raw_token: str,
    ip_address: str | None,
) -> VerifyEmailResponse:
    """Verify an email token and transition account status based on role."""
    now = _utc_now()
    token_row = db.scalar(
        select(EmailVerificationToken).where(
            EmailVerificationToken.token_hash == hash_token(raw_token)
        )
    )
    if (
        token_row is None
        or token_row.used_at is not None
        or _ensure_utc(token_row.expires_at) <= now
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired verification token.",
        )

    user = db.get(User, token_row.user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired verification token.",
        )

    token_row.used_at = now
    user.email_verified = True

    if user.role == UserRole.STUDENT or user.role == UserRole.SUPER_ADMIN:
        user.status = AccountStatus.ACTIVE
    else:
        user.status = AccountStatus.PENDING_APPROVAL

    _write_audit_log(
        db,
        institution_id=user.institution_id,
        actor_user_id=user.id,
        action="user.email_verified",
        entity_type="user",
        entity_id=user.id,
        metadata={"status": user.status.value},
        ip_address=ip_address,
    )
    db.commit()

    return VerifyEmailResponse(
        message="Email verified successfully.",
        status=user.status,
    )


def resend_verification(
    db: Session,
    email: str,
    email_service: EmailService,
) -> MessageResponse:
    """Issue a new verification token if an unverified account exists without leaking existence."""
    user = db.scalar(select(User).where(User.email == email))
    if (
        user is not None
        and not user.email_verified
        and user.status == AccountStatus.PENDING_VERIFICATION
    ):
        now = _utc_now()
        # Invalidate older unredeemed verification tokens for this user.
        db.execute(
            update(EmailVerificationToken)
            .where(
                EmailVerificationToken.user_id == user.id,
                EmailVerificationToken.used_at.is_(None),
            )
            .values(used_at=now)
        )
        raw_token = _issue_verification_token(db, user.id, now)
        db.commit()
        email_service.send_verification_email(user.email, raw_token)

    return MessageResponse(message=_GENERIC_RESEND_MESSAGE)
