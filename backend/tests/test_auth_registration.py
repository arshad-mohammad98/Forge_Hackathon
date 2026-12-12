"""Integration and unit tests for registration, email verification, and institution lookup routes."""

from collections.abc import Generator
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.rate_limit import rate_limiter
from app.core.security import hash_token
from app.main import app
from app.models import (
    AccountStatus,
    AdminInvitation,
    AuditLog,
    Department,
    EmailVerificationToken,
    Institution,
    User,
    UserRole,
)
from app.services.email_service import ConsoleEmailService, get_email_service


class CapturingEmailService:
    """In-memory email capture double for verifying token delivery in tests."""

    def __init__(self) -> None:
        self.sent: list[tuple[str, str]] = []

    def send_verification_email(self, recipient_email: str, raw_token: str) -> None:
        self.sent.append((recipient_email, raw_token))


@pytest.fixture()
def test_env() -> Generator[
    tuple[TestClient, Session, CapturingEmailService, dict[str, str]],
    None,
    None,
]:
    """Provide an isolated in-memory SQLite DB, TestClient, and seeded institution IDs."""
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

    inst_dit = Institution(
        name="Demo Institute of Technology",
        code="DIT",
        email_domain="demo-it.edu",
        is_active=True,
    )
    inst_su = Institution(
        name="Sample University",
        code="SU",
        email_domain="sample-uni.edu",
        is_active=True,
    )
    inst_inactive = Institution(
        name="Inactive College",
        code="OLD",
        email_domain="old.edu",
        is_active=False,
    )
    db.add_all([inst_dit, inst_su, inst_inactive])
    db.flush()

    dept_dit = Department(institution_id=inst_dit.id, name="Computer Science")
    dept_su = Department(institution_id=inst_su.id, name="Mathematics")
    db.add_all([dept_dit, dept_su])
    db.flush()

    valid_code = "INVITE-DIT-VALID-01"
    expired_code = "INVITE-DIT-EXPIRED-02"
    used_code = "INVITE-DIT-USED-03"

    now = datetime.now(timezone.utc)
    db.add_all(
        [
            AdminInvitation(
                institution_id=inst_dit.id,
                code_hash=hash_token(valid_code),
                designation="Security Officer",
                expires_at=now + timedelta(days=7),
            ),
            AdminInvitation(
                institution_id=inst_dit.id,
                code_hash=hash_token(expired_code),
                designation="Security Officer",
                expires_at=now - timedelta(hours=1),
            ),
            AdminInvitation(
                institution_id=inst_dit.id,
                code_hash=hash_token(used_code),
                designation="Security Officer",
                expires_at=now + timedelta(days=7),
                used_at=now - timedelta(minutes=10),
            ),
        ]
    )
    db.commit()

    mailer = CapturingEmailService()
    rate_limiter.reset()

    def _override_get_db() -> Generator[Session, None, None]:
        try:
            yield db
        finally:
            pass

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[get_email_service] = lambda: mailer

    client = TestClient(app)
    ids = {
        "dit_id": inst_dit.id,
        "su_id": inst_su.id,
        "inactive_id": inst_inactive.id,
        "dit_dept_id": dept_dit.id,
        "su_dept_id": dept_su.id,
        "valid_invite": valid_code,
        "expired_invite": expired_code,
        "used_invite": used_code,
    }
    try:
        yield client, db, mailer, ids
    finally:
        app.dependency_overrides.clear()
        rate_limiter.reset()
        db.close()
        engine.dispose()


def _student_payload(ids: dict[str, str], **overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "full_name": "  Aarav Mehta  ",
        "email": "  Aarav.Mehta@DEMO-IT.EDU ",
        "password": "CampusPassword1",
        "confirm_password": "CampusPassword1",
        "institution_id": ids["dit_id"],
        "department_id": ids["dit_dept_id"],
        "enrollment_number": "DIT-2026-100",
        "course": "B.Tech CS",
        "current_year": "2nd Year",
        "semester": "Semester 4",
        "terms_accepted": True,
    }
    payload.update(overrides)
    return payload


