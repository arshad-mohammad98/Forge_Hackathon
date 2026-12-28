"""Comprehensive Phase 3 tests for Personal-Email Evaluation Signup, Email Verification,
Forgot/Reset Password, Environment Isolation, Brevo Failure Safety, and Migrations.
"""

from __future__ import annotations

from collections.abc import Generator
from datetime import timedelta
import io
import logging
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from fastapi.testclient import TestClient
import httpx
import pytest
from sqlalchemy import create_engine, event, select
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool
from sqlalchemy.schema import CreateTable

from app.core.config import settings
from app.core.database import Base, get_db
from app.core.rate_limit import login_attempt_limiter, rate_limiter
from app.core.security import hash_password, hash_token
from app.main import create_app
from app.models import (
    AccountStatus,
    AuditLog,
    Department,
    EmailVerificationToken,
    Institution,
    InstitutionType,
    PasswordResetToken,
    RefreshToken,
    User,
    UserRole,
)
from app.services.common import utc_now
from app.services.email_service import BrevoEmailService, get_email_service
from scripts.seed_evaluation import (
    EVALUATION_INSTITUTION_CODE,
    EVALUATION_INSTITUTION_NAME,
    seed_evaluation_environment,
)

STD_PASS = "StandardCampusPass1"
EVAL_PASS = "EvalJudgeStrongPass1"


class CapturingMailer:
    """In-memory test double capturing verification and password-reset tokens safely."""

    def __init__(self) -> None:
        self.verifications: list[tuple[str, str]] = []
        self.resets: list[tuple[str, str]] = []
        self.statuses: list[tuple[str, bool]] = []

    def send_verification_email(self, recipient_email: str, raw_token: str) -> None:
        self.verifications.append((recipient_email, raw_token))

    def send_password_reset_email(self, recipient_email: str, raw_token: str) -> None:
        self.resets.append((recipient_email, raw_token))

    def send_account_status_email(
        self,
        recipient_email: str,
        *,
        full_name: str,
        approved: bool,
        reason: str | None = None,
    ) -> None:
        self.statuses.append((recipient_email, approved))


@pytest.fixture()
def phase3_env(
    monkeypatch: pytest.MonkeyPatch,
) -> Generator[
    tuple[TestClient, Session, CapturingMailer, dict[str, str]],
    None,
    None,
]:
    rate_limiter.reset()
    login_attempt_limiter.reset()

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
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    db = TestingSessionLocal()
    std_inst = Institution(
        name="Demo Institute of Technology",
        code="DIT",
        email_domain="demo-it.edu",
        institution_type=InstitutionType.STANDARD,
        is_active=True,
        is_demo=False,
        is_evaluation=False,
    )
    db.add(std_inst)
    db.flush()

    std_dept = Department(institution_id=std_inst.id, name="Computer Science")
    db.add(std_dept)
    db.flush()

    std_student = User(
        institution_id=std_inst.id,
        department_id=std_dept.id,
        role=UserRole.STUDENT,
        status=AccountStatus.ACTIVE,
        full_name="Standard Student",
        email="std.student@demo-it.edu",
        password_hash=hash_password(STD_PASS),
        email_verified=True,
        is_demo=False,
        is_evaluation=False,
    )
    std_admin = User(
        institution_id=std_inst.id,
        department_id=std_dept.id,
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        full_name="Standard Admin",
        email="std.admin@demo-it.edu",
        password_hash=hash_password(STD_PASS),
        email_verified=True,
        is_demo=False,
        is_evaluation=False,
    )
    super_admin = User(
        institution_id=None,
        department_id=None,
        role=UserRole.SUPER_ADMIN,
        status=AccountStatus.ACTIVE,
        full_name="Platform Super Admin",
        email="superadmin@cyberplatform.local",
        password_hash=hash_password(STD_PASS),
        email_verified=True,
        is_demo=False,
        is_evaluation=False,
    )
    db.add_all([std_student, std_admin, super_admin])

    eval_inst = seed_evaluation_environment(db)
    eval_dept = db.scalar(
        select(Department).where(Department.institution_id == eval_inst.id)
    )
    assert eval_dept is not None
    db.commit()

    monkeypatch.setattr(settings, "EVALUATION_SIGNUP_ENABLED", True)
    monkeypatch.setattr(settings, "EVALUATION_ALLOW_ATTACHMENTS", False)
    monkeypatch.setattr(settings, "EVALUATION_ALLOW_EXTERNAL_LLM", False)
    monkeypatch.setattr(settings, "DEMO_MODE_ENABLED", True)
    monkeypatch.setattr(settings, "EMAIL_VERIFICATION_TOKEN_TTL", 24)
    monkeypatch.setattr(settings, "PASSWORD_RESET_TOKEN_TTL", 30)
    monkeypatch.setattr(settings, "RESEND_VERIFICATION_COOLDOWN_SECONDS", 60)

    mailer = CapturingMailer()
    app = create_app()

    def _override_db() -> Generator[Session, None, None]:
        session = TestingSessionLocal()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_email_service] = lambda: mailer

    ids = {
        "std_inst_id": std_inst.id,
        "std_dept_id": std_dept.id,
        "eval_inst_id": eval_inst.id,
        "eval_dept_id": eval_dept.id,
    }

    with TestClient(app) as client:
        yield client, db, mailer, ids

    app.dependency_overrides.clear()
    db.close()
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


