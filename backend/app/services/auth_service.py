"""Registration and email verification business logic."""

import logging
import secrets
import threading
import time
from datetime import datetime, timedelta
from typing import Literal

from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.public_cache import (
    get_cached_public_value,
    set_cached_public_value,
)
from app.core.rate_limit import (
    check_login_not_locked,
    clear_login_failures,
    rate_limiter,
    record_login_failure,
)
from app.core.security import (
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.models import (
    AccountStatus,
    AdminInvitation,
    ConsentRecord,
    DemoWorkspace,
    Department,
    EmailVerificationToken,
    Institution,
    InstitutionType,
    LoginHistory,
    PasswordResetToken,
    RefreshToken,
    StaffProfile,
    StudentProfile,
    User,
    UserRole,
)
from app.models.mixins import new_uuid
from app.schemas.auth import (
    AdminRegister,
    ChangePasswordRequest,
    EvaluationConfigResponse,
    EvaluationDepartmentItem,
    EvaluationRegister,
    FacultyRegister,
    ForgotPasswordRequest,
    LoginRequest,
    LoginResponse,
    MessageResponse,
    RegisterResponse,
    ResetPasswordRequest,
    StudentRegister,
    UserSummary,
    VerificationDeliveryStatusResponse,
    VerifyEmailResponse,
)
from app.services import login_anomaly_service
from app.services.analytics_service import invalidate_institution_analytics_cache
from app.services.common import (
    ensure_utc as _ensure_utc,
    revoke_all_user_refresh_tokens as _revoke_all_user_refresh_tokens,
    utc_now as _utc_now,
    write_audit_log as _write_audit_log,
)
from app.services.email_service import (
    BrevoEmailService,
    EmailService,
    SMTPEmailService,
)

logger = logging.getLogger(__name__)

_DELIVERY_TRACKER_LOCK = threading.Lock()
_DELIVERY_TRACKER: dict[str, tuple[Literal["queued", "sent", "failed"], float]] = {}
_DELIVERY_TRACKER_MAX = 2000
_DELIVERY_TRACKER_TTL_SECONDS = 900.0


def _set_delivery_status(
    tracking_id: str,
    delivery_status: Literal["queued", "sent", "failed"],
) -> None:
    now_mono = time.monotonic()
    with _DELIVERY_TRACKER_LOCK:
        if len(_DELIVERY_TRACKER) >= _DELIVERY_TRACKER_MAX:
            expired = [k for k, (_st, exp) in _DELIVERY_TRACKER.items() if exp <= now_mono]
            for k in expired:
                _DELIVERY_TRACKER.pop(k, None)
            if len(_DELIVERY_TRACKER) >= _DELIVERY_TRACKER_MAX:
                oldest = next(iter(_DELIVERY_TRACKER), None)
                if oldest is not None:
                    _DELIVERY_TRACKER.pop(oldest, None)
        _DELIVERY_TRACKER[tracking_id] = (
            delivery_status,
            now_mono + _DELIVERY_TRACKER_TTL_SECONDS,
        )


def get_verification_delivery_status(
    tracking_id: str,
) -> VerificationDeliveryStatusResponse:
    """Return tracked non-PII verification email delivery status without enumeration."""
    now_mono = time.monotonic()
    with _DELIVERY_TRACKER_LOCK:
        entry = _DELIVERY_TRACKER.get(tracking_id)
        if entry is None or entry[1] <= now_mono:
            _DELIVERY_TRACKER.pop(tracking_id, None)
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Verification delivery status unavailable or expired.",
            )
        return VerificationDeliveryStatusResponse(status=entry[0])

_DUPLICATE_ACCOUNT_DETAIL = (
    "Unable to complete registration with the provided email or institutional ID."
)
_GENERIC_RESEND_MESSAGE = (
    "If an unverified account exists for that email, a verification link has been sent."
)
_GENERIC_FORGOT_PASSWORD_MESSAGE = (
    "If an eligible active account exists for that email, password reset instructions have been sent."
)