def _faculty_payload(ids: dict[str, str], **overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "full_name": "Dr. Priya Nair",
        "email": "priya.nair@demo-it.edu",
        "password": "FacultyPassword1",
        "confirm_password": "FacultyPassword1",
        "institution_id": ids["dit_id"],
        "department_id": ids["dit_dept_id"],
        "employee_id": "FAC-204",
        "designation": "Associate Professor",
    }
    payload.update(overrides)
    return payload


def _admin_payload(ids: dict[str, str], **overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "full_name": "Maya Lin",
        "email": "maya.lin@demo-it.edu",
        "password": "AdminPassword1",
        "confirm_password": "AdminPassword1",
        "institution_id": ids["dit_id"],
        "employee_id": "ADM-007",
        "designation": "Campus CISO",
        "invitation_code": ids["valid_invite"],
    }
    payload.update(overrides)
    return payload


def test_student_registration_and_verification_becomes_active(
    test_env: tuple[TestClient, Session, CapturingEmailService, dict[str, str]],
) -> None:
    client, db, mailer, ids = test_env

    resp = client.post("/api/auth/register/student", json=_student_payload(ids))
    assert resp.status_code == 201
    body = resp.json()
    assert body["role"] == "student"
    assert body["status"] == "pending_verification"
    assert "password_hash" not in body
    assert len(mailer.sent) == 1

    sent_email, raw_token = mailer.sent[0]
    assert sent_email == "aarav.mehta@demo-it.edu"

    user = db.scalar(select(User).where(User.email == "aarav.mehta@demo-it.edu"))
    assert user is not None
    assert user.full_name == "Aarav Mehta"
    assert user.email_verified is False
    assert user.consented_at is not None

    verify_resp = client.post("/api/auth/verify-email", json={"token": raw_token})
    assert verify_resp.status_code == 200
    assert verify_resp.json()["status"] == "active"

    db.refresh(user)
    assert user.status == AccountStatus.ACTIVE
    assert user.email_verified is True

    actions = set(
        db.scalars(select(AuditLog.action).where(AuditLog.actor_user_id == user.id)).all()
    )
    assert {"user.registered", "user.email_verified"}.issubset(actions)


def test_faculty_registration_and_verification_moves_to_pending_approval(
    test_env: tuple[TestClient, Session, CapturingEmailService, dict[str, str]],
) -> None:
    client, db, mailer, ids = test_env

    resp = client.post("/api/auth/register/faculty", json=_faculty_payload(ids))
    assert resp.status_code == 201
    assert resp.json()["status"] == "pending_verification"
    assert resp.json()["role"] == "faculty"

    _, raw_token = mailer.sent[0]
    verify_resp = client.post("/api/auth/verify-email", json={"token": raw_token})
    assert verify_resp.status_code == 200
    assert verify_resp.json()["status"] == "pending_approval"

    user = db.scalar(select(User).where(User.email == "priya.nair@demo-it.edu"))
    assert user is not None
    assert user.status == AccountStatus.PENDING_APPROVAL
    assert user.email_verified is True


def test_admin_registration_and_verification_moves_to_pending_approval(
    test_env: tuple[TestClient, Session, CapturingEmailService, dict[str, str]],
) -> None:
    client, db, mailer, ids = test_env

    resp = client.post("/api/auth/register/admin", json=_admin_payload(ids))
    assert resp.status_code == 201
    assert resp.json()["status"] == "pending_verification"
    assert resp.json()["role"] == "admin"

    invite = db.scalar(
        select(AdminInvitation).where(
            AdminInvitation.code_hash == hash_token(ids["valid_invite"])
        )
    )
    assert invite is not None
    assert invite.used_at is not None
    assert invite.used_by is not None

    _, raw_token = mailer.sent[0]
    verify_resp = client.post("/api/auth/verify-email", json={"token": raw_token})
    assert verify_resp.status_code == 200
    assert verify_resp.json()["status"] == "pending_approval"

    actions = set(db.scalars(select(AuditLog.action)).all())
    assert {"user.registered", "admin_invitation.used", "user.email_verified"}.issubset(
        actions
    )


