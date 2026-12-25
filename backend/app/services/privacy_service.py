"""Service layer for DPDP privacy notices, consent withdrawal, data export, erasure, and grievances."""

from __future__ import annotations

from datetime import datetime
import re
import secrets

from fastapi import HTTPException, status
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session

from app.api.deps import require_institution_record
from app.core.config import is_configured_contact_email, settings
from app.core.privacy import redact_pii
from app.core.security import verify_password
from app.models import (
    AccountStatus,
    AdminInvitation,
    ApprovalDecision,
    AuditLog,
    ConsentRecord,
    AwarenessModuleProgress,
    AwarenessPreference,
    AwarenessQuizAttempt,
    EmailVerificationToken,
    GrievanceStatus,
    Incident,
    IncidentEvent,
    IncidentNote,
    Institution,
    Investigation,
    InvestigationEvidence,
    LoginAnomaly,
    LoginHistory,
    MonitoringEvent,
    MonitoringExposure,
    MonitoringWorkspace,
    Notification,
    PasswordResetToken,
    PrivacyGrievance,
    RefreshToken,
    ResponseRecommendation,
    ScanResult,
    StaffProfile,
    StudentProfile,
    User,
    UserRole,
)
from app.schemas.privacy import (
    AdminPrivacyGrievanceItem,
    ConsentActionResponse,
    ConsentLedgerItem,
    ConsentUpdateRequest,
    ErasureRequest,
    ErasureResponse,
    GrievanceOfficerInfo,
    GrievanceReviewRequest,
    GrievanceSubmitResponse,
    PaginatedAdminGrievancesResponse,
    PersonalDataExportPayload,
    PrivacyGrievanceCreateRequest,
    PrivacyGrievanceItem,
    PrivacyOverviewResponse,
    PrivacyPolicyResponse,
    ProcessingPurposeItem,
    RetentionScheduleItem,
    UserConsentState,
    WithdrawConsentRequest,
)
from app.services.common import (
    revoke_all_user_refresh_tokens,
    utc_now,
    write_audit_log,
)
from app.services.retention_service import get_documented_retention_schedule
from app.services.threat_graph_service import invalidate_institution_threat_graph_cache
from app.services.analytics_service import invalidate_institution_analytics_cache

LEGAL_COMPLIANCE_NOTICE = (
    "CampusGuard implements technical privacy and DPDP-readiness safeguards in a prototype "
    "educational cybersecurity environment. It has not undergone formal statutory "
    "certification or independent legal audit and does not claim certified legal compliance."
)

_PURPOSES: list[ProcessingPurposeItem] = [
    ProcessingPurposeItem(
        key="account_identity",
        title="Institutional account verification & access control",
        description=(
            "Name, campus email, role, department, and enrollment/employee reference are "
            "processed to verify campus affiliation, isolate institutions, and protect role access."
        ),
        legal_basis="Necessary for requested account access and multi-tenant isolation",
        optional=False,
    ),
    ProcessingPurposeItem(
        key="incident_reporting",
        title="Incident reporting, investigation briefs & human approval",
        description=(
            "Submitted incident descriptions, optional URLs, and evidence screenshots are processed "
            "solely within your institution to investigate reported threats, synthesize anonymized "
            "investigation briefs, and record human administrator review decisions."
        ),
        legal_basis="Requested security reporting & institutional safety",
        optional=False,
    ),
    ProcessingPurposeItem(
        key="threat_scanning",
        title="Link/message threat scan & privacy-preserving history",
        description=(
            "URL and message scans run local ML and pattern checks; personal identifiers are redacted "
            "before storing a 200-character preview alongside a SHA-256 hash so full text is not persisted."
        ),
        legal_basis="Requested threat analysis utility",
        optional=False,
    ),
    ProcessingPurposeItem(
        key="login_security",
        title="Authentication audit & anomaly defense",
        description=(
            "Sign-in timestamps, IP addresses, and user agents detect brute-force attacks and password "
            "spraying while keeping an institutional audit log."
        ),
        legal_basis="Account & platform security safeguard",
        optional=False,
    ),
    ProcessingPurposeItem(
        key="external_ai_redacted",
        title="Optional PII-redacted external AI explanations",
        description=(
            "When you explicitly opt in (and are 18+), personal identifiers (emails, phones, IDs, "
            "payment handles, secrets, and IPs) are automatically redacted before generating plain-language "
            "explanations via Gemini. When unchecked, local deterministic templates run cleanly offline."
        ),
        legal_basis="Explicit opt-in consent (withdrawable anytime)",
        optional=True,
    ),
    ProcessingPurposeItem(
        key="optional_analytics",
        title="Optional aggregated usability analytics",
        description=(
            "Optional non-advertising usability preferences remain disabled unless you explicitly "
            "consent. Third-party ad trackers are never loaded."
        ),
        legal_basis="Explicit opt-in consent (withdrawable anytime)",
        optional=True,
    ),
]

