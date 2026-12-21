"""Comprehensive tests for DPDP privacy controls, PII redaction, consent, erasure, minor safeguards, retention, and log safety."""

from __future__ import annotations

from collections.abc import Generator
from datetime import datetime, timedelta, timezone
import logging

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.ai.explainer import explain
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.logging_filters import SecretAndPIIFilter
from app.core.privacy import redact_pii
from app.core.rate_limit import login_attempt_limiter, rate_limiter
from app.core.security import create_access_token, hash_password, hash_token
from app.main import app
from app.models import (
    AccountStatus,
    AuditLog,
    ConsentRecord,
    Department,
    EmailVerificationToken,
    Incident,
    Institution,
    LoginAnomaly,
    LoginHistory,
    Notification,
    NotificationType,
    PrivacyGrievance,
    RefreshToken,
    ScanInputType,
    ScanResult,
    StaffProfile,
    StudentProfile,
    User,
    UserRole,
)
from app.services.analysis_service import AnalysisResult, AnalysisSignal
from app.services.email_service import get_email_service
from app.services.retention_service import apply_retention_policies

TEST_PASSWORD = "PrivacyPass123"


class _SpyMailer:
    def __init__(self) -> None:
        self.verifications: list[tuple[str, str]] = []

    def send_verification_email(self, recipient_email: str, raw_token: str) -> None:
        self.verifications.append((recipient_email, raw_token))

    def send_password_reset_email(self, recipient_email: str, raw_token: str) -> None:
        return None

    def send_account_status_email(
        self,
        recipient_email: str,
        *,
        full_name: str,
        approved: bool,
        reason: str | None = None,
    ) -> None:
        return None


class _CapturingLLM:
    def __init__(self) -> None:
        self.prompts: list[str] = []

    def generate_json(self, *, system_instruction: str, user_prompt: str, timeout: float) -> str:
        self.prompts.append(user_prompt)
        return '{"explanation": "This message appears suspicious due to urgency patterns. Verify safely through official campus channels."}'


@pytest.fixture()
def privacy_env() -> Generator[
    tuple[TestClient, Session, dict[str, Institution], dict[str, Department], dict[str, User], _SpyMailer],
    None,
    None,
]:
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def _enable_fk(dbapi_conn: object, _record: object) -> None:
        cursor = dbapi_conn.cursor()  # type: ignore[attr-defined]
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    db = TestingSession()

    dit = Institution(
        name="Demo Institute of Technology",
        code="DIT",
        email_domain="demo-it.edu",
        is_active=True,
    )
    su = Institution(
        name="Sample University",
        code="SU",
        email_domain="sample-uni.edu",
        is_active=True,
    )
    db.add_all([dit, su])
    db.flush()

    dept_dit = Department(institution_id=dit.id, name="Computer Science")
    dept_su = Department(institution_id=su.id, name="Information Security")
    db.add_all([dept_dit, dept_su])
    db.flush()

    now = datetime.now(timezone.utc)
    pw_hash = hash_password(TEST_PASSWORD)
    student = User(
        institution_id=dit.id,
        department_id=dept_dit.id,
        role=UserRole.STUDENT,
        status=AccountStatus.ACTIVE,
        full_name="Aarav Privacy",
        email="aarav.privacy@demo-it.edu",
        password_hash=pw_hash,
        email_verified=True,
        consented_at=now,
        ai_redacted_llm_consent=False,
        optional_analytics_consent=False,
    )
    dit_admin = User(
        institution_id=dit.id,
        department_id=dept_dit.id,
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        full_name="DIT Admin",
        email="admin@demo-it.edu",
        password_hash=pw_hash,
        email_verified=True,
        consented_at=now,
    )
    su_admin = User(
        institution_id=su.id,
        department_id=dept_su.id,
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        full_name="SU Admin",
        email="admin@sample-uni.edu",
        password_hash=pw_hash,
        email_verified=True,
        consented_at=now,
    )
    db.add_all([student, dit_admin, su_admin])
    db.flush()

    db.add(
        StudentProfile(
            user_id=student.id,
            enrollment_number="ENR-2026-9901",
            course="B.Tech CSE",
            current_year="2nd Year",
            semester="Semester 4",
        )
    )
    db.add(
        StaffProfile(
            user_id=dit_admin.id,
            employee_id="EMP-9001",
            designation="Security Lead",
        )
    )
    db.commit()

    mailer = _SpyMailer()
    rate_limiter.reset()
    login_attempt_limiter.reset()

    def _override_db() -> Generator[Session, None, None]:
        yield db

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_email_service] = lambda: mailer

    with TestClient(app) as client:
        yield (
            client,
            db,
            {"dit": dit, "su": su},
            {"dit": dept_dit, "su": dept_su},
            {"student": student, "dit_admin": dit_admin, "su_admin": su_admin},
            mailer,
        )

    app.dependency_overrides.clear()
    rate_limiter.reset()
    login_attempt_limiter.reset()
    db.close()
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