def _safe_send_verification_email(
    email_service: EmailService,
    recipient_email: str,
    raw_token: str,
    *,
    tracking_id: str | None = None,
) -> bool:
    """Deliver verification email safely and record non-PII dispatch outcome."""
    t0 = time.perf_counter()
    delivered = True
    try:
        outcome = email_service.send_verification_email(recipient_email, raw_token)
        if outcome is False:
            delivered = False
    except Exception as exc:
        delivered = False
        logger.warning(
            "Verification email dispatch failed safely (%s).",
            type(exc).__name__,
        )
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    if tracking_id is not None:
        _set_delivery_status(tracking_id, "sent" if delivered else "failed")
    logger.info(
        "auth.verification_email_dispatch status=%s duration_ms=%.1f",
        "sent" if delivered else "failed",
        elapsed_ms,
    )
    return delivered


def _safe_send_password_reset_email(
    email_service: EmailService,
    recipient_email: str,
    raw_token: str,
) -> None:
    """Deliver password reset email safely without exposing tokens or secrets."""
    try:
        email_service.send_password_reset_email(recipient_email, raw_token)
    except Exception as exc:
        logger.warning(
            "Password reset email dispatch failed safely (%s).",
            type(exc).__name__,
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
            Institution.is_demo.is_(False),
            Institution.is_evaluation.is_(False),
            Institution.institution_type == InstitutionType.STANDARD,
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
            expires_at=now + timedelta(hours=settings.EMAIL_VERIFICATION_TOKEN_TTL),
        )
    )
    return raw_token


def _record_registration_consents(
    db: Session,
    *,
    user: User,
    institution_id: str,
    core_consented: bool,
    ai_redacted_llm_consent: bool,
    optional_analytics_consent: bool,
    is_minor: bool,
    guardian_consent_confirmed: bool,
    source: str,
) -> None:
    """Persist granular DPDP consent records for auditability without bundling."""
    policy_ver = settings.PRIVACY_POLICY_VERSION
    records = [
        ConsentRecord(
            user_id=user.id,
            institution_id=institution_id,
            purpose="core_security_processing",
            granted=core_consented,
            policy_version=policy_ver,
            source=source,
        ),
        ConsentRecord(
            user_id=user.id,
            institution_id=institution_id,
            purpose="external_ai_redacted",
            granted=(False if is_minor else ai_redacted_llm_consent),
            policy_version=policy_ver,
            source=source,
        ),
        ConsentRecord(
            user_id=user.id,
            institution_id=institution_id,
            purpose="optional_analytics",
            granted=(False if is_minor else optional_analytics_consent),
            policy_version=policy_ver,
            source=source,
        ),
    ]
    if is_minor:
        records.append(
            ConsentRecord(
                user_id=user.id,
                institution_id=institution_id,
                purpose="guardian_child_consent",
                granted=guardian_consent_confirmed,
                policy_version=policy_ver,
                source=source,
            )
        )
    db.add_all(records)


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
    is_evaluation: bool = False,
    ai_redacted_llm_consent: bool = False,
    optional_analytics_consent: bool = False,
    is_minor: bool = False,
    guardian_consent_confirmed: bool = False,
    guardian_email: str | None = None,
) -> User:
    """Create a pending_verification user with pre-generated UUID to avoid extra flushes."""
    effective_ai_consent = False if is_minor else bool(ai_redacted_llm_consent)
    effective_analytics = False if is_minor else bool(optional_analytics_consent)
    user = User(
        id=new_uuid(),
        institution_id=institution_id,
        department_id=department_id,
        role=role,
        status=AccountStatus.PENDING_VERIFICATION,
        full_name=full_name,
        email=email,
        password_hash=hash_password(password),
        email_verified=False,
        is_demo=False,
        is_evaluation=is_evaluation,
        phone=phone,
        consented_at=now if consented else None,
        ai_redacted_llm_consent=effective_ai_consent,
        ai_redacted_llm_consented_at=now if effective_ai_consent else None,
        optional_analytics_consent=effective_analytics,
        optional_analytics_consented_at=now if effective_analytics else None,
        is_minor=is_minor,
        guardian_consent_confirmed=bool(guardian_consent_confirmed) if is_minor else False,
        guardian_email=guardian_email if is_minor else None,
    )
    db.add(user)
    return user