_MINOR_PROTECTION_SUMMARY = (
    "Accounts declared as under 18 require an affirmative parent or legal guardian "
    "consent declaration checkbox during signup (recorded strictly as a self-attested "
    "declaration in this prototype, not independent identity verification), permanently "
    "disable optional external AI sharing and optional usability analytics/tracking, and "
    "always run local deterministic threat explanations on CampusGuard infrastructure."
)

_AI_REDACTION_SUMMARY = (
    "External AI explanations are disabled unless the user is 18+, explicitly consents, and server "
    "configuration permits external AI. Before any external transmission, CampusGuard automatically "
    "redacts emails, phone numbers, national/campus IDs, cards/UPIs, embedded URL credentials, "
    "sensitive query tokens, API secrets, and IP addresses."
)


def _grievance_officer_info() -> GrievanceOfficerInfo:
    officer_email = (
        settings.GRIEVANCE_OFFICER_EMAIL.strip()
        if is_configured_contact_email(settings.GRIEVANCE_OFFICER_EMAIL)
        else None
    )
    privacy_email = (
        settings.PRIVACY_CONTACT_EMAIL.strip()
        if is_configured_contact_email(settings.PRIVACY_CONTACT_EMAIL)
        else None
    )
    configured = bool(officer_email or privacy_email)
    contact_note = (
        "Contact the configured privacy mailbox or submit directly via the tracked Grievance Desk (/grievance)."
        if configured
        else (
            "Direct external mailbox not yet set for this environment; submit grievances directly via the "
            "tracked CampusGuard Grievance Desk (/grievance) for institution or platform review."
        )
    )
    return GrievanceOfficerInfo(
        name=settings.GRIEVANCE_OFFICER_NAME,
        email=officer_email,
        privacy_contact_email=privacy_email,
        grievance_portal_path="/grievance",
        email_contact_configured=configured,
        contact_note=contact_note,
        response_sla_hours=settings.GRIEVANCE_RESPONSE_SLA_HOURS,
    )


def _retention_schedule_models() -> list[RetentionScheduleItem]:
    return [RetentionScheduleItem.model_validate(item) for item in get_documented_retention_schedule()]


def _to_consent_state(user: User) -> UserConsentState:
    return UserConsentState(
        core_processing_consented=(
            user.consented_at is not None and user.consent_withdrawn_at is None
        ),
        consented_at=user.consented_at,
        ai_redacted_llm_consent=(False if user.is_minor else bool(user.ai_redacted_llm_consent)),
        ai_redacted_llm_consented_at=user.ai_redacted_llm_consented_at,
        optional_analytics_consent=(
            False if user.is_minor else bool(user.optional_analytics_consent)
        ),
        optional_analytics_consented_at=user.optional_analytics_consented_at,
        consent_withdrawn_at=user.consent_withdrawn_at,
        is_minor=bool(user.is_minor),
        guardian_consent_confirmed=bool(user.guardian_consent_confirmed),
        guardian_verification_status=(
            "self_attested_unverified"
            if (user.is_minor and user.guardian_consent_confirmed)
            else "not_applicable"
        ),
    )


def get_privacy_policy_info() -> PrivacyPolicyResponse:
    """Return public DPDP privacy notice metadata without sensitive credentials."""
    return PrivacyPolicyResponse(
        policy_version=settings.PRIVACY_POLICY_VERSION,
        legal_compliance_notice=LEGAL_COMPLIANCE_NOTICE,
        purposes=_PURPOSES,
        retention_schedule=_retention_schedule_models(),
        minor_protections=_MINOR_PROTECTION_SUMMARY,
        ai_redaction_summary=_AI_REDACTION_SUMMARY,
        grievance_officer=_grievance_officer_info(),
    )


def get_user_privacy_overview(db: Session, *, user: User) -> PrivacyOverviewResponse:
    """Return caller's consent statuses, recent consent ledger, retention rules, and grievance info."""
    records = list(
        db.scalars(
            select(ConsentRecord)
            .where(ConsentRecord.user_id == user.id)
            .order_by(ConsentRecord.created_at.desc())
            .limit(25)
        ).all()
    )
    return PrivacyOverviewResponse(
        policy_version=settings.PRIVACY_POLICY_VERSION,
        legal_compliance_notice=LEGAL_COMPLIANCE_NOTICE,
        consents=_to_consent_state(user),
        recent_records=[ConsentLedgerItem.model_validate(item) for item in records],
        retention_schedule=_retention_schedule_models(),
        grievance_officer=_grievance_officer_info(),
    )