def _hdr(user: User) -> dict[str, str]:
    token = create_access_token(
        user_id=user.id,
        role=user.role.value,
        institution_id=user.institution_id,
    )
    return {"Authorization": f"Bearer {token}"}


def test_pii_redaction_strips_sensitive_data_before_external_llm() -> None:
    """Emails, phones, IDs, payment info, URL creds, tokens, and IPs must be masked before Gemini."""
    raw = (
        "Contact student.real@college.edu or +91 98765 43210, Aadhaar 1234 5678 9012, "
        "PAN ABCDE1234F, UPI student@okicici, Enrollment ENR-2026-8842, IP 203.0.113.45, "
        "https://alice:TopSecret@login.example.test/auth?token=abc999&email=alice@example.test"
    )
    redacted = redact_pii(raw)
    assert "student.real@college.edu" not in redacted.redacted_text
    assert "98765" not in redacted.redacted_text
    assert "1234 5678 9012" not in redacted.redacted_text
    assert "ABCDE1234F" not in redacted.redacted_text
    assert "student@okicici" not in redacted.redacted_text
    assert "ENR-2026-8842" not in redacted.redacted_text
    assert "203.0.113.45" not in redacted.redacted_text
    assert "TopSecret" not in redacted.redacted_text
    assert "abc999" not in redacted.redacted_text
    assert "[EMAIL_REDACTED]" in redacted.redacted_text
    assert "[GOV_ID_REDACTED]" in redacted.redacted_text
    assert "[UPI_REDACTED]" in redacted.redacted_text

    # Verify explain() forwards only redacted text + redacted signal evidence to LLM client.
    fake_llm = _CapturingLLM()
    analysis = AnalysisResult(
        target_type="message",
        category="scam_phishing",
        risk_score=78,
        threat_score=0,
        classification="phishing",
        signals=[
            AnalysisSignal(
                code="URL_IP_HOST",
                label="Raw IP host",
                weight=30,
                evidence="Found email alice@demo-it.edu and IP 198.51.100.77",
            )
        ],
        model_version="test-v1",
    )
    explain(analysis, raw, llm_client=fake_llm, api_key="fake-active-key", allow_llm=True)
    assert len(fake_llm.prompts) == 1
    sent_prompt = fake_llm.prompts[0]
    for leaked in (
        "student.real@college.edu",
        "alice@demo-it.edu",
        "98765 43210",
        "1234 5678 9012",
        "ABCDE1234F",
        "student@okicici",
        "TopSecret",
        "abc999",
        "198.51.100.77",
        "203.0.113.45",
    ):
        assert leaked not in sent_prompt