def _register_and_verify_eval_student(
    client: TestClient,
    mailer: CapturingMailer,
    *,
    email: str,
    full_name: str,
    department_id: str,
) -> dict[str, object]:
    reg = client.post(
        "/api/auth/register/evaluation",
        json={
            "full_name": full_name,
            "email": email,
            "department_id": department_id,
            "password": EVAL_PASS,
            "confirm_password": EVAL_PASS,
            "accepted_notice": True,
        },
    )
    assert reg.status_code == 201, reg.text
    token = mailer.verifications[-1][1]
    verify = client.post("/api/auth/verify-email", json={"token": token})
    assert verify.status_code == 200, verify.text
    login = client.post(
        "/api/auth/login",
        json={"email": email, "password": EVAL_PASS},
    )
    assert login.status_code == 200, login.text
    return login.json()


def test_personal_email_registration_gmail_outlook_and_directory_exclusion(
    phase3_env: tuple[TestClient, Session, CapturingMailer, dict[str, str]],
) -> None:
    client, db, mailer, ids = phase3_env

    # Evaluation institution is excluded from ordinary /api/institutions dropdown.
    public_insts = client.get("/api/institutions").json()
    inst_codes = {item["code"] for item in public_insts}
    assert "DIT" in inst_codes
    assert EVALUATION_INSTITUTION_CODE not in inst_codes
    assert (
        client.get(f"/api/institutions/{ids['eval_inst_id']}/departments").status_code
        == 404
    )

    cfg = client.get("/api/auth/evaluation/config")
    assert cfg.status_code == 200
    cfg_data = cfg.json()
    assert cfg_data["enabled"] is True
    assert cfg_data["institution_name"] == EVALUATION_INSTITUTION_NAME
    assert len(cfg_data["departments"]) == 6

    for personal_email in ("judge.one@gmail.com", "judge.two@outlook.com"):
        resp = client.post(
            "/api/auth/register/evaluation",
            json={
                "full_name": "Hackathon Judge",
                "email": f"  {personal_email.upper()}  ",
                "department_id": ids["eval_dept_id"],
                "password": EVAL_PASS,
                "confirm_password": EVAL_PASS,
                "accepted_notice": True,
            },
        )
        assert resp.status_code == 201, resp.text
        data = resp.json()
        assert data["role"] == "student"
        assert data["status"] == "pending_verification"
        assert mailer.verifications[-1][0] == personal_email
        raw_token = mailer.verifications[-1][1]
        assert raw_token not in resp.text

        user = db.scalar(select(User).where(User.email == personal_email))
        assert user is not None
        assert user.role == UserRole.STUDENT
        assert user.is_evaluation is True
        assert user.is_demo is False
        assert user.institution_id == ids["eval_inst_id"]

        token_row = db.scalar(
            select(EmailVerificationToken).where(
                EmailVerificationToken.user_id == user.id
            )
        )
        assert token_row is not None
        assert token_row.token_hash == hash_token(raw_token)
        assert token_row.token_hash != raw_token