def _finalize_registration(
    db: Session,
    *,
    user: User,
    institution_id: str,
    now: datetime,
    ip_address: str | None,
    email_service: EmailService,
    background_tasks: BackgroundTasks | None = None,
    audit_action: str = "user.registered",
    success_message: str = "Registration successful. Please verify your email address.",
) -> RegisterResponse:
    """Issue verification token, log registration audit event, commit once, and dispatch email."""
    t_commit_start = time.perf_counter()
    raw_token = _issue_verification_token(db, user.id, now)
    created_status = user.status
    created_role = user.role
    created_email = user.email
    is_evaluation = bool(user.is_evaluation)

    _write_audit_log(
        db,
        institution_id=institution_id,
        actor_user_id=user.id,
        action=audit_action,
        entity_type="user",
        entity_id=user.id,
        metadata={
            "role": created_role.value,
            "is_evaluation": is_evaluation,
        },
        ip_address=ip_address,
    )
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=_DUPLICATE_ACCOUNT_DETAIL,
        ) from exc
    commit_ms = (time.perf_counter() - t_commit_start) * 1000.0

    is_external_async_mailer = isinstance(
        email_service, (BrevoEmailService, SMTPEmailService)
    )
    if background_tasks is not None and is_external_async_mailer:
        tracking_id = secrets.token_urlsafe(24)
        _set_delivery_status(tracking_id, "queued")
        background_tasks.add_task(
            _safe_send_verification_email,
            email_service,
            created_email,
            raw_token,
            tracking_id=tracking_id,
        )
        delivery_status: Literal["sent", "queued", "failed"] = "queued"
    elif background_tasks is not None:
        # Local console/noop or mock doubles run instantaneously without tracking delay.
        tracking_id = None
        delivered = _safe_send_verification_email(
            email_service, created_email, raw_token
        )
        delivery_status = "sent" if delivered else "failed"
    else:
        tracking_id = None
        delivered = _safe_send_verification_email(
            email_service, created_email, raw_token
        )
        delivery_status = "sent" if delivered else "failed"

    logger.info(
        "auth.register_completed role=%s is_evaluation=%s commit_ms=%.1f delivery=%s",
        created_role.value,
        is_evaluation,
        commit_ms,
        delivery_status,
    )
    return RegisterResponse(
        message=success_message,
        status=created_status,
        role=created_role,
        email_delivery_status=delivery_status,
        email_delivery_tracking_id=tracking_id,
    )


def register_student(
    db: Session,
    payload: StudentRegister,
    email_service: EmailService,
    ip_address: str | None,
    background_tasks: BackgroundTasks | None = None,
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
        ai_redacted_llm_consent=payload.ai_redacted_llm_consent,
        optional_analytics_consent=payload.optional_analytics_consent,
        is_minor=payload.is_minor,
        guardian_consent_confirmed=payload.guardian_consent_confirmed,
        guardian_email=payload.guardian_email,
    )
    _record_registration_consents(
        db,
        user=user,
        institution_id=institution.id,
        core_consented=payload.terms_accepted,
        ai_redacted_llm_consent=payload.ai_redacted_llm_consent,
        optional_analytics_consent=payload.optional_analytics_consent,
        is_minor=payload.is_minor,
        guardian_consent_confirmed=payload.guardian_consent_confirmed,
        source="registration_student",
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
        background_tasks=background_tasks,
    )


def register_faculty(
    db: Session,
    payload: FacultyRegister,
    email_service: EmailService,
    ip_address: str | None,
    background_tasks: BackgroundTasks | None = None,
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
        ai_redacted_llm_consent=payload.ai_redacted_llm_consent,
        optional_analytics_consent=payload.optional_analytics_consent,
        is_minor=payload.is_minor,
        guardian_consent_confirmed=payload.guardian_consent_confirmed,
        guardian_email=payload.guardian_email,
    )
    _record_registration_consents(
        db,
        user=user,
        institution_id=institution.id,
        core_consented=bool(payload.terms_accepted),
        ai_redacted_llm_consent=payload.ai_redacted_llm_consent,
        optional_analytics_consent=payload.optional_analytics_consent,
        is_minor=payload.is_minor,
        guardian_consent_confirmed=payload.guardian_consent_confirmed,
        source="registration_faculty",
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
        background_tasks=background_tasks,
    )