def update_user_consents(
    db: Session,
    *,
    user: User,
    payload: ConsentUpdateRequest,
    ip_address: str | None,
) -> ConsentActionResponse:
    """Update optional consents while strictly enforcing under-18 child protections."""
    if user.erased_at is not None or user.consent_withdrawn_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Consent cannot be modified after account withdrawal or erasure.",
        )

    requested_ai = payload.ai_redacted_llm_consent
    requested_analytics = payload.optional_analytics_consent

    if user.is_minor and (requested_ai is True or requested_analytics is True):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Under-18 protection active: optional external AI sharing and optional "
                "tracking cannot be enabled on minor accounts."
            ),
        )

    now = utc_now()
    changed_fields: dict[str, bool] = {}

    if requested_ai is not None:
        next_ai = False if user.is_minor else bool(requested_ai)
        user.ai_redacted_llm_consent = next_ai
        user.ai_redacted_llm_consented_at = now if next_ai else None
        changed_fields["external_ai_redacted"] = next_ai
        db.add(
            ConsentRecord(
                user_id=user.id,
                institution_id=user.institution_id,
                purpose="external_ai_redacted",
                granted=next_ai,
                policy_version=settings.PRIVACY_POLICY_VERSION,
                source=payload.source,
            )
        )

    if requested_analytics is not None:
        next_analytics = False if user.is_minor else bool(requested_analytics)
        user.optional_analytics_consent = next_analytics
        user.optional_analytics_consented_at = now if next_analytics else None
        changed_fields["optional_analytics"] = next_analytics
        db.add(
            ConsentRecord(
                user_id=user.id,
                institution_id=user.institution_id,
                purpose="optional_analytics",
                granted=next_analytics,
                policy_version=settings.PRIVACY_POLICY_VERSION,
                source=payload.source,
            )
        )

    if changed_fields:
        write_audit_log(
            db,
            institution_id=user.institution_id,
            actor_user_id=user.id,
            action="privacy.consent_updated",
            entity_type="user",
            entity_id=user.id,
            metadata={"updated_purposes": changed_fields},
            ip_address=ip_address,
        )
        db.commit()
        db.refresh(user)

    return ConsentActionResponse(
        message="Privacy preferences updated.",
        consents=_to_consent_state(user),
        revoked_session=False,
    )


def withdraw_user_consent(
    db: Session,
    *,
    user: User,
    payload: WithdrawConsentRequest,
    ip_address: str | None,
) -> ConsentActionResponse:
    """Withdraw optional consents immediately, or withdraw all platform processing consent."""
    now = utc_now()
    user.ai_redacted_llm_consent = False
    user.ai_redacted_llm_consented_at = None
    user.optional_analytics_consent = False
    user.optional_analytics_consented_at = None

    db.add_all(
        [
            ConsentRecord(
                user_id=user.id,
                institution_id=user.institution_id,
                purpose="external_ai_redacted",
                granted=False,
                policy_version=settings.PRIVACY_POLICY_VERSION,
                source="consent_withdrawal",
            ),
            ConsentRecord(
                user_id=user.id,
                institution_id=user.institution_id,
                purpose="optional_analytics",
                granted=False,
                policy_version=settings.PRIVACY_POLICY_VERSION,
                source="consent_withdrawal",
            ),
        ]
    )

    if payload.scope == "optional":
        db.execute(
            delete(AwarenessPreference).where(AwarenessPreference.user_id == user.id)
        )
        write_audit_log(
            db,
            institution_id=user.institution_id,
            actor_user_id=user.id,
            action="privacy.optional_consent_withdrawn",
            entity_type="user",
            entity_id=user.id,
            metadata={"scope": "optional"},
            ip_address=ip_address,
        )
        db.commit()
        db.refresh(user)
        return ConsentActionResponse(
            message="Optional external AI and optional analytics consents withdrawn.",
            consents=_to_consent_state(user),
            revoked_session=False,
        )

    if user.is_demo:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Demo workspaces hold synthetic data only. Click Exit Demo in the "
                "toolbar to remove the temporary demo workspace immediately."
            ),
        )

    if not payload.current_password or not verify_password(
        payload.current_password, user.password_hash
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Enter your current password to withdraw core processing consent.",
        )

    user.consent_withdrawn_at = now
    user.status = AccountStatus.SUSPENDED
    revoke_all_user_refresh_tokens(db, user.id, now)
    db.execute(
        update(EmailVerificationToken)
        .where(
            EmailVerificationToken.user_id == user.id,
            EmailVerificationToken.used_at.is_(None),
        )
        .values(used_at=now)
    )
    db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
        )
        .values(used_at=now)
    )
    db.add(
        ConsentRecord(
            user_id=user.id,
            institution_id=user.institution_id,
            purpose="core_security_processing",
            granted=False,
            policy_version=settings.PRIVACY_POLICY_VERSION,
            source="consent_withdrawal",
        )
    )
    write_audit_log(
        db,
        institution_id=user.institution_id,
        actor_user_id=user.id,
        action="privacy.consent_withdrawn",
        entity_type="user",
        entity_id=user.id,
        metadata={"scope": "all"},
        ip_address=ip_address,
    )
    db.commit()
    invalidate_institution_analytics_cache(user.institution_id)
    db.refresh(user)
    return ConsentActionResponse(
        message=(
            "Processing consent withdrawn. Active sessions were revoked and your "
            "account has been suspended from further processing."
        ),
        consents=_to_consent_state(user),
        revoked_session=True,
    )