def test_standard_registration_rejects_personal_domains_and_eval_institution(
    phase3_env: tuple[TestClient, Session, CapturingMailer, dict[str, str]],
) -> None:
    client, _, _, ids = phase3_env

    # Standard student endpoint still rejects Gmail for standard institution.
    bad_domain = client.post(
        "/api/auth/register/student",
        json={
            "full_name": "Real Student",
            "email": "someone@gmail.com",
            "password": STD_PASS,
            "confirm_password": STD_PASS,
            "institution_id": ids["std_inst_id"],
            "department_id": ids["std_dept_id"],
            "enrollment_number": "DIT-9001",
            "course": "B.Tech CS",
            "current_year": "3rd Year",
            "semester": "Semester 5",
            "terms_accepted": True,
        },
    )
    assert bad_domain.status_code == 400
    assert "domain" in bad_domain.json()["detail"].lower()

    # Cannot target evaluation institution through standard institutional endpoints.
    blocked_inst = client.post(
        "/api/auth/register/student",
        json={
            "full_name": "Sneaky User",
            "email": "sneaky@evaluation.campusguard.invalid",
            "password": STD_PASS,
            "confirm_password": STD_PASS,
            "institution_id": ids["eval_inst_id"],
            "department_id": ids["eval_dept_id"],
            "enrollment_number": "EV-9001",
            "course": "B.Tech CS",
            "current_year": "3rd Year",
            "semester": "Semester 5",
            "terms_accepted": True,
        },
    )
    assert blocked_inst.status_code == 400