def register_admin(
    db: Session,
    payload: AdminRegister,
    email_service: EmailService,
    ip_address: str | None,
    background_tasks: BackgroundTasks | None = None,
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
        ai_redacted_llm_consent=payload.ai_redacted_llm_consent,
        optional_analytics_consent=payload.optional_analytics_consent,
        is_minor=payload.is_minor,
        guardian_consent_confirmed=payload.guardian_consent_confirmed,
        guardian_email=payload.guardian_email,
    )
    _record_registration_consents(
        db,
        user=user,
        institution_id=institution.id,
        core_consented=bool(payload.terms_accepted),
        ai_redacted_llm_consent=payload.ai_redacted_llm_consent,
        optional_analytics_consent=payload.optional_analytics_consent,
        is_minor=payload.is_minor,
        guardian_consent_confirmed=payload.guardian_consent_confirmed,
        source="registration_admin",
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
        background_tasks=background_tasks,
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
    if (
        user is None
        or user.is_demo
        or user.status != AccountStatus.PENDING_VERIFICATION
    ):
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
        metadata={
            "status": user.status.value,
            "is_evaluation": user.is_evaluation,
        },
        ip_address=ip_address,
    )
    db.commit()
    if user.status == AccountStatus.ACTIVE:
        invalidate_institution_analytics_cache(user.institution_id)

    message = (
        "Your email has been verified. You can now sign in."
        if user.status == AccountStatus.ACTIVE
        else "Your email is verified and your account is awaiting administrator approval."
    )
    return VerifyEmailResponse(
        message=message,
        status=user.status,
    )


def get_evaluation_config(db: Session) -> EvaluationConfigResponse:
    """Return whether personal-email evaluation signup is enabled and its seeded departments."""
    if not settings.EVALUATION_SIGNUP_ENABLED:
        return EvaluationConfigResponse(enabled=False)

    bind = db.get_bind()
    cache_key = (
        f"eval_config:{int(settings.EVALUATION_ALLOW_ATTACHMENTS)}:"
        f"{int(settings.EVALUATION_ALLOW_EXTERNAL_LLM)}"
    )
    cached = get_cached_public_value(bind, cache_key)
    if cached is not None:
        return cached

    institution = db.scalar(
        select(Institution).where(
            Institution.is_evaluation.is_(True),
            Institution.institution_type == InstitutionType.EVALUATION,
            Institution.is_demo.is_(False),
            Institution.is_active.is_(True),
        )
    )
    if institution is None:
        return EvaluationConfigResponse(enabled=False)

    departments = list(
        db.scalars(
            select(Department)
            .where(Department.institution_id == institution.id)
            .order_by(Department.name.asc())
        ).all()
    )
    response = EvaluationConfigResponse(
        enabled=True,
        institution_name=institution.name,
        departments=[
            EvaluationDepartmentItem.model_validate(dept) for dept in departments
        ],
        allow_attachments=settings.EVALUATION_ALLOW_ATTACHMENTS,
        allow_external_llm=settings.EVALUATION_ALLOW_EXTERNAL_LLM,
    )
    set_cached_public_value(bind, cache_key, response)
    return response