def export_user_personal_data(
    db: Session,
    *,
    user: User,
    ip_address: str | None,
) -> PersonalDataExportPayload:
    """Assemble a user's personal data export strictly scoped to caller identity."""
    now = utc_now()
    student_prof = db.get(StudentProfile, user.id)
    staff_prof = db.get(StaffProfile, user.id)
    role_profile: dict[str, object] | None = None
    if student_prof is not None:
        role_profile = {
            "kind": "student",
            "enrollment_number": student_prof.enrollment_number,
            "course": student_prof.course,
            "current_year": student_prof.current_year,
            "semester": student_prof.semester,
        }
    elif staff_prof is not None:
        role_profile = {
            "kind": "staff",
            "employee_id": staff_prof.employee_id,
            "designation": staff_prof.designation,
        }

    consent_filters = [ConsentRecord.user_id == user.id]
    if user.institution_id is not None:
        consent_filters.append(ConsentRecord.institution_id == user.institution_id)
    consent_rows = list(
        db.scalars(
            select(ConsentRecord)
            .where(*consent_filters)
            .order_by(ConsentRecord.created_at.desc())
        ).all()
    )
    login_rows = list(
        db.scalars(
            select(LoginHistory)
            .where(LoginHistory.user_id == user.id)
            .order_by(LoginHistory.created_at.desc())
            .limit(100)
        ).all()
    )
    scan_filters = [ScanResult.user_id == user.id]
    if user.institution_id is not None:
        scan_filters.append(ScanResult.institution_id == user.institution_id)
    scan_rows = list(
        db.scalars(
            select(ScanResult)
            .where(*scan_filters)
            .order_by(ScanResult.created_at.desc())
            .limit(200)
        ).all()
    )
    incident_filters = [Incident.reporter_id == user.id]
    if user.institution_id is not None:
        incident_filters.append(Incident.institution_id == user.institution_id)
    incident_rows = list(
        db.scalars(
            select(Incident)
            .where(*incident_filters)
            .order_by(Incident.created_at.desc())
            .limit(200)
        ).all()
    )
    notif_filters = [Notification.user_id == user.id]
    if user.institution_id is not None:
        notif_filters.append(Notification.institution_id == user.institution_id)
    notif_rows = list(
        db.scalars(
            select(Notification)
            .where(*notif_filters)
            .order_by(Notification.created_at.desc())
            .limit(200)
        ).all()
    )
    grievance_filters = [PrivacyGrievance.user_id == user.id]
    if user.institution_id is not None:
        grievance_filters.append(PrivacyGrievance.institution_id == user.institution_id)
    grievance_rows = list(
        db.scalars(
            select(PrivacyGrievance)
            .where(*grievance_filters)
            .order_by(PrivacyGrievance.created_at.desc())
        ).all()
    )
    awareness_prog_rows = list(
        db.scalars(
            select(AwarenessModuleProgress)
            .where(AwarenessModuleProgress.user_id == user.id)
            .order_by(AwarenessModuleProgress.updated_at.desc())
        ).all()
    )
    awareness_attempt_rows = list(
        db.scalars(
            select(AwarenessQuizAttempt)
            .where(AwarenessQuizAttempt.user_id == user.id)
            .order_by(AwarenessQuizAttempt.submitted_at.desc())
            .limit(200)
        ).all()
    )

    write_audit_log(
        db,
        institution_id=user.institution_id,
        actor_user_id=user.id,
        action="privacy.data_exported",
        entity_type="user",
        entity_id=user.id,
        metadata={
            "login_count": len(login_rows),
            "scan_count": len(scan_rows),
            "incident_count": len(incident_rows),
        },
        ip_address=ip_address,
    )
    db.commit()

    return PersonalDataExportPayload(
        exported_at=now,
        policy_version=settings.PRIVACY_POLICY_VERSION,
        legal_compliance_notice=LEGAL_COMPLIANCE_NOTICE,
        account={
            "id": user.id,
            "institution_id": user.institution_id,
            "department_id": user.department_id,
            "role": user.role.value,
            "status": user.status.value,
            "full_name": user.full_name,
            "email": user.email,
            "email_verified": user.email_verified,
            "is_demo": user.is_demo,
            "is_evaluation": user.is_evaluation,
            "created_at": user.created_at.isoformat(),
            "last_login_at": user.last_login_at.isoformat() if user.last_login_at else None,
        },
        role_profile=role_profile,
        consents=_to_consent_state(user),
        consent_history=[ConsentLedgerItem.model_validate(item) for item in consent_rows],
        login_history=[
            {
                "id": row.id,
                "success": row.success,
                "ip_address": row.ip_address,
                "user_agent": row.user_agent,
                "created_at": row.created_at.isoformat(),
            }
            for row in login_rows
        ],
        scan_history=[
            {
                "id": row.id,
                "input_type": row.input_type.value,
                "input_preview": row.input_preview,
                "input_sha256": row.input_sha256,
                "category": row.category,
                "classification": row.classification,
                "risk_score": row.risk_score,
                "created_at": row.created_at.isoformat(),
            }
            for row in scan_rows
        ],
        # Expose strictly reporter-safe incident fields (never internal notes or AI internals).
        reported_incidents=[
            {
                "id": inc.id,
                "reference": inc.reference,
                "type": inc.type.value,
                "description": inc.description,
                "suspicious_url": inc.suspicious_url,
                "severity": inc.severity.value,
                "status": inc.status.value,
                "created_at": inc.created_at.isoformat(),
            }
            for inc in incident_rows
        ],
        notifications=[
            {
                "id": n.id,
                "type": n.type.value,
                "title": n.title,
                "body": n.body,
                "read_at": n.read_at.isoformat() if n.read_at else None,
                "created_at": n.created_at.isoformat(),
            }
            for n in notif_rows
        ],
        grievances=[
            {
                "reference": g.reference,
                "category": g.category.value,
                "status": g.status.value,
                "details": g.details,
                "created_at": g.created_at.isoformat(),
            }
            for g in grievance_rows
        ],
        awareness_progress=[
            {
                "module_slug": ap.module_slug,
                "lesson_completed": ap.lesson_completed,
                "best_score": ap.best_score,
                "latest_score": ap.latest_score,
                "total_questions": ap.total_questions,
                "attempt_count": ap.attempt_count,
                "passed": ap.passed,
            }
            for ap in awareness_prog_rows
        ],
        awareness_quiz_attempts=[
            {
                "id": att.id,
                "module_slug": att.module_slug,
                "score": att.score,
                "total_questions": att.total_questions,
                "score_pct": att.score_pct,
                "passed": att.passed,
                "submitted_at": att.submitted_at.isoformat(),
            }
            for att in awareness_attempt_rows
        ],
    )