def test_minor_registration_requires_guardian_and_blocks_tracking_and_external_ai(
    privacy_env: tuple,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Under-18 accounts require guardian consent and lock out external LLM & optional tracking."""
    client, db, insts, depts, _users, mailer = privacy_env
    from app.ai import explainer

    class _FailIfCalledLLM:
        def __init__(self, **_kw: object) -> None:
            raise AssertionError("External Gemini client must never run for minor or non-consenting users!")

    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-active-key")
    monkeypatch.setattr(explainer, "GeminiHttpClient", _FailIfCalledLLM)

    base_minor = {
        "full_name": "Junior Student",
        "email": "junior.student@demo-it.edu",
        "password": "MinorPassword1",
        "confirm_password": "MinorPassword1",
        "institution_id": insts["dit"].id,
        "department_id": depts["dit"].id,
        "enrollment_number": "DIT-MIN-01",
        "course": "Pre-University",
        "current_year": "1st Year",
        "semester": "Semester 1",
        "terms_accepted": True,
        "is_minor": True,
    }

    # Missing guardian consent -> 422
    r_no_guardian = client.post(
        "/api/auth/register/student",
        json={**base_minor, "guardian_consent_confirmed": False},
    )
    assert r_no_guardian.status_code == 422

    # Trying to enable optional tracking/AI for minor -> 422
    r_minor_tracking = client.post(
        "/api/auth/register/student",
        json={
            **base_minor,
            "guardian_consent_confirmed": True,
            "optional_analytics_consent": True,
        },
    )
    assert r_minor_tracking.status_code == 422

    # Valid minor registration with guardian confirmation & disabled tracking -> 201
    r_ok = client.post(
        "/api/auth/register/student",
        json={
            **base_minor,
            "guardian_consent_confirmed": True,
            "guardian_email": "parent.guardian@example.test",
        },
    )
    assert r_ok.status_code == 201
    raw_token = mailer.verifications[-1][1]
    assert client.post("/api/auth/verify-email", json={"token": raw_token}).status_code == 200

    minor_user = db.scalar(select(User).where(User.email == "junior.student@demo-it.edu"))
    assert minor_user is not None
    assert minor_user.is_minor is True
    assert minor_user.guardian_consent_confirmed is True
    assert minor_user.ai_redacted_llm_consent is False
    assert minor_user.optional_analytics_consent is False

    minor_hdr = _hdr(minor_user)
    # Updating consents to True on minor account must return 403.
    blocked = client.patch(
        "/api/privacy/consents",
        headers=minor_hdr,
        json={"optional_analytics_consent": True},
    )
    assert blocked.status_code == 403

    # Running scan uses local fallback without ever instantiating GeminiHttpClient.
    scan_resp = client.post(
        "/api/scan",
        headers=minor_hdr,
        json={"content": "Send urgent fee 500 usd now"},
    )
    assert scan_resp.status_code == 200


def test_consent_defaults_withdrawal_and_external_ai_gating(
    privacy_env: tuple,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Optional consents default False (never preselected), gate external AI, and support withdrawal."""
    client, db, _insts, _depts, users, _mailer = privacy_env
    student = users["student"]
    hdr = _hdr(student)

    from app.ai import explainer

    llm_calls = 0

    class _CountingLLM:
        def __init__(self, **_kw: object) -> None:
            pass

        def generate_json(self, *, system_instruction: str, user_prompt: str, timeout: float) -> str:
            nonlocal llm_calls
            llm_calls += 1
            return '{"explanation": "Automated check found scam keywords and recommends verifying via campus IT."}'

    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-active-key")
    monkeypatch.setattr(explainer, "GeminiHttpClient", _CountingLLM)

    # Default state: optional consents False -> Gemini NOT called
    me_priv = client.get("/api/privacy/me", headers=hdr).json()
    assert me_priv["consents"]["ai_redacted_llm_consent"] is False
    assert me_priv["consents"]["optional_analytics_consent"] is False
    assert "not claim certified" in me_priv["legal_compliance_notice"].lower()

    assert (
        client.post(
            "/api/scan",
            headers=hdr,
            json={"content": "Urgent scholarship prize verify password"},
        ).status_code
        == 200
    )
    assert llm_calls == 0

    # User explicitly opts in -> PII-redacted Gemini runs once
    opt_in = client.patch(
        "/api/privacy/consents",
        headers=hdr,
        json={"ai_redacted_llm_consent": True, "optional_analytics_consent": True},
    )
    assert opt_in.status_code == 200
    assert opt_in.json()["consents"]["ai_redacted_llm_consent"] is True
    assert (
        client.post(
            "/api/scan",
            headers=hdr,
            json={"content": "Urgent scholarship prize verify password"},
        ).status_code
        == 200
    )
    assert llm_calls == 1

    # Withdraw optional consents -> immediately disables Gemini calls again
    w_opt = client.post(
        "/api/privacy/withdraw-consent",
        headers=hdr,
        json={"scope": "optional"},
    )
    assert w_opt.status_code == 200
    assert w_opt.json()["consents"]["ai_redacted_llm_consent"] is False
    assert w_opt.json()["consents"]["optional_analytics_consent"] is False

    # Log in via HTTP to receive a real refresh token, then withdraw ALL consent
    login_res = client.post(
        "/api/auth/login",
        json={"email": student.email, "password": TEST_PASSWORD},
    )
    assert login_res.status_code == 200
    access = login_res.json()["access_token"]

    w_all = client.post(
        "/api/privacy/withdraw-consent",
        headers={"Authorization": f"Bearer {access}"},
        json={"scope": "all", "current_password": TEST_PASSWORD},
    )
    assert w_all.status_code == 200
    assert w_all.json()["revoked_session"] is True

    # Refresh and API calls fail immediately after consent withdrawal
    assert client.post("/api/auth/refresh").status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {access}"}).status_code == 401
    assert (
        client.post(
            "/api/auth/login",
            json={"email": student.email, "password": TEST_PASSWORD},
        ).status_code
        == 403
    )
    assert db.scalar(select(func.count(ConsentRecord.id)).where(ConsentRecord.user_id == student.id)) >= 4


def test_data_export_and_user_erasure_flows(privacy_env: tuple) -> None:
    """Data access export returns caller's own scoped data; erasure deletes PII cleanly."""
    client, db, insts, _depts, users, _mailer = privacy_env
    student = users["student"]
    hdr = _hdr(student)

    # Generate scan + notification + login history
    client.post("/api/auth/login", json={"email": student.email, "password": TEST_PASSWORD})
    client.post("/api/scan", headers=hdr, json={"content": "hello world sample text"})
    db.add(
        Notification(
            institution_id=insts["dit"].id,
            user_id=student.id,
            type=NotificationType.ACCOUNT,
            title="Notice",
            body="Welcome",
        )
    )
    db.commit()

    exp = client.get("/api/privacy/export", headers=hdr)
    assert exp.status_code == 200
    assert 'filename="campusguard-my-data.json"' in exp.headers.get("content-disposition", "")
    exported = exp.json()
    assert exported["account"]["email"] == student.email
    assert "password_hash" not in exported["account"]
    assert len(exported["scan_history"]) == 1
    assert exported["role_profile"]["enrollment_number"] == "ENR-2026-9901"

    # Without retained incident RESTRICT FKs -> hard delete removes user row completely
    erase_wrong_pw = client.post(
        "/api/privacy/erasure",
        headers=hdr,
        json={"confirm_phrase": "DELETE MY DATA", "current_password": "WrongPassword99"},
    )
    assert erase_wrong_pw.status_code == 400

    erase_ok = client.post(
        "/api/privacy/erasure",
        headers=hdr,
        json={"confirm_phrase": "DELETE MY DATA", "current_password": TEST_PASSWORD},
    )
    assert erase_ok.status_code == 200, erase_ok.text
    assert erase_ok.json()["erasure_mode"] == "hard_deleted"
    assert db.get(User, student.id) is None
    assert db.scalar(select(func.count(ScanResult.id)).where(ScanResult.user_id == student.id)) == 0
    assert db.scalar(select(func.count(LoginHistory.id)).where(LoginHistory.user_id == student.id)) == 0

    # Test tombstone anonymization when an Incident row preserves institutional audit integrity
    reporter = User(
        institution_id=insts["dit"].id,
        role=UserRole.STUDENT,
        status=AccountStatus.ACTIVE,
        full_name="Incident Reporter",
        email="reporter.erase@demo-it.edu",
        password_hash=hash_password(TEST_PASSWORD),
        email_verified=True,
    )
    db.add(reporter)
    db.commit()
    rep_hdr = _hdr(reporter)
    inc_resp = client.post(
        "/api/incidents",
        headers=rep_hdr,
        data={"type": "phishing", "description": "Suspicious link received via email today."},
    )
    assert inc_resp.status_code == 201
    db.add(
        LoginAnomaly(
            institution_id=insts["dit"].id,
            user_id=reporter.id,
            email_attempted=reporter.email,
            anomaly_score=40,
            signals=[],
        )
    )
    db.commit()

    rep_erase = client.post(
        "/api/privacy/erasure",
        headers=rep_hdr,
        json={"confirm_phrase": "DELETE MY DATA", "current_password": TEST_PASSWORD},
    )
    assert rep_erase.status_code == 200
    assert rep_erase.json()["erasure_mode"] == "tombstone_anonymized"
    db.expire_all()
    anonymized = db.get(User, reporter.id)
    assert anonymized is not None
    assert anonymized.full_name == "Erased User"
    assert anonymized.email.endswith("@erased.invalid")
    assert anonymized.erased_at is not None
    assert db.get(Incident, inc_resp.json()["id"]) is not None
    assert client.post("/api/auth/login", json={"email": "reporter.erase@demo-it.edu", "password": TEST_PASSWORD}).status_code == 401


def test_retention_policy_grievance_scoping_and_log_redaction(
    privacy_env: tuple,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Verify retention purging, institution-isolated grievances, and secret/PII log filtering."""
    client, db, insts, _depts, users, _mailer = privacy_env
    student = users["student"]
    dit_admin = users["dit_admin"]
    su_admin = users["su_admin"]

    now = datetime.now(timezone.utc)
    old_ts = now - timedelta(days=200)
    db.add(
        EmailVerificationToken(
            user_id=student.id,
            token_hash=hash_token("old-verif-tok"),
            expires_at=old_ts,
        )
    )
    db.add(
        RefreshToken(
            user_id=student.id,
            token_hash=hash_token("old-refresh-tok"),
            expires_at=old_ts,
        )
    )
    db.add(
        LoginHistory(
            user_id=student.id,
            email_attempted=student.email,
            success=True,
            created_at=old_ts,
        )
    )
    db.add(
        ScanResult(
            institution_id=insts["dit"].id,
            user_id=student.id,
            input_type=ScanInputType.MESSAGE,
            input_preview="aged preview",
            input_sha256="a" * 64,
            risk_score=10,
            classification="safe",
            signals=[],
            explanation="safe",
            model_version="v1",
            created_at=old_ts,
        )
    )
    db.add(
        Notification(
            institution_id=insts["dit"].id,
            user_id=student.id,
            type=NotificationType.ACCOUNT,
            title="Read Notice",
            body="Old notification",
            read_at=old_ts,
            created_at=old_ts,
        )
    )
    db.commit()

    dry = apply_retention_policies(db, dry_run=True, now=now)
    assert dry.aged_login_history == 1
    assert dry.aged_scan_results == 1
    assert dry.aged_read_notifications == 1

    applied = apply_retention_policies(db, dry_run=False, now=now)
    assert applied.expired_verification_tokens == 1
    assert applied.expired_refresh_tokens == 1
    assert applied.aged_login_history == 1
    assert applied.aged_scan_results == 1
    assert applied.aged_read_notifications == 1

    # Grievance scoping: DIT student submits -> DIT admin sees, SU admin gets empty + 404 on review
    g_resp = client.post(
        "/api/privacy/grievances",
        headers=_hdr(student),
        json={
            "contact_name": "Aarav Privacy",
            "contact_email": student.email,
            "category": "grievance",
            "details": "Please clarify why login IP telemetry is stored for 90 days.",
        },
    )
    assert g_resp.status_code == 201
    g_id = g_resp.json()["id"]

    dit_list = client.get("/api/admin/privacy/grievances", headers=_hdr(dit_admin))
    assert dit_list.status_code == 200
    assert dit_list.json()["total"] == 1

    su_list = client.get("/api/admin/privacy/grievances", headers=_hdr(su_admin))
    assert su_list.status_code == 200
    assert su_list.json()["total"] == 0

    cross_patch = client.patch(
        f"/api/admin/privacy/grievances/{g_id}",
        headers=_hdr(su_admin),
        json={"status": "resolved", "resolution_note": "Cross tenant attempt."},
    )
    assert cross_patch.status_code == 404

    # Log filter prevents PII/tokens/credentials from entering logger outputs & unregistered emails aren't logged in audit entity_id
    test_logger = logging.getLogger("privacy.filter.test")
    test_logger.addFilter(SecretAndPIIFilter())
    with caplog.at_level(logging.WARNING, logger="privacy.filter.test"):
        test_logger.warning(
            "Request failed for student@demo-it.edu with Bearer my_jwt_secret_123 and ?token=secret_tok_99"
        )
    assert "student@demo-it.edu" not in caplog.text
    assert "my_jwt_secret_123" not in caplog.text
    assert "secret_tok_99" not in caplog.text

    # Mistyped password/email on unknown account never writes raw string into AuditLog.entity_id
    client.post(
        "/api/auth/login",
        json={"email": "mistyped.secret.email@demo-it.edu", "password": "BadPassword1"},
    )
    failed_audit = db.scalar(
        select(AuditLog).where(AuditLog.action == "auth.login_failed")
    )
    assert failed_audit is not None
    assert "mistyped.secret.email@demo-it.edu" not in failed_audit.entity_id
    assert failed_audit.entity_id.startswith("unregistered:")


def test_phase07c_scan_preview_redaction_incident_erasure_minor_honesty_and_grievance_config(
    privacy_env: tuple,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify Phase 07C fixes: redacted scan previews, deep erasure, unverified guardian label, real vs placeholder grievance config, and dry-run demo counts."""
    client, db, insts, depts, users, mailer = privacy_env
    student = users["student"]
    dit_admin = users["dit_admin"]
    student_hdr = _hdr(student)
    admin_hdr = _hdr(dit_admin)

    # 1. Scan preview must redact PII before storing in DB or history
    scan_res = client.post(
        "/api/scan",
        headers=student_hdr,
        json={
            "content": "My email is aarav.privacy@demo-it.edu phone +91 98765 43210 OTP 445566 at https://alice:SecretPass@login.example.test/auth?token=tok123"
        },
    )
    assert scan_res.status_code == 200
    preview = scan_res.json()["input_preview"]
    assert "aarav.privacy@demo-it.edu" not in preview
    assert "98765" not in preview
    assert "SecretPass" not in preview
    assert "tok123" not in preview
    assert "[EMAIL_REDACTED]" in preview

    # 2. Grievance officer hides .example.test placeholder defaults and shows real configured mailbox
    monkeypatch.setattr(settings, "GRIEVANCE_OFFICER_EMAIL", "grievance-officer@campusguard.example.test")
    monkeypatch.setattr(settings, "PRIVACY_CONTACT_EMAIL", "")
    pol_placeholder = client.get("/api/privacy/policy").json()
    assert pol_placeholder["grievance_officer"]["email"] is None
    assert pol_placeholder["grievance_officer"]["email_contact_configured"] is False
    assert pol_placeholder["grievance_officer"]["grievance_portal_path"] == "/grievance"

    monkeypatch.setattr(settings, "GRIEVANCE_OFFICER_EMAIL", "privacy-officer@campusguard-portal.org")
    monkeypatch.setattr(settings, "PRIVACY_CONTACT_EMAIL", "security-privacy@campusguard-portal.org")
    pol_real = client.get("/api/privacy/policy").json()
    assert pol_real["grievance_officer"]["email"] == "privacy-officer@campusguard-portal.org"
    assert pol_real["grievance_officer"]["privacy_contact_email"] == "security-privacy@campusguard-portal.org"
    assert pol_real["grievance_officer"]["email_contact_configured"] is True

    # 3. Minor registration reports self_attested_unverified rather than verified
    assert (
        client.post(
            "/api/auth/register/student",
            json={
                "full_name": "Young Learner",
                "email": "young.learner@demo-it.edu",
                "password": "MinorPassword1",
                "confirm_password": "MinorPassword1",
                "institution_id": insts["dit"].id,
                "department_id": depts["dit"].id,
                "enrollment_number": "DIT-MIN-99",
                "course": "Foundation",
                "current_year": "1st Year",
                "semester": "Semester 1",
                "terms_accepted": True,
                "is_minor": True,
                "guardian_consent_confirmed": True,
            },
        ).status_code
        == 201
    )
    tok = mailer.verifications[-1][1]
    assert client.post("/api/auth/verify-email", json={"token": tok}).status_code == 200
    minor_u = db.scalar(select(User).where(User.email == "young.learner@demo-it.edu"))
    assert minor_u is not None
    minor_priv = client.get("/api/privacy/me", headers=_hdr(minor_u)).json()
    assert minor_priv["consents"]["guardian_verification_status"] == "self_attested_unverified"
    assert "not independent identity verification" in client.get("/api/privacy/policy").json()["minor_protections"].lower()

    # 4. Retained incidents & notes scrub user's identifiers + PII on erasure, and admin cannot reactivate erased/withdrawn users
    rep = User(
        institution_id=insts["dit"].id,
        department_id=depts["dit"].id,
        role=UserRole.STUDENT,
        status=AccountStatus.ACTIVE,
        full_name="Meera Scrub",
        email="meera.scrub@demo-it.edu",
        phone="+91 98765 11223",
        password_hash=hash_password(TEST_PASSWORD),
        email_verified=True,
    )
    db.add(rep)
    db.flush()
    db.add(
        StudentProfile(
            user_id=rep.id,
            enrollment_number="ENR-2026-5511",
            course="CS",
            current_year="3rd Year",
            semester="Semester 6",
        )
    )
    db.commit()
    rep_hdr = _hdr(rep)

    inc_res = client.post(
        "/api/incidents",
        headers=rep_hdr,
        data={
            "type": "phishing",
            "description": "Meera Scrub (meera.scrub@demo-it.edu, ENR-2026-5511, +91 98765 11223) received a suspicious portal link.",
            "suspicious_url": "https://phish.example.test/login?token=tok99&email=meera.scrub@demo-it.edu",
        },
    )
    assert inc_res.status_code == 201
    inc_id = inc_res.json()["id"]
    assert (
        client.post(
            f"/api/admin/incidents/{inc_id}/notes",
            headers=admin_hdr,
            json={
                "visibility": "internal",
                "body": "Contacted Meera Scrub at meera.scrub@demo-it.edu regarding ENR-2026-5511.",
            },
        ).status_code
        == 201
    )

    erase_rep = client.post(
        "/api/privacy/erasure",
        headers=rep_hdr,
        json={"confirm_phrase": "DELETE MY DATA", "current_password": TEST_PASSWORD},
    )
    assert erase_rep.status_code == 200
    assert erase_rep.json()["erasure_mode"] == "tombstone_anonymized"
    assert erase_rep.json()["purged_records"]["scrubbed_incidents"] == 1
    assert erase_rep.json()["purged_records"]["scrubbed_notes"] == 1

    db.expire_all()
    scrubbed_inc = db.get(Incident, inc_id)
    assert scrubbed_inc is not None
    assert "Meera Scrub" not in scrubbed_inc.description
    assert "meera.scrub@demo-it.edu" not in scrubbed_inc.description
    assert "ENR-2026-5511" not in scrubbed_inc.description
    assert "tok99" not in (scrubbed_inc.suspicious_url or "")
    assert "meera.scrub@demo-it.edu" not in (scrubbed_inc.suspicious_url or "")

    from app.models import IncidentNote

    note_row = db.scalar(select(IncidentNote).where(IncidentNote.incident_id == inc_id))
    assert note_row is not None
    assert "meera.scrub@demo-it.edu" not in note_row.body
    assert "Meera Scrub" not in note_row.body

    # Admin reactivation endpoint cannot reactivate consent-withdrawn or erased user
    client.post(
        "/api/privacy/withdraw-consent",
        headers=student_hdr,
        json={"scope": "all", "current_password": TEST_PASSWORD},
    )
    assert (
        client.post(
            f"/api/admin/users/{student.id}/reactivate",
            headers=admin_hdr,
            json={"reason": "Manual test"},
        ).status_code
        == 400
    )

    # 5. Dry-run retention counts expired demo workspaces accurately & audit metadata redacts PII in free-text reasons
    from app.models import DemoWorkspace

    now = datetime.now(timezone.utc)
    demo_inst = Institution(
        name="Expired Demo Inst",
        code="DEMOX",
        email_domain="demo-expired.invalid",
        is_active=False,
        is_demo=True,
    )
    db.add(demo_inst)
    db.flush()
    db.add(
        DemoWorkspace(
            institution_id=demo_inst.id,
            session_hash=hash_token("demo-exp-tok"),
            current_role=UserRole.STUDENT,
            student_user_id=dit_admin.id,
            faculty_user_id=dit_admin.id,
            admin_user_id=dit_admin.id,
            is_active=False,
            expires_at=now - timedelta(hours=2),
        )
    )
    db.commit()
    dry_demo = apply_retention_policies(db, dry_run=True, now=now)
    assert dry_demo.expired_demo_workspaces == 1

    # Free-text reason containing email is redacted inside AuditLog.metadata
    client.patch(
        f"/api/admin/incidents/{inc_id}/severity",
        headers=admin_hdr,
        json={"severity": "high", "reason": "Escalated after reporter@demo-it.edu alert"},
    )
    sev_audit = db.scalar(
        select(AuditLog).where(
            AuditLog.action == "incident.severity_overridden",
            AuditLog.entity_id == inc_id,
        )
    )
    assert sev_audit is not None
    assert "reporter@demo-it.edu" not in str(sev_audit.metadata_json.get("reason", ""))