def register_evaluation_student(
    db: Session,
    payload: EvaluationRegister,
    email_service: EmailService,
    ip_address: str | None,
    background_tasks: BackgroundTasks | None = None,
) -> RegisterResponse:
    """Register a personal-email student exclusively inside the seeded evaluation university."""
    if not settings.EVALUATION_SIGNUP_ENABLED:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Personal-email evaluation registration is currently disabled.",
        )

    institution = db.scalar(
        select(Institution).where(
            Institution.is_evaluation.is_(True),
            Institution.institution_type == InstitutionType.EVALUATION,
            Institution.is_demo.is_(False),
            Institution.is_active.is_(True),
        )
    )
    if institution is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Evaluation environment is not provisioned yet.",
        )

    _validate_department(db, institution.id, payload.department_id)
    _ensure_email_unused(db, payload.email)

    now = _utc_now()
    user = _create_pending_user(
        db,
        institution_id=institution.id,
        department_id=payload.department_id,
        role=UserRole.STUDENT,
        full_name=payload.full_name,
        email=payload.email,
        password=payload.password,
        phone=None,
        consented=payload.accepted_notice,
        now=now,
        is_evaluation=True,
        ai_redacted_llm_consent=payload.ai_redacted_llm_consent,
        optional_analytics_consent=payload.optional_analytics_consent,
        is_minor=payload.is_minor,
        guardian_consent_confirmed=payload.guardian_consent_confirmed,
        guardian_email=payload.guardian_email,
    )
    _record_registration_consents(
        db,
        user=user,
        institution_id=institution.id,
        core_consented=payload.accepted_notice,
        ai_redacted_llm_consent=payload.ai_redacted_llm_consent,
        optional_analytics_consent=payload.optional_analytics_consent,
        is_minor=payload.is_minor,
        guardian_consent_confirmed=payload.guardian_consent_confirmed,
        source="registration_evaluation",
    )
    enrollment_number = f"EVAL-{secrets.token_hex(6).upper()}"
    db.add(
        StudentProfile(
            user_id=user.id,
            enrollment_number=enrollment_number,
            course="Hackathon Evaluation Program",
            current_year="Evaluator",
            semester="Evaluation",
        )
    )
    return _finalize_registration(
        db,
        user=user,
        institution_id=institution.id,
        now=now,
        ip_address=ip_address,
        email_service=email_service,
        background_tasks=background_tasks,
        audit_action="user.registered_evaluation",
        success_message=(
            "Evaluation account created. Check your email inbox to verify your email address before signing in."
        ),
    )


def resend_verification(
    db: Session,
    email: str,
    email_service: EmailService,
    background_tasks: BackgroundTasks | None = None,
    ip_address: str | None = None,
) -> MessageResponse:
    """Issue a new verification token with uniform rate limiting and silent repeat cooldown."""
    rate_limiter.check(
        "auth:resend:email",
        email,
        max_requests=15,
        window_seconds=3600,
        detail="Too many verification requests for this email. Try again later.",
    )
    user = db.scalar(select(User).where(User.email == email))
    if (
        user is not None
        and not user.is_demo
        and not user.email_verified
        and user.status == AccountStatus.PENDING_VERIFICATION
    ):
        now = _utc_now()
        cooldown_cutoff = now - timedelta(
            seconds=settings.RESEND_VERIFICATION_COOLDOWN_SECONDS
        )
        recent_count = (
            db.scalar(
                select(func.count(EmailVerificationToken.id)).where(
                    EmailVerificationToken.user_id == user.id,
                    EmailVerificationToken.created_at >= cooldown_cutoff,
                )
            )
            or 0
        )
        # Allow immediate initial resend after signup, then throttle duplicates silently
        # within RESEND_VERIFICATION_COOLDOWN_SECONDS to avoid account enumeration.
        if recent_count < 2:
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
            _write_audit_log(
                db,
                institution_id=user.institution_id,
                actor_user_id=user.id,
                action="auth.verification_resent",
                entity_type="user",
                entity_id=user.id,
                metadata={"is_evaluation": user.is_evaluation},
                ip_address=ip_address,
            )
            db.commit()
            if background_tasks is not None:
                background_tasks.add_task(
                    _safe_send_verification_email,
                    email_service,
                    user.email,
                    raw_token,
                )
            else:
                _safe_send_verification_email(email_service, user.email, raw_token)

    return MessageResponse(message=_GENERIC_RESEND_MESSAGE)