def _scrub_erased_text(
    text: str | None,
    personal_tokens: list[str],
    *,
    run_pii_redact: bool = True,
) -> str | None:
    if text is None or not text:
        return text
    cleaned = text
    for token in sorted(personal_tokens, key=len, reverse=True):
        if len(token) < 3:
            continue
        cleaned = re.sub(re.escape(token), "[USER_REDACTED]", cleaned, flags=re.IGNORECASE)
    if run_pii_redact:
        cleaned = redact_pii(cleaned).redacted_text
    return cleaned


def erase_user_account_and_data(
    db: Session,
    *,
    user: User,
    payload: ErasureRequest,
    ip_address: str | None,
) -> ErasureResponse:
    """Erase personal data for the caller (hard delete when free of incident RESTRICT FKs, else tombstone)."""
    if user.is_demo:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Demo accounts contain no real personal data and are destroyed "
                "automatically when you exit the demo workspace."
            ),
        )

    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )

    now = utc_now()
    user_id = user.id
    inst_id = user.institution_id
    short_tag = user_id.replace("-", "")[:12]
    erased_email = f"erased-{short_tag}@erased.invalid"

    # Capture caller's own identifiers before deleting profiles/overwriting user columns.
    student_prof = db.get(StudentProfile, user_id)
    staff_prof = db.get(StaffProfile, user_id)
    raw_tokens: list[str] = [
        val.strip()
        for val in (
            user.full_name if user.full_name != "Erased User" else None,
            user.email if not user.email.endswith("@erased.invalid") else None,
            user.phone,
            user.guardian_email,
            student_prof.enrollment_number if student_prof else None,
            staff_prof.employee_id if staff_prof else None,
        )
        if val and val.strip()
    ]
    personal_tokens = list(dict.fromkeys(raw_tokens))

    # Purge direct user-owned PII records in safe child order.
    purged: dict[str, int] = {
        "student_profiles": int(
            db.execute(delete(StudentProfile).where(StudentProfile.user_id == user_id)).rowcount
            or 0
        ),
        "staff_profiles": int(
            db.execute(delete(StaffProfile).where(StaffProfile.user_id == user_id)).rowcount
            or 0
        ),
        "refresh_tokens": int(
            db.execute(delete(RefreshToken).where(RefreshToken.user_id == user_id)).rowcount
            or 0
        ),
        "verification_tokens": int(
            db.execute(
                delete(EmailVerificationToken).where(EmailVerificationToken.user_id == user_id)
            ).rowcount
            or 0
        ),
        "password_reset_tokens": int(
            db.execute(
                delete(PasswordResetToken).where(PasswordResetToken.user_id == user_id)
            ).rowcount
            or 0
        ),
        "notifications": int(
            db.execute(delete(Notification).where(Notification.user_id == user_id)).rowcount
            or 0
        ),
        "login_history": int(
            db.execute(delete(LoginHistory).where(LoginHistory.user_id == user_id)).rowcount
            or 0
        ),
        "scan_results": int(
            db.execute(delete(ScanResult).where(ScanResult.user_id == user_id)).rowcount or 0
        ),
        "consent_records": int(
            db.execute(delete(ConsentRecord).where(ConsentRecord.user_id == user_id)).rowcount
            or 0
        ),
        "awareness_quiz_attempts": int(
            db.execute(
                delete(AwarenessQuizAttempt).where(AwarenessQuizAttempt.user_id == user_id)
            ).rowcount
            or 0
        ),
        "awareness_progress": int(
            db.execute(
                delete(AwarenessModuleProgress).where(AwarenessModuleProgress.user_id == user_id)
            ).rowcount
            or 0
        ),
        "awareness_preferences": int(
            db.execute(
                delete(AwarenessPreference).where(AwarenessPreference.user_id == user_id)
            ).rowcount
            or 0
        ),
    }

    db.execute(
        update(LoginAnomaly)
        .where(LoginAnomaly.user_id == user_id)
        .values(user_id=None, email_attempted=erased_email)
    )
    user_grievances = list(
        db.scalars(select(PrivacyGrievance).where(PrivacyGrievance.user_id == user_id)).all()
    )
    for grv in user_grievances:
        grv.user_id = None
        grv.contact_name = "Erased User"
        grv.contact_email = erased_email
        grv.details = _scrub_erased_text(grv.details, personal_tokens) or "Erased"
        if grv.resolution_note:
            grv.resolution_note = _scrub_erased_text(grv.resolution_note, personal_tokens)

    # Scrub IP addresses on prior audit records tied to the user while preserving audit integrity.
    db.execute(
        update(AuditLog)
        .where(or_(AuditLog.actor_user_id == user_id, AuditLog.entity_id == user_id))
        .values(ip_address=None)
    )
    db.execute(
        update(MonitoringWorkspace)
        .where(MonitoringWorkspace.updated_by == user_id)
        .values(updated_by=None)
    )
    db.execute(
        update(MonitoringExposure)
        .where(MonitoringExposure.reviewed_by == user_id)
        .values(reviewed_by=None)
    )
    db.execute(
        update(MonitoringEvent)
        .where(MonitoringEvent.reviewed_by == user_id)
        .values(reviewed_by=None)
    )

    # Scrub identifying PII from retained incidents/notes authored by or reported by the erased user.
    reported_incidents = list(
        db.scalars(select(Incident).where(Incident.reporter_id == user_id)).all()
    )
    scrubbed_incidents = 0
    for inc in reported_incidents:
        new_desc = _scrub_erased_text(inc.description, personal_tokens, run_pii_redact=True) or "[USER_REDACTED]"
        new_url = (
            _scrub_erased_text(inc.suspicious_url, personal_tokens, run_pii_redact=True)
            if inc.suspicious_url
            else None
        )
        new_summary = (
            _scrub_erased_text(inc.ai_summary, personal_tokens, run_pii_redact=True)
            if inc.ai_summary
            else None
        )
        new_res = (
            _scrub_erased_text(inc.resolution_summary, personal_tokens, run_pii_redact=True)
            if inc.resolution_summary
            else None
        )
        if (
            new_desc != inc.description
            or new_url != inc.suspicious_url
            or new_summary != inc.ai_summary
            or new_res != inc.resolution_summary
        ):
            inc.description = new_desc
            inc.suspicious_url = new_url
            inc.ai_summary = new_summary
            inc.resolution_summary = new_res
            scrubbed_incidents += 1

    reported_inc_ids = [inc.id for inc in reported_incidents]
    note_filter = (
        or_(IncidentNote.author_id == user_id, IncidentNote.incident_id.in_(reported_inc_ids))
        if reported_inc_ids
        else (IncidentNote.author_id == user_id)
    )
    retained_notes = list(db.scalars(select(IncidentNote).where(note_filter)).all())
    scrubbed_notes = 0
    for note in retained_notes:
        new_body = _scrub_erased_text(note.body, personal_tokens, run_pii_redact=True) or "[USER_REDACTED]"
        if new_body != note.body:
            note.body = new_body
            scrubbed_notes += 1

    purged["scrubbed_incidents"] = scrubbed_incidents
    purged["scrubbed_notes"] = scrubbed_notes

    # Anonymize user identity links inside retained M5 investigation & approval audit records.
    db.execute(
        update(Investigation)
        .where(Investigation.created_by == user_id)
        .values(created_by=None)
    )
    db.execute(
        update(ResponseRecommendation)
        .where(ResponseRecommendation.submitted_by == user_id)
        .values(submitted_by=None)
    )
    db.execute(
        update(ResponseRecommendation)
        .where(ResponseRecommendation.decided_by == user_id)
        .values(decided_by=None)
    )
    db.execute(
        update(ApprovalDecision)
        .where(ApprovalDecision.reviewer_id == user_id)
        .values(reviewer_id=None, reviewer_name="Erased User")
    )
    scrubbed_inv_evidence = 0
    if reported_inc_ids:
        ev_rows = list(
            db.scalars(
                select(InvestigationEvidence).where(
                    InvestigationEvidence.incident_id.in_(reported_inc_ids)
                )
            ).all()
        )
        for ev_row in ev_rows:
            clean_ev = _scrub_erased_text(
                ev_row.summary,
                personal_tokens,
                run_pii_redact=True,
            )
            if clean_ev and clean_ev != ev_row.summary:
                ev_row.summary = clean_ev
                scrubbed_inv_evidence += 1
    purged["scrubbed_investigation_evidence"] = scrubbed_inv_evidence

    # Check institutional incident / invitation RESTRICT foreign keys.
    has_retained_refs = any(
        [
            bool(reported_incidents),
            db.scalar(select(IncidentNote.id).where(IncidentNote.author_id == user_id)) is not None,
            db.scalar(select(IncidentEvent.id).where(IncidentEvent.actor_id == user_id)) is not None,
            db.scalar(
                select(AdminInvitation.id).where(AdminInvitation.created_by == user_id)
            )
            is not None,
        ]
    )

    if not has_retained_refs:
        db.delete(user)
        erasure_mode = "hard_deleted"
        audit_actor_id: str | None = None
    else:
        user.full_name = "Erased User"
        user.email = erased_email
        user.phone = None
        user.guardian_email = None
        user.guardian_consent_confirmed = False
        user.profile_picture_path = None
        user.password_hash = "ERASED_ACCOUNT"
        user.email_verified = False
        user.status = AccountStatus.SUSPENDED
        user.ai_redacted_llm_consent = False
        user.ai_redacted_llm_consented_at = None
        user.optional_analytics_consent = False
        user.optional_analytics_consented_at = None
        user.consent_withdrawn_at = user.consent_withdrawn_at or now
        user.erased_at = now
        erasure_mode = "tombstone_anonymized"
        audit_actor_id = user_id

    write_audit_log(
        db,
        institution_id=inst_id,
        actor_user_id=audit_actor_id,
        action="privacy.erasure_completed",
        entity_type="user",
        entity_id=user_id,
        metadata={"erasure_mode": erasure_mode, "purged_records": purged},
        ip_address=None,
    )
    db.commit()
    invalidate_institution_threat_graph_cache(inst_id)
    invalidate_institution_analytics_cache(inst_id)

    message = (
        "Your personal account and associated data have been permanently erased."
        if erasure_mode == "hard_deleted"
        else (
            "Your personal profile, credentials, scan history, login history, and "
            "notifications have been erased, and retained institutional security references "
            "have been anonymized."
        )
    )
    return ErasureResponse(
        message=message,
        erasure_mode=erasure_mode,
        purged_records=purged,
    )