def test_evaluation_signup_disabled_returns_403_and_role_escalation_blocked(
    phase3_env: tuple[TestClient, Session, CapturingMailer, dict[str, str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _, _, ids = phase3_env

    # Rejects unknown fields like role or institution_id (extra="forbid").
    role_override = client.post(
        "/api/auth/register/evaluation",
        json={
            "full_name": "Privilege Seeker",
            "email": "escalate@gmail.com",
            "department_id": ids["eval_dept_id"],
            "password": EVAL_PASS,
            "confirm_password": EVAL_PASS,
            "accepted_notice": True,
            "role": "admin",
        },
    )
    assert role_override.status_code == 422

    # Unchecked notice fails.
    no_notice = client.post(
        "/api/auth/register/evaluation",
        json={
            "full_name": "Judge Missing Consent",
            "email": "consent@gmail.com",
            "department_id": ids["eval_dept_id"],
            "password": EVAL_PASS,
            "confirm_password": EVAL_PASS,
            "accepted_notice": False,
        },
    )
    assert no_notice.status_code == 422

    # Super admin cannot issue admin invitations for evaluation institution.
    sa_login = client.post(
        "/api/auth/login",
        json={"email": "superadmin@cyberplatform.local", "password": STD_PASS},
    ).json()
    invite_resp = client.post(
        "/api/admin/invitations",
        headers={"Authorization": f"Bearer {sa_login['access_token']}"},
        json={"institution_id": ids["eval_inst_id"], "designation": "Eval Admin"},
    )
    assert invite_resp.status_code == 400

    # Disabled evaluation signup flag cleanly hides & blocks signup.
    monkeypatch.setattr(settings, "EVALUATION_SIGNUP_ENABLED", False)
    assert client.get("/api/auth/evaluation/config").json()["enabled"] is False
    disabled_resp = client.post(
        "/api/auth/register/evaluation",
        json={
            "full_name": "Late Judge",
            "email": "late@gmail.com",
            "department_id": ids["eval_dept_id"],
            "password": EVAL_PASS,
            "confirm_password": EVAL_PASS,
            "accepted_notice": True,
        },
    )
    assert disabled_resp.status_code == 403


def test_duplicate_email_verification_expiry_reuse_and_resend_cooldown(
    phase3_env: tuple[TestClient, Session, CapturingMailer, dict[str, str]],
) -> None:
    client, db, mailer, ids = phase3_env

    payload = {
        "full_name": "Verify Flow Judge",
        "email": "verify.judge@gmail.com",
        "department_id": ids["eval_dept_id"],
        "password": EVAL_PASS,
        "confirm_password": EVAL_PASS,
        "accepted_notice": True,
    }
    first = client.post("/api/auth/register/evaluation", json=payload)
    assert first.status_code == 201
    token_1 = mailer.verifications[0][1]

    # Duplicate fails with 409.
    dup = client.post("/api/auth/register/evaluation", json=payload)
    assert dup.status_code == 409

    # Login before verification fails cleanly with 403.
    unverified_login = client.post(
        "/api/auth/login",
        json={"email": "verify.judge@gmail.com", "password": EVAL_PASS},
    )
    assert unverified_login.status_code == 403
    assert "verify" in unverified_login.json()["detail"].lower()

    # First resend issues fresh token & invalidates token_1.
    resend_1 = client.post(
        "/api/auth/resend-verification",
        json={"email": "verify.judge@gmail.com"},
    )
    assert resend_1.status_code == 200
    assert len(mailer.verifications) == 2
    token_2 = mailer.verifications[1][1]

    # Repeat resend inside cooldown window does not spam additional emails,
    # and returns identical non-enumerating 200 response.
    resend_2 = client.post(
        "/api/auth/resend-verification",
        json={"email": "verify.judge@gmail.com"},
    )
    assert resend_2.status_code == 200
    assert resend_2.json() == resend_1.json()
    assert len(mailer.verifications) == 2

    # Force expiry on token_2 and confirm rejection.
    t2_row = db.scalar(
        select(EmailVerificationToken).where(
            EmailVerificationToken.token_hash == hash_token(token_2)
        )
    )
    assert t2_row is not None
    t2_row.expires_at = utc_now() - timedelta(hours=1)
    db.commit()
    assert client.post("/api/auth/verify-email", json={"token": token_2}).status_code == 400

    # Simulate cooldown expiry on timestamps so another resend is allowed.
    for row in db.scalars(select(EmailVerificationToken)).all():
        row.created_at = utc_now() - timedelta(seconds=120)
    db.commit()

    resend_3 = client.post(
        "/api/auth/resend-verification",
        json={"email": "verify.judge@gmail.com"},
    )
    assert resend_3.status_code == 200
    assert len(mailer.verifications) == 3
    token_3 = mailer.verifications[2][1]

    # Verify with fresh token_3 succeeds, and reuse fails.
    ok_verify = client.post("/api/auth/verify-email", json={"token": token_3})
    assert ok_verify.status_code == 200
    assert ok_verify.json()["status"] == "active"
    assert ok_verify.json()["message"] == "Your email has been verified. You can now sign in."

    reused = client.post("/api/auth/verify-email", json={"token": token_3})
    assert reused.status_code == 400


def test_forgot_and_reset_password_revokes_existing_sessions(
    phase3_env: tuple[TestClient, Session, CapturingMailer, dict[str, str]],
) -> None:
    client, db, mailer, ids = phase3_env

    login_data = _register_and_verify_eval_student(
        client,
        mailer,
        email="reset.judge@outlook.com",
        full_name="Reset Judge",
        department_id=ids["eval_dept_id"],
    )
    assert login_data["user"]["is_evaluation"] is True
    assert client.cookies.get("refresh_token") is not None

    # Unknown email returns identical generic 200 response with zero reset email sent.
    unknown_forgot = client.post(
        "/api/auth/forgot-password",
        json={"email": "nonexistent.person@gmail.com"},
    )
    assert unknown_forgot.status_code == 200
    assert len(mailer.resets) == 0

    known_forgot = client.post(
        "/api/auth/forgot-password",
        json={"email": "reset.judge@outlook.com"},
    )
    assert known_forgot.status_code == 200
    assert known_forgot.json() == unknown_forgot.json()
    assert len(mailer.resets) == 1
    raw_reset_token = mailer.resets[0][1]
    assert raw_reset_token not in known_forgot.text

    # Confirm hash-only storage.
    reset_row = db.scalar(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == hash_token(raw_reset_token)
        )
    )
    assert reset_row is not None
    assert reset_row.token_hash != raw_reset_token

    # Complete reset.
    new_pass = "UpdatedJudgePass99"
    reset_resp = client.post(
        "/api/auth/reset-password",
        json={
            "token": raw_reset_token,
            "new_password": new_pass,
            "confirm_new_password": new_pass,
        },
    )
    assert reset_resp.status_code == 200

    # Single-use token cannot be reused.
    reuse_resp = client.post(
        "/api/auth/reset-password",
        json={
            "token": raw_reset_token,
            "new_password": "AnotherPassword123",
            "confirm_new_password": "AnotherPassword123",
        },
    )
    assert reuse_resp.status_code == 400

    # Previously issued refresh session is revoked!
    stale_refresh = client.post("/api/auth/refresh")
    assert stale_refresh.status_code == 401

    # Old password rejected, new password succeeds.
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "reset.judge@outlook.com", "password": EVAL_PASS},
        ).status_code
        == 401
    )
    relogin = client.post(
        "/api/auth/login",
        json={"email": "reset.judge@outlook.com", "password": new_pass},
    )
    assert relogin.status_code == 200
    assert relogin.json()["user"]["is_evaluation"] is True

    # Audit trail recorded reset events.
    actions = {
        row.action
        for row in db.scalars(select(AuditLog)).all()
    }
    assert "auth.password_reset_requested" in actions
    assert "auth.password_reset_completed" in actions

    # Expired reset token rejected.
    client.post("/api/auth/forgot-password", json={"email": "reset.judge@outlook.com"})
    expired_raw = mailer.resets[-1][1]
    exp_row = db.scalar(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == hash_token(expired_raw)
        )
    )
    assert exp_row is not None
    exp_row.expires_at = utc_now() - timedelta(minutes=1)
    db.commit()
    assert (
        client.post(
            "/api/auth/reset-password",
            json={
                "token": expired_raw,
                "new_password": "ExpiredTryPassword1",
                "confirm_new_password": "ExpiredTryPassword1",
            },
        ).status_code
        == 400
    )


