"""Automated data retention enforcement service matching documented retention windows."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import (
    AwarenessQuizAttempt,
    DemoWorkspace,
    EmailVerificationToken,
    Institution,
    LoginHistory,
    Notification,
    PasswordResetToken,
    RefreshToken,
    ScanResult,
)
from app.services.common import utc_now, write_audit_log
from app.services.demo_service import cleanup_expired_demo_workspaces


@dataclass(frozen=True)
class RetentionSummary:
    """Counts of expired or retained records eligible for/deleted by retention runs."""

    dry_run: bool
    applied_at: datetime
    expired_verification_tokens: int
    expired_password_reset_tokens: int
    expired_refresh_tokens: int
    aged_login_history: int
    aged_scan_results: int
    aged_read_notifications: int
    expired_demo_workspaces: int
    aged_awareness_attempts: int = 0


def get_documented_retention_schedule() -> list[dict[str, object]]:
    """Return the documented retention schedule disclosed in notices and policy pages."""
    return [
        {
            "record_type": "Verification & password reset tokens",
            "retention_days": settings.RETENTION_REVOKED_TOKENS_DAYS,
            "purpose": "Single-use account verification and password reset integrity.",
        },
        {
            "record_type": "Revoked or expired refresh tokens",
            "retention_days": settings.RETENTION_REVOKED_TOKENS_DAYS,
            "purpose": "Session rotation and replay detection security.",
        },
        {
            "record_type": "Login attempt history",
            "retention_days": settings.RETENTION_LOGIN_HISTORY_DAYS,
            "purpose": "Brute-force protection, account sign-in history, and anomaly detection.",
        },
        {
            "record_type": "Scan previews & SHA-256 digests",
            "retention_days": settings.RETENTION_SCAN_RESULTS_DAYS,
            "purpose": "User scan history (PII-redacted 200-character preview and hash only).",
        },
        {
            "record_type": "Read in-app notifications",
            "retention_days": settings.RETENTION_NOTIFICATIONS_DAYS,
            "purpose": "Security status updates and institutional announcements.",
        },
        {
            "record_type": "Awareness detailed quiz attempt logs",
            "retention_days": settings.RETENTION_SCAN_RESULTS_DAYS,
            "purpose": "Personal mistake review; module completion summaries persist while active.",
        },
        {
            "record_type": "Closed security incident records",
            "retention_days": settings.RETENTION_CLOSED_INCIDENTS_DAYS,
            "purpose": (
                "Institutional security investigation & audit retention guideline "
                "(reviewed manually rather than auto-deleted blindly)."
            ),
        },
        {
            "record_type": "Investigation briefs & human approval decisions",
            "retention_days": settings.RETENTION_INVESTIGATIONS_DAYS,
            "purpose": (
                "Institutional security investigation traceability and advisory approval audit "
                "records (reviewed administratively before archival; demo workspaces purge on exit/expiry)."
            ),
        },
        {
            "record_type": "Interactive judge demo workspaces",
            "retention_days": 1,
            "purpose": (
                f"Isolated synthetic demo sessions auto-expire after "
                f"{settings.DEMO_SESSION_TTL_MINUTES} minutes or immediately on exit."
            ),
        },
    ]


def apply_retention_policies(
    db: Session,
    *,
    dry_run: bool = False,
    actor_user_id: str | None = None,
    ip_address: str | None = None,
    now: datetime | None = None,
) -> RetentionSummary:
    """Enforce configured retention cutoffs across tokens, logs, scans, notifications, and demos."""
    current_now = now or utc_now()
    token_cutoff = current_now - timedelta(days=settings.RETENTION_REVOKED_TOKENS_DAYS)
    login_cutoff = current_now - timedelta(days=settings.RETENTION_LOGIN_HISTORY_DAYS)
    scan_cutoff = current_now - timedelta(days=settings.RETENTION_SCAN_RESULTS_DAYS)
    notif_cutoff = current_now - timedelta(days=settings.RETENTION_NOTIFICATIONS_DAYS)

    verif_filter = or_(
        EmailVerificationToken.expires_at < token_cutoff,
        (
            EmailVerificationToken.used_at.is_not(None)
            & (EmailVerificationToken.used_at < token_cutoff)
        ),
    )
    reset_filter = or_(
        PasswordResetToken.expires_at < token_cutoff,
        (
            PasswordResetToken.used_at.is_not(None)
            & (PasswordResetToken.used_at < token_cutoff)
        ),
    )
    refresh_filter = or_(
        RefreshToken.expires_at < token_cutoff,
        (RefreshToken.revoked_at.is_not(None) & (RefreshToken.revoked_at < token_cutoff)),
    )
    login_filter = LoginHistory.created_at < login_cutoff
    scan_filter = ScanResult.created_at < scan_cutoff
    notif_filter = (Notification.read_at.is_not(None)) & (
        Notification.created_at < notif_cutoff
    )
    awareness_att_filter = AwarenessQuizAttempt.submitted_at < scan_cutoff

    if dry_run:
        verif_cnt = int(
            db.scalar(select(func.count(EmailVerificationToken.id)).where(verif_filter))
            or 0
        )
        reset_cnt = int(
            db.scalar(select(func.count(PasswordResetToken.id)).where(reset_filter)) or 0
        )
        refresh_cnt = int(
            db.scalar(select(func.count(RefreshToken.id)).where(refresh_filter)) or 0
        )
        login_cnt = int(
            db.scalar(select(func.count(LoginHistory.id)).where(login_filter)) or 0
        )
        scan_cnt = int(
            db.scalar(select(func.count(ScanResult.id)).where(scan_filter)) or 0
        )
        notif_cnt = int(
            db.scalar(select(func.count(Notification.id)).where(notif_filter)) or 0
        )
        awareness_att_cnt = int(
            db.scalar(
                select(func.count(AwarenessQuizAttempt.id)).where(awareness_att_filter)
            )
            or 0
        )
        demo_cnt = int(
            db.scalar(
                select(func.count(DemoWorkspace.id))
                .join(Institution, DemoWorkspace.institution_id == Institution.id)
                .where(
                    Institution.is_demo.is_(True),
                    or_(
                        DemoWorkspace.expires_at <= current_now,
                        DemoWorkspace.is_active.is_(False),
                    ),
                )
            )
            or 0
        )
    else:
        verif_cnt = int(
            db.execute(delete(EmailVerificationToken).where(verif_filter)).rowcount or 0
        )
        reset_cnt = int(
            db.execute(delete(PasswordResetToken).where(reset_filter)).rowcount or 0
        )
        refresh_cnt = int(
            db.execute(delete(RefreshToken).where(refresh_filter)).rowcount or 0
        )
        login_cnt = int(
            db.execute(delete(LoginHistory).where(login_filter)).rowcount or 0
        )
        scan_cnt = int(db.execute(delete(ScanResult).where(scan_filter)).rowcount or 0)
        notif_cnt = int(
            db.execute(delete(Notification).where(notif_filter)).rowcount or 0
        )
        awareness_att_cnt = int(
            db.execute(
                delete(AwarenessQuizAttempt).where(awareness_att_filter)
            ).rowcount
            or 0
        )
        demo_cnt = cleanup_expired_demo_workspaces(
            db,
            limit=50,
            now=current_now,
            commit=False,
        )

        write_audit_log(
            db,
            institution_id=None,
            actor_user_id=actor_user_id,
            action="privacy.retention_applied",
            entity_type="retention_policy",
            entity_id="global",
            metadata={
                "expired_verification_tokens": verif_cnt,
                "expired_password_reset_tokens": reset_cnt,
                "expired_refresh_tokens": refresh_cnt,
                "aged_login_history": login_cnt,
                "aged_scan_results": scan_cnt,
                "aged_read_notifications": notif_cnt,
                "aged_awareness_attempts": awareness_att_cnt,
                "expired_demo_workspaces": demo_cnt,
            },
            ip_address=ip_address,
        )
        db.commit()

    return RetentionSummary(
        dry_run=dry_run,
        applied_at=current_now,
        expired_verification_tokens=verif_cnt,
        expired_password_reset_tokens=reset_cnt,
        expired_refresh_tokens=refresh_cnt,
        aged_login_history=login_cnt,
        aged_scan_results=scan_cnt,
        aged_read_notifications=notif_cnt,
        expired_demo_workspaces=demo_cnt,
        aged_awareness_attempts=awareness_att_cnt,
    )