def test_wrong_email_domain_and_cross_institution_department_rejected(
    test_env: tuple[TestClient, Session, CapturingEmailService, dict[str, str]],
) -> None:
    client, _, _, ids = test_env

    wrong_domain = client.post(
        "/api/auth/register/student",
        json=_student_payload(ids, email="student@gmail.com"),
    )
    assert wrong_domain.status_code == 400
    assert "domain" in wrong_domain.json()["detail"].lower()

    wrong_dept = client.post(
        "/api/auth/register/student",
        json=_student_payload(ids, department_id=ids["su_dept_id"]),
    )
    assert wrong_dept.status_code == 400

    inactive_inst = client.post(
        "/api/auth/register/student",
        json=_student_payload(ids, institution_id=ids["inactive_id"], email="a@old.edu"),
    )
    assert inactive_inst.status_code == 400


def test_duplicate_email_and_duplicate_enrollment_rejected(
    test_env: tuple[TestClient, Session, CapturingEmailService, dict[str, str]],
) -> None:
    client, _, _, ids = test_env

    first = client.post("/api/auth/register/student", json=_student_payload(ids))
    assert first.status_code == 201

    dup_email = client.post(
        "/api/auth/register/student",
        json=_student_payload(ids, enrollment_number="DIT-2026-999"),
    )
    assert dup_email.status_code == 409

    dup_enroll = client.post(
        "/api/auth/register/student",
        json=_student_payload(ids, email="other.student@demo-it.edu"),
    )
    assert dup_enroll.status_code == 409


def test_admin_invalid_expired_or_reused_invitation_rejected(
    test_env: tuple[TestClient, Session, CapturingEmailService, dict[str, str]],
) -> None:
    client, _, _, ids = test_env

    missing_or_wrong = client.post(
        "/api/auth/register/admin",
        json=_admin_payload(ids, invitation_code="NO-SUCH-CODE"),
    )
    assert missing_or_wrong.status_code == 400

    expired = client.post(
        "/api/auth/register/admin",
        json=_admin_payload(ids, invitation_code=ids["expired_invite"]),
    )
    assert expired.status_code == 400

    already_used = client.post(
        "/api/auth/register/admin",
        json=_admin_payload(ids, invitation_code=ids["used_invite"]),
    )
    assert already_used.status_code == 400

    # Valid invite should still work because failed attempts must not consume it;
    # once redeemed, reusing the same invite fails.
    ok_resp = client.post("/api/auth/register/admin", json=_admin_payload(ids))
    assert ok_resp.status_code == 201

    reuse_resp = client.post(
        "/api/auth/register/admin",
        json=_admin_payload(
            ids,
            email="second.admin@demo-it.edu",
            employee_id="ADM-008",
        ),
    )
    assert reuse_resp.status_code == 400


def test_reused_or_expired_verification_token_rejected(
    test_env: tuple[TestClient, Session, CapturingEmailService, dict[str, str]],
) -> None:
    client, db, mailer, ids = test_env

    resp = client.post("/api/auth/register/student", json=_student_payload(ids))
    assert resp.status_code == 201
    _, raw_token = mailer.sent[0]

    first_verify = client.post("/api/auth/verify-email", json={"token": raw_token})
    assert first_verify.status_code == 200

    reused_verify = client.post("/api/auth/verify-email", json={"token": raw_token})
    assert reused_verify.status_code == 400

    # Create a second student whose verification token is expired.
    resp2 = client.post(
        "/api/auth/register/student",
        json=_student_payload(
            ids,
            email="expired.student@demo-it.edu",
            enrollment_number="DIT-2026-777",
        ),
    )
    assert resp2.status_code == 201
    _, expired_token = mailer.sent[1]
    token_row = db.scalar(
        select(EmailVerificationToken).where(
            EmailVerificationToken.token_hash == hash_token(expired_token)
        )
    )
    assert token_row is not None
    token_row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    db.commit()

    expired_verify = client.post(
        "/api/auth/verify-email",
        json={"token": expired_token},
    )
    assert expired_verify.status_code == 400