def request_password_reset(
    db: Session,
    payload: ForgotPasswordRequest,
    email_service: EmailService,
    ip_address: str | None,
    background_tasks: BackgroundTasks | None = None,
) -> MessageResponse:
    """Send a single-use password reset link to active non-demo accounts without enumeration."""
    ip_key = (ip_address or "unknown").strip() or "unknown"
    rate_limiter.check(
        "auth:forgot:ip",
        ip_key,
        max_requests=15,
        window_seconds=900,
        detail="Too many password reset requests. Please try again later.",
    )
    rate_limiter.check(
        "auth:forgot:email",
        payload.email,
        max_requests=5,
        window_seconds=900,
        detail="Too many password reset requests. Please try again later.",
    )

    user = db.scalar(select(User).where(User.email == payload.email))
    if (
        user is not None
        and not user.is_demo
        and user.email_verified
        and user.status == AccountStatus.ACTIVE
    ):
        now = _utc_now()
        db.execute(
            update(PasswordResetToken)
            .where(
                PasswordResetToken.user_id == user.id,
                PasswordResetToken.used_at.is_(None),
            )
            .values(used_at=now)
        )
        raw_token = secrets.token_urlsafe(32)
        db.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=hash_token(raw_token),
                expires_at=now + timedelta(minutes=settings.PASSWORD_RESET_TOKEN_TTL),
            )
        )
        _write_audit_log(
            db,
            institution_id=user.institution_id,
            actor_user_id=user.id,
            action="auth.password_reset_requested",
            entity_type="user",
            entity_id=user.id,
            metadata={"is_evaluation": user.is_evaluation},
            ip_address=ip_address,
        )
        db.commit()
        if background_tasks is not None:
            background_tasks.add_task(
                _safe_send_password_reset_email,
                email_service,
                user.email,
                raw_token,
            )
        else:
            _safe_send_password_reset_email(email_service, user.email, raw_token)

    return MessageResponse(message=_GENERIC_FORGOT_PASSWORD_MESSAGE)


def reset_password(
    db: Session,
    payload: ResetPasswordRequest,
    ip_address: str | None,
) -> MessageResponse:
    """Reset password using a valid single-use hashed token and revoke all refresh sessions."""
    now = _utc_now()
    token_row = db.scalar(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == hash_token(payload.token)
        )
    )
    if (
        token_row is None
        or token_row.used_at is not None
        or _ensure_utc(token_row.expires_at) <= now
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired password reset token.",
        )

    user = db.get(User, token_row.user_id)
    if (
        user is None
        or user.is_demo
        or not user.email_verified
        or user.status != AccountStatus.ACTIVE
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired password reset token.",
        )

    user.password_hash = hash_password(payload.new_password)
    db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
        )
        .values(used_at=now)
    )
    _revoke_all_user_refresh_tokens(db, user.id, now)
    clear_login_failures(user.email)
    _write_audit_log(
        db,
        institution_id=user.institution_id,
        actor_user_id=user.id,
        action="auth.password_reset_completed",
        entity_type="user",
        entity_id=user.id,
        metadata={
            "revoked_all_refresh_tokens": True,
            "is_evaluation": user.is_evaluation,
        },
        ip_address=ip_address,
    )
    db.commit()

    return MessageResponse(
        message="Password reset successfully. Sign in with your new password."
    )


def _record_failed_login(
    db: Session,
    *,
    user: User | None,
    email_attempted: str,
    reason: str,
    ip_address: str | None,
    user_agent: str | None,
) -> None:
    attempt = LoginHistory(
        user_id=user.id if user else None,
        email_attempted=email_attempted,
        success=False,
        ip_address=ip_address,
        user_agent=user_agent[:512] if user_agent else None,
    )
    db.add(attempt)
    db.flush()
    _write_audit_log(
        db,
        institution_id=user.institution_id if user else None,
        actor_user_id=user.id if user else None,
        action="auth.login_failed",
        entity_type="user",
        entity_id=(
            user.id
            if user
            else f"unregistered:{hash_token(email_attempted)[:16]}"
        ),
        metadata={"reason": reason},
        ip_address=ip_address,
    )
    db.commit()
    try:
        login_anomaly_service.evaluate_recent_login_attempt(
            db,
            attempt_id=attempt.id,
        )
    except Exception as exc:
        logger.warning("Failed login anomaly hook failed (%s).", type(exc).__name__)


def _run_login_anomaly_in_background(attempt_id: str) -> None:
    """Evaluate advisory login anomaly rules on a fresh scoped DB session after login response."""
    from app.core.database import SessionLocal

    bg_db = SessionLocal()
    try:
        login_anomaly_service.evaluate_recent_login_attempt(
            bg_db,
            attempt_id=attempt_id,
        )
    except Exception as exc:
        logger.warning("Background login anomaly hook failed (%s).", type(exc).__name__)
    finally:
        bg_db.close()