def test_evaluation_account_isolation_attachments_and_demo_coexistence(
    phase3_env: tuple[TestClient, Session, CapturingMailer, dict[str, str]],
) -> None:
    client, db, mailer, ids = phase3_env

    # Create two independent evaluation students + sign in as standard admin.
    judge_a = _register_and_verify_eval_student(
        client,
        mailer,
        email="alpha.eval@gmail.com",
        full_name="Judge Alpha",
        department_id=ids["eval_dept_id"],
    )
    judge_a_headers = {"Authorization": f"Bearer {judge_a['access_token']}"}

    # Evaluation student can submit text/url incident and run scanner.
    inc_resp = client.post(
        "/api/incidents",
        headers=judge_a_headers,
        data={
            "type": "phishing",
            "description": "Received phishing payment notice urging immediate transfer on campus.",
            "suspicious_url": "https://portal-verify.example.test/login",
        },
    )
    assert inc_resp.status_code == 201, inc_resp.text
    inc_id = inc_resp.json()["id"]

    # Attachments blocked with 403 when EVALUATION_ALLOW_ATTACHMENTS=false.
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"0" * 64
    blocked_upload = client.post(
        "/api/incidents",
        headers=judge_a_headers,
        data={
            "type": "phishing",
            "description": "Suspicious screenshot test payload with invalid attachment policy.",
        },
        files=[("files", ("shot.png", io.BytesIO(png_bytes), "image/png"))],
    )
    assert blocked_upload.status_code == 403

    scan_resp = client.post(
        "/api/scan",
        headers=judge_a_headers,
        json={
            "content": "Send 500 USD gift card immediately to unlock student login.",
            "url": "https://login-bonus.example.test",
        },
    )
    assert scan_resp.status_code == 200
    assert scan_resp.json()["risk_score"] >= 35

    # Evaluation user blocked from admin, faculty, superadmin, and demo endpoints.
    assert client.get("/api/admin/incidents", headers=judge_a_headers).status_code == 403
    assert (
        client.get("/api/faculty/department-summary", headers=judge_a_headers).status_code
        == 403
    )
    assert (
        client.get("/api/superadmin/institutions", headers=judge_a_headers).status_code
        == 403
    )
    assert client.get("/api/demo/session", headers=judge_a_headers).status_code == 403

    # Judge Beta cannot view Judge Alpha's incident.
    judge_b = _register_and_verify_eval_student(
        client,
        mailer,
        email="beta.eval@outlook.com",
        full_name="Judge Beta",
        department_id=ids["eval_dept_id"],
    )
    judge_b_headers = {"Authorization": f"Bearer {judge_b['access_token']}"}
    assert (
        client.get(f"/api/incidents/{inc_id}", headers=judge_b_headers).status_code
        == 404
    )
    assert client.get("/api/incidents/mine", headers=judge_b_headers).json()["total"] == 0

    # Standard institution admin cannot see evaluation incident or evaluation users.
    std_admin_login = client.post(
        "/api/auth/login",
        json={"email": "std.admin@demo-it.edu", "password": STD_PASS},
    ).json()
    std_admin_headers = {"Authorization": f"Bearer {std_admin_login['access_token']}"}
    assert (
        client.get(f"/api/admin/incidents/{inc_id}", headers=std_admin_headers).status_code
        == 404
    )
    admin_users = client.get("/api/admin/users", headers=std_admin_headers).json()
    assert all(u["is_evaluation"] is False for u in admin_users["items"])

    # Phase 2 interactive demo starts cleanly alongside evaluation accounts and does not
    # touch evaluation incidents or allow password resets for demo accounts.
    demo_start = client.post("/api/demo/start", json={"role": "student"})
    assert demo_start.status_code == 200
    demo_email = demo_start.json()["user"]["email"]
    before_resets = len(mailer.resets)
    demo_forgot = client.post("/api/auth/forgot-password", json={"email": demo_email})
    assert demo_forgot.status_code == 200
    assert len(mailer.resets) == before_resets
    db.expire_all()
    assert db.scalar(select(User).where(User.email == "alpha.eval@gmail.com")) is not None