def test_extra_role_field_and_weak_password_rejected(
    test_env: tuple[TestClient, Session, CapturingEmailService, dict[str, str]],
) -> None:
    client, _, _, ids = test_env

    for endpoint, payload in [
        ("/api/auth/register/student", _student_payload(ids, role="admin")),
        ("/api/auth/register/faculty", _faculty_payload(ids, role="super_admin")),
        ("/api/auth/register/admin", _admin_payload(ids, role="super_admin")),
    ]:
        resp = client.post(endpoint, json=payload)
        assert resp.status_code == 422

    weak_pw = client.post(
        "/api/auth/register/student",
        json=_student_payload(ids, password="short", confirm_password="short"),
    )
    assert weak_pw.status_code == 422

    no_digit = client.post(
        "/api/auth/register/student",
        json=_student_payload(
            ids,
            password="OnlyLettersPassword",
            confirm_password="OnlyLettersPassword",
        ),
    )
    assert no_digit.status_code == 422


def test_resend_verification_generic_and_public_institution_endpoints(
    test_env: tuple[TestClient, Session, CapturingEmailService, dict[str, str]],
) -> None:
    client, _, mailer, ids = test_env

    # Public institution endpoints expose only id, name, code and scoped departments.
    inst_resp = client.get("/api/institutions")
    assert inst_resp.status_code == 200
    insts = inst_resp.json()
    assert len(insts) == 2
    assert set(insts[0].keys()) == {"id", "name", "code"}

    dept_resp = client.get(f"/api/institutions/{ids['dit_id']}/departments")
    assert dept_resp.status_code == 200
    assert len(dept_resp.json()) == 1
    assert dept_resp.json()[0]["name"] == "Computer Science"

    missing_dept = client.get(f"/api/institutions/{ids['inactive_id']}/departments")
    assert missing_dept.status_code == 404

    # Resend returns identical response for non-existent and unverified accounts.
    unknown_resend = client.post(
        "/api/auth/resend-verification",
        json={"email": "nobody@demo-it.edu"},
    )
    assert unknown_resend.status_code == 200
    assert len(mailer.sent) == 0

    reg_resp = client.post("/api/auth/register/student", json=_student_payload(ids))
    assert reg_resp.status_code == 201
    _, old_token = mailer.sent[0]

    known_resend = client.post(
        "/api/auth/resend-verification",
        json={"email": "aarav.mehta@demo-it.edu"},
    )
    assert known_resend.status_code == 200
    assert known_resend.json() == unknown_resend.json()
    assert len(mailer.sent) == 2

    _, new_token = mailer.sent[1]
    assert client.post("/api/auth/verify-email", json={"token": old_token}).status_code == 400
    assert client.post("/api/auth/verify-email", json={"token": new_token}).status_code == 200


def test_rate_limiter_enforces_limit_and_console_email_blocks_prod(
    test_env: tuple[TestClient, Session, CapturingEmailService, dict[str, str]],
) -> None:
    client, _, _, _ = test_env

    for _ in range(10):
        resp = client.post(
            "/api/auth/resend-verification",
            json={"email": "nobody@demo-it.edu"},
        )
        assert resp.status_code == 200

    blocked = client.post(
        "/api/auth/resend-verification",
        json={"email": "nobody@demo-it.edu"},
    )
    assert blocked.status_code == 429

    prod_mailer = ConsoleEmailService("http://localhost:3000", app_env="production")
    with pytest.raises(RuntimeError):
        prod_mailer.send_verification_email("user@demo-it.edu", "secret-token")