def login_user(
    db: Session,
    payload: LoginRequest,
    ip_address: str | None,
    user_agent: str | None,
    *,
    background_tasks: BackgroundTasks | None = None,
) -> tuple[LoginResponse, str]:
    """Authenticate credentials in strict order, enforce status, and issue tokens."""
    check_login_not_locked(ip_address, payload.email)

    user = db.scalar(select(User).where(User.email == payload.email))
    if (
        user is None
        or not verify_password(payload.password, user.password_hash)
        or user.is_demo
        or user.erased_at is not None
    ):
        _record_failed_login(
            db,
            user=user,
            email_attempted=payload.email,
            reason="invalid_credentials",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        record_login_failure(ip_address, payload.email)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if user.consent_withdrawn_at is not None:
        _record_failed_login(
            db,
            user=user,
            email_attempted=payload.email,
            reason="consent_withdrawn",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account data processing consent was withdrawn. Contact Privacy & Grievance support if you wish to re-register.",
        )

    if not user.email_verified:
        _record_failed_login(
            db,
            user=user,
            email_attempted=payload.email,
            reason="email_not_verified",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Please verify your email before logging in. "
                f"Account status: {user.status.value}."
            ),
        )

    if user.status == AccountStatus.PENDING_APPROVAL:
        _record_failed_login(
            db,
            user=user,
            email_attempted=payload.email,
            reason="pending_approval",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Your account is awaiting administrator approval. "
                f"Account status: {user.status.value}."
            ),
        )

    if user.status != AccountStatus.ACTIVE:
        _record_failed_login(
            db,
            user=user,
            email_attempted=payload.email,
            reason=user.status.value,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Account cannot log in. Status: {user.status.value}.",
        )

    now = _utc_now()
    user.last_login_at = now
    access_token = create_access_token(
        user_id=user.id,
        role=user.role.value,
        institution_id=user.institution_id,
    )
    raw_refresh = generate_refresh_token()
    db.add(
        RefreshToken(
            user_id=user.id,
            token_hash=hash_token(raw_refresh),
            expires_at=now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
        )
    )
    success_attempt = LoginHistory(
        user_id=user.id,
        email_attempted=user.email,
        success=True,
        ip_address=ip_address,
        user_agent=user_agent[:512] if user_agent else None,
    )
    db.add(success_attempt)
    db.flush()
    _write_audit_log(
        db,
        institution_id=user.institution_id,
        actor_user_id=user.id,
        action="auth.login_success",
        entity_type="user",
        entity_id=user.id,
        metadata={"role": user.role.value},
        ip_address=ip_address,
    )
    user_summary = UserSummary.model_validate(user)
    db.commit()
    clear_login_failures(user.email)

    from app.core.database import engine as app_engine

    if background_tasks is not None and db.get_bind() is app_engine:
        background_tasks.add_task(
            _run_login_anomaly_in_background,
            attempt_id=success_attempt.id,
        )
    else:
        try:
            login_anomaly_service.evaluate_recent_login_attempt(
                db,
                attempt_id=success_attempt.id,
            )
        except Exception as exc:
            logger.warning("Login success anomaly hook failed (%s).", type(exc).__name__)

    return (
        LoginResponse(
            access_token=access_token,
            user=user_summary,
        ),
        raw_refresh,
    )