def test_brevo_provider_failure_safe_and_forgot_password_rate_limit(
    phase3_env: tuple[TestClient, Session, CapturingMailer, dict[str, str]],
    caplog: pytest.LogCaptureFixture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, db, _, ids = phase3_env
    fake_api_key = "xkeysib-super-secret-mock-key-do-not-log"

    def _failing_brevo_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(502, json={"message": "upstream failure"})

    brevo_service = BrevoEmailService(
        frontend_base_url="https://eval.campusguard.example.test",
        api_key=fake_api_key,
        sender_email="noreply@campusguard.example.test",
        transport=httpx.MockTransport(_failing_brevo_handler),
    )
    monkeypatch.setitem(
        client.app.dependency_overrides,  # type: ignore[attr-defined]
        get_email_service,
        lambda: brevo_service,
    )

    caplog.set_level(logging.WARNING)
    reg = client.post(
        "/api/auth/register/evaluation",
        json={
            "full_name": "Brevo Outage Test",
            "email": "brevo.outage@gmail.com",
            "department_id": ids["eval_dept_id"],
            "password": EVAL_PASS,
            "confirm_password": EVAL_PASS,
            "accepted_notice": True,
        },
    )
    # Must NOT crash or auto-verify the user when Brevo fails.
    assert reg.status_code == 201
    user = db.scalar(select(User).where(User.email == "brevo.outage@gmail.com"))
    assert user is not None
    assert user.email_verified is False
    assert user.status == AccountStatus.PENDING_VERIFICATION
    assert fake_api_key not in caplog.text

    # Rate limit forgot-password cleanly (limit = 5 per email in 15 min).
    rate_limiter.reset()
    for _ in range(5):
        r = client.post(
            "/api/auth/forgot-password",
            json={"email": "ratelimit.test@gmail.com"},
        )
        assert r.status_code == 200
    blocked = client.post(
        "/api/auth/forgot-password",
        json={"email": "ratelimit.test@gmail.com"},
    )
    assert blocked.status_code == 429


def test_alembic_upgrade_downgrade_and_postgresql_ddl_compatibility() -> None:
    backend_dir = Path(__file__).resolve().parents[1]
    for table in (Institution.__table__, User.__table__, PasswordResetToken.__table__):
        ddl = str(CreateTable(table).compile(dialect=postgresql.dialect()))
        assert "CREATE TABLE" in ddl
        if table.name == "institutions":
            assert "institution_type" in ddl
            assert "is_evaluation" in ddl

    with tempfile.TemporaryDirectory() as tmpdir:
        db_path = Path(tmpdir) / "phase3_mig.db"
        env = os.environ.copy()
        env["DATABASE_URL"] = f"sqlite:///{db_path.as_posix()}"

        up = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=backend_dir,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        assert up.returncode == 0, up.stderr

        down = subprocess.run(
            [sys.executable, "-m", "alembic", "downgrade", "c3e1d9a48f21"],
            cwd=backend_dir,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        assert down.returncode == 0, down.stderr

        reup = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=backend_dir,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        assert reup.returncode == 0, reup.stderr


def test_verification_delivery_status_tracking_and_cache_invalidation(
    phase3_env: tuple[TestClient, Session, CapturingMailer, dict[str, str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.schemas.admin import DepartmentsCreate, InstitutionCreate
    from app.services.user_service import add_institution_departments, create_institution

    client, db, _mailer, ids = phase3_env
    rate_limiter.reset()

    super_actor = User(
        institution_id=None,
        role=UserRole.SUPER_ADMIN,
        status=AccountStatus.ACTIVE,
        full_name="Cache Audit Super Admin",
        email="cache.super@campusguard.example.test",
        email_verified=True,
        password_hash=hash_password(EVAL_PASS),
    )
    db.add(super_actor)
    db.commit()

    # 1. Verify cached institutions & departments reflect newly onboarded rows immediately.
    before_inst = client.get("/api/institutions")
    assert before_inst.status_code == 200
    before_count = len(before_inst.json())
    assert "cache-control" in {k.lower() for k in before_inst.headers.keys()}

    created_inst = create_institution(
        db,
        actor=super_actor,
        payload=InstitutionCreate(
            name="Phase 14C Cache Test Institute",
            code="PCTI",
            email_domain="pcti.edu",
        ),
        ip_address="127.0.0.1",
    )
    add_institution_departments(
        db,
        actor=super_actor,
        institution_id=created_inst.id,
        payload=DepartmentsCreate(names=["Cyber Ops", "Cloud Security"]),
        ip_address="127.0.0.1",
    )

    after_inst = client.get("/api/institutions")
    assert after_inst.status_code == 200
    assert len(after_inst.json()) == before_count + 1
    depts_resp = client.get(f"/api/institutions/{created_inst.id}/departments")
    assert depts_resp.status_code == 200
    assert {item["name"] for item in depts_resp.json()} == {"Cloud Security", "Cyber Ops"}

    # 2. Successful Brevo delivery settles tracking status to 'sent' without leaking PII.
    def _ok_brevo(request: httpx.Request) -> httpx.Response:
        return httpx.Response(201, json={"messageId": "<ok-phase14c>"})

    brevo_ok = BrevoEmailService(
        frontend_base_url="https://eval.campusguard.example.test",
        api_key="xkeysib-phase14c-ok-secret",
        sender_email="noreply@campusguard.example.test",
        transport=httpx.MockTransport(_ok_brevo),
    )
    monkeypatch.setitem(
        client.app.dependency_overrides,  # type: ignore[attr-defined]
        get_email_service,
        lambda: brevo_ok,
    )
    ok_reg = client.post(
        "/api/auth/register/evaluation",
        json={
            "full_name": "Tracked Delivery Success",
            "email": "tracked.ok@gmail.com",
            "department_id": ids["eval_dept_id"],
            "password": EVAL_PASS,
            "confirm_password": EVAL_PASS,
            "accepted_notice": True,
        },
    )
    assert ok_reg.status_code == 201
    ok_body = ok_reg.json()
    assert ok_body["email_delivery_status"] == "queued"
    ok_tracking_id = ok_body["email_delivery_tracking_id"]
    assert ok_tracking_id

    ok_status = client.get(f"/api/auth/verification-status/{ok_tracking_id}")
    assert ok_status.status_code == 200
    assert ok_status.json() == {"status": "sent"}
    assert "tracked.ok@gmail.com" not in ok_status.text

    # 3. Failed Brevo delivery settles tracking status to 'failed' cleanly.
    def _fail_brevo(request: httpx.Request) -> httpx.Response:
        return httpx.Response(502, json={"message": "upstream failure"})

    brevo_fail = BrevoEmailService(
        frontend_base_url="https://eval.campusguard.example.test",
        api_key="xkeysib-phase14c-fail-secret",
        sender_email="noreply@campusguard.example.test",
        transport=httpx.MockTransport(_fail_brevo),
    )
    monkeypatch.setitem(
        client.app.dependency_overrides,  # type: ignore[attr-defined]
        get_email_service,
        lambda: brevo_fail,
    )
    fail_reg = client.post(
        "/api/auth/register/evaluation",
        json={
            "full_name": "Tracked Delivery Failure",
            "email": "tracked.fail@gmail.com",
            "department_id": ids["eval_dept_id"],
            "password": EVAL_PASS,
            "confirm_password": EVAL_PASS,
            "accepted_notice": True,
        },
    )
    assert fail_reg.status_code == 201
    fail_body = fail_reg.json()
    assert fail_body["email_delivery_status"] == "queued"
    fail_status = client.get(
        f"/api/auth/verification-status/{fail_body['email_delivery_tracking_id']}"
    )
    assert fail_status.status_code == 200
    assert fail_status.json() == {"status": "failed"}

    # 4. Unknown tracking ID returns 404.
    assert client.get("/api/auth/verification-status/nonexistent-id-14c").status_code == 404