def _generate_grievance_reference(db: Session, year: int) -> str:
    for _ in range(8):
        candidate = f"GRV-{year:04d}-{secrets.token_hex(3).upper()}"
        exists = db.scalar(
            select(PrivacyGrievance.id).where(PrivacyGrievance.reference == candidate)
        )
        if exists is None:
            return candidate
    return f"GRV-{year:04d}-{secrets.token_hex(5).upper()}"


def submit_privacy_grievance(
    db: Session,
    *,
    payload: PrivacyGrievanceCreateRequest,
    caller: User | None,
    ip_address: str | None,
) -> GrievanceSubmitResponse:
    """Create a Data Principal grievance or rights ticket without logging PII."""
    now = utc_now()
    target_institution_id: str | None = None
    caller_user_id: str | None = None

    if caller is not None and not caller.is_demo:
        caller_user_id = caller.id
        target_institution_id = caller.institution_id
    elif payload.institution_id:
        inst = db.scalar(
            select(Institution).where(
                Institution.id == payload.institution_id,
                Institution.is_active.is_(True),
                Institution.is_demo.is_(False),
            )
        )
        if inst is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Selected institution was not found.",
            )
        target_institution_id = inst.id

    reference = _generate_grievance_reference(db, now.year)
    grievance = PrivacyGrievance(
        reference=reference,
        institution_id=target_institution_id,
        user_id=caller_user_id,
        contact_name=payload.contact_name,
        contact_email=payload.contact_email,
        category=payload.category,
        details=payload.details,
        status=GrievanceStatus.OPEN,
    )
    db.add(grievance)
    db.flush()

    write_audit_log(
        db,
        institution_id=target_institution_id,
        actor_user_id=caller_user_id,
        action="privacy.grievance_submitted",
        entity_type="privacy_grievance",
        entity_id=grievance.id,
        metadata={
            "reference": reference,
            "category": payload.category.value,
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(grievance)

    return GrievanceSubmitResponse(
        id=grievance.id,
        reference=grievance.reference,
        status=grievance.status,
        response_sla_hours=settings.GRIEVANCE_RESPONSE_SLA_HOURS,
        message=(
            f"Privacy request {grievance.reference} recorded. Keep this reference "
            "number for follow-up with the Grievance Officer."
        ),
    )


def list_my_grievances(db: Session, *, user: User) -> list[PrivacyGrievanceItem]:
    """List privacy grievances filed by the authenticated user."""
    rows = list(
        db.scalars(
            select(PrivacyGrievance)
            .where(PrivacyGrievance.user_id == user.id)
            .order_by(PrivacyGrievance.created_at.desc())
        ).all()
    )
    return [PrivacyGrievanceItem.model_validate(row) for row in rows]


def list_admin_grievances(
    db: Session,
    *,
    institution_scope: str | None,
    status_filter: GrievanceStatus | None,
    limit: int,
    offset: int,
) -> PaginatedAdminGrievancesResponse:
    """List privacy grievances strictly scoped to the admin's institution (all for super_admin)."""
    filters = []
    if institution_scope is not None:
        filters.append(PrivacyGrievance.institution_id == institution_scope)
    if status_filter is not None:
        filters.append(PrivacyGrievance.status == status_filter)

    total = int(db.scalar(select(func.count(PrivacyGrievance.id)).where(*filters)) or 0)
    rows = list(
        db.scalars(
            select(PrivacyGrievance)
            .where(*filters)
            .order_by(PrivacyGrievance.created_at.desc())
            .limit(limit)
            .offset(offset)
        ).all()
    )
    return PaginatedAdminGrievancesResponse(
        items=[AdminPrivacyGrievanceItem.model_validate(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


def review_admin_grievance(
    db: Session,
    *,
    grievance_id: str,
    actor: User,
    institution_scope: str | None,
    payload: GrievanceReviewRequest,
    ip_address: str | None,
) -> AdminPrivacyGrievanceItem:
    """Update status/resolution note for a scoped privacy grievance (cross-tenant 404)."""
    row = db.get(PrivacyGrievance, grievance_id)
    grievance = require_institution_record(
        row,
        institution_scope,
        detail="Privacy grievance not found.",
    )
    # Institution admins cannot modify platform-global (institution_id is None) grievances;
    # require_institution_record handles that since institution_scope != None.
    grievance.status = payload.status
    grievance.resolution_note = payload.resolution_note
    grievance.reviewed_by = actor.id
    grievance.reviewed_at = utc_now()

    write_audit_log(
        db,
        institution_id=grievance.institution_id,
        actor_user_id=actor.id,
        action="privacy.grievance_reviewed",
        entity_type="privacy_grievance",
        entity_id=grievance.id,
        metadata={
            "reference": grievance.reference,
            "status": payload.status.value,
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(grievance)
    return AdminPrivacyGrievanceItem.model_validate(grievance)