def refresh_session(
    db: Session,
    raw_refresh_token: str | None,
    ip_address: str | None,
) -> tuple[LoginResponse, str]:
    """Rotate refresh token; revoke all user refresh tokens if reuse is detected."""
    if not raw_refresh_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing refresh token.",
        )

    now = _utc_now()
    token_row = db.scalar(
        select(RefreshToken).where(
            RefreshToken.token_hash == hash_token(raw_refresh_token)
        )
    )
    if token_row is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid refresh token.",
        )

    if token_row.revoked_at is not None:
        # Reuse of an already-rotated/revoked refresh token indicates theft;
        # immediately revoke every active refresh session for that user.
        _revoke_all_user_refresh_tokens(db, token_row.user_id, now)
        owner = db.get(User, token_row.user_id)
        _write_audit_log(
            db,
            institution_id=owner.institution_id if owner else None,
            actor_user_id=token_row.user_id,
            action="auth.refresh_reuse_detected",
            entity_type="refresh_token",
            entity_id=token_row.id,
            metadata={"revoked_all": True},
            ip_address=ip_address,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token reuse detected. All sessions revoked.",
        )

    if _ensure_utc(token_row.expires_at) <= now:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token has expired.",
        )

    user = db.get(User, token_row.user_id)
    if (
        user is None
        or not user.email_verified
        or user.status != AccountStatus.ACTIVE
        or user.erased_at is not None
        or user.consent_withdrawn_at is not None
    ):
        token_row.revoked_at = now
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account is inactive or suspended.",
        )

    extra_claims: dict[str, object] | None = None
    if user.is_demo:
        if not settings.DEMO_MODE_ENABLED:
            token_row.revoked_at = now
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Live demo mode is currently disabled.",
            )
        workspace = db.scalar(
            select(DemoWorkspace).where(
                DemoWorkspace.institution_id == user.institution_id
            )
        )
        if (
            workspace is None
            or not workspace.is_active
            or _ensure_utc(workspace.expires_at) <= now
            or user.role != workspace.current_role
            or user.id != workspace.user_id_for_role(workspace.current_role)
        ):
            token_row.revoked_at = now
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Demo session has expired or switched roles.",
            )
        workspace.last_activity_at = now
        extra_claims = {
            "demo": True,
            "dver": workspace.session_version,
        }

    token_row.revoked_at = now
    new_raw_refresh = generate_refresh_token()
    db.add(
        RefreshToken(
            user_id=user.id,
            token_hash=hash_token(new_raw_refresh),
            expires_at=now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
        )
    )
    access_token = create_access_token(
        user_id=user.id,
        role=user.role.value,
        institution_id=user.institution_id,
        extra_claims=extra_claims,
    )
    user_summary = UserSummary.model_validate(user)
    db.commit()

    return (
        LoginResponse(
            access_token=access_token,
            user=user_summary,
        ),
        new_raw_refresh,
    )


def logout_session(
    db: Session,
    raw_refresh_token: str | None,
    ip_address: str | None,
) -> MessageResponse:
    """Revoke the current refresh token if present and write a logout audit entry."""
    started = time.perf_counter()
    revoked = False
    if raw_refresh_token:
        row = db.execute(
            select(RefreshToken, User.institution_id)
            .outerjoin(User, User.id == RefreshToken.user_id)
            .where(RefreshToken.token_hash == hash_token(raw_refresh_token))
        ).first()
        if row is not None:
            token_row, inst_id = row
            if token_row.revoked_at is None:
                now = _utc_now()
                token_row.revoked_at = now
                _write_audit_log(
                    db,
                    institution_id=inst_id,
                    actor_user_id=token_row.user_id,
                    action="auth.logout",
                    entity_type="refresh_token",
                    entity_id=token_row.id,
                    metadata={},
                    ip_address=ip_address,
                )
                db.commit()
                revoked = True

    logger.info(
        "auth.logout_completed revoked=%s duration_ms=%.1f",
        revoked,
        (time.perf_counter() - started) * 1000.0,
    )
    return MessageResponse(message="Logged out successfully.")


def change_password(
    db: Session,
    current_user: User,
    payload: ChangePasswordRequest,
    ip_address: str | None,
) -> MessageResponse:
    """Verify current password, update hash, and revoke all refresh tokens."""
    if current_user.is_demo:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Password changes are disabled in demo mode.",
        )
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )
    if payload.new_password == payload.current_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must differ from current password.",
        )

    now = _utc_now()
    current_user.password_hash = hash_password(payload.new_password)
    _revoke_all_user_refresh_tokens(db, current_user.id, now)
    _write_audit_log(
        db,
        institution_id=current_user.institution_id,
        actor_user_id=current_user.id,
        action="auth.password_changed",
        entity_type="user",
        entity_id=current_user.id,
        metadata={"revoked_all_refresh_tokens": True},
        ip_address=ip_address,
    )
    db.commit()

    return MessageResponse(message="Password updated. All refresh sessions revoked.")


def get_user_login_history(
    db: Session,
    user_id: str,
    limit: int = 20,
) -> list[LoginHistory]:
    """Return recent login attempts for the authenticated user."""
    return list(
        db.scalars(
            select(LoginHistory)
            .where(LoginHistory.user_id == user_id)
            .order_by(LoginHistory.created_at.desc())
            .limit(limit)
        ).all()
    )
