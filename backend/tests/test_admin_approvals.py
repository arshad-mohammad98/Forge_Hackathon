"""Integration tests for user approvals, suspensions, invitations, and super-admin onboarding."""

from collections.abc import Generator
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.rate_limit import login_attempt_limiter, rate_limiter
from app.core.security import create_access_token, hash_password, hash_token
from app.main import app
from app.models import (
    AccountStatus,
    AdminInvitation,
    AuditLog,
    Institution,
    RefreshToken,
    User,
    UserRole,
)
from app.services.email_service import get_email_service

TEST_PASSWORD = "AdminTestPassword1"


class CapturingMailer:
    """In-memory email capture double for verification and approval/rejection emails."""

    def __init__(self) -> None:
        self.verifications: list[tuple[str, str]] = []
        self.status_emails: list[tuple[str, bool, str | None]] = []

    def send_verification_email(self, recipient_email: str, raw_token: str) -> None:
        self.verifications.append((recipient_email, raw_token))

    def send_account_status_email(
        self,
        recipient_email: str,
        *,
        full_name: str,
        approved: bool,
        reason: str | None = None,
    ) -> None:
        self.status_emails.append((recipient_email, approved, reason))


@pytest.fixture()
def admin_env() -> Generator[
    tuple[TestClient, Session, CapturingMailer, dict[str, Institution], dict[str, User]],
    None,
    None,
]:
    """Create isolated in-memory SQLite DB with two institutions and role fixtures."""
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

    pw_hash = hash_password(TEST_PASSWORD)
    users = {
        "super_admin": User(
            institution_id=None,
            role=UserRole.SUPER_ADMIN,
            status=AccountStatus.ACTIVE,
            full_name="Super Admin",
            email="superadmin@cyberplatform.local",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_admin": User(
            institution_id=dit.id,
            role=UserRole.ADMIN,
            status=AccountStatus.ACTIVE,
            full_name="DIT Admin",
            email="admin@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_other_admin": User(
            institution_id=dit.id,
            role=UserRole.ADMIN,
            status=AccountStatus.ACTIVE,
            full_name="DIT Other Admin",
            email="admin2@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_pending_admin": User(
            institution_id=dit.id,
            role=UserRole.ADMIN,
            status=AccountStatus.PENDING_APPROVAL,
            full_name="DIT Pending Admin",
            email="pending.admin@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_pending_faculty": User(
            institution_id=dit.id,
            role=UserRole.FACULTY,
            status=AccountStatus.PENDING_APPROVAL,
            full_name="DIT Pending Faculty",
            email="pending.faculty@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_student": User(
            institution_id=dit.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name="DIT Student",
            email="student@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "su_pending_faculty": User(
            institution_id=su.id,
            role=UserRole.FACULTY,
            status=AccountStatus.PENDING_APPROVAL,
            full_name="SU Pending Faculty",
            email="pending.faculty@sample-uni.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "su_pending_admin": User(
            institution_id=su.id,
            role=UserRole.ADMIN,
            status=AccountStatus.PENDING_APPROVAL,
            full_name="SU Pending Admin",
            email="pending.admin@sample-uni.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
    }
    db.add_all(users.values())
    db.commit()

    mailer = CapturingMailer()
    rate_limiter.reset()
    login_attempt_limiter.reset()

    def _override_get_db() -> Generator[Session, None, None]:
        try:
            yield db
        finally:
            pass

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[get_email_service] = lambda: mailer
    client = TestClient(app)
    try:
        yield client, db, mailer, {"dit": dit, "su": su}, users
    finally:
        app.dependency_overrides.clear()
        rate_limiter.reset()
        login_attempt_limiter.reset()
        db.close()
        engine.dispose()


def _auth_header(user: User) -> dict[str, str]:
    token = create_access_token(
        user_id=user.id,
        role=user.role.value,
        institution_id=user.institution_id,
    )
    return {"Authorization": f"Bearer {token}"}


def test_cross_institution_approval_returns_404_and_pending_scoped(
    admin_env: tuple[
        TestClient, Session, CapturingMailer, dict[str, Institution], dict[str, User]
    ],
) -> None:
    client, _, mailer, _, users = admin_env
    dit_admin_headers = _auth_header(users["dit_admin"])

    # DIT admin sees ONLY DIT pending_approval faculty.
    pending_resp = client.get("/api/admin/users/pending", headers=dit_admin_headers)
    assert pending_resp.status_code == 200
    pending_ids = [item["id"] for item in pending_resp.json()["items"]]
    assert pending_ids == [users["dit_pending_faculty"].id]

    # Attempting to approve/reject/suspend a user in SU returns 404 (not 403).
    su_faculty_id = users["su_pending_faculty"].id
    assert (
        client.post(
            f"/api/admin/users/{su_faculty_id}/approve",
            headers=dit_admin_headers,
        ).status_code
        == 404
    )
    assert (
        client.post(
            f"/api/admin/users/{su_faculty_id}/reject",
            headers=dit_admin_headers,
            json={"reason": "Out of scope"},
        ).status_code
        == 404
    )
    assert (
        client.post(
            f"/api/admin/users/{su_faculty_id}/suspend",
            headers=dit_admin_headers,
        ).status_code
        == 404
    )

    # DIT admin CAN approve DIT pending faculty and sends notification email.
    ok_resp = client.post(
        f"/api/admin/users/{users['dit_pending_faculty'].id}/approve",
        headers=dit_admin_headers,
        json={"reason": "Verified department roster"},
    )
    assert ok_resp.status_code == 200
    assert ok_resp.json()["user"]["status"] == "active"
    assert mailer.status_emails == [
        ("pending.faculty@demo-it.edu", True, "Verified department roster")
    ]


def test_admin_cannot_approve_admins_but_super_admin_can(
    admin_env: tuple[
        TestClient, Session, CapturingMailer, dict[str, Institution], dict[str, User]
    ],
) -> None:
    client, db, mailer, _, users = admin_env
    dit_admin_headers = _auth_header(users["dit_admin"])
    super_headers = _auth_header(users["super_admin"])

    # DIT admin cannot approve DIT pending admin (403); SU admin returns 404.
    assert (
        client.post(
            f"/api/admin/users/{users['dit_pending_admin'].id}/approve",
            headers=dit_admin_headers,
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/admin/users/{users['su_pending_admin'].id}/approve",
            headers=dit_admin_headers,
        ).status_code
        == 404
    )

    # Super admin sees both pending admins across institutions.
    sa_pending = client.get("/api/admin/users/pending", headers=super_headers)
    assert sa_pending.status_code == 200
    sa_pending_ids = {item["id"] for item in sa_pending.json()["items"]}
    assert sa_pending_ids == {
        users["dit_pending_admin"].id,
        users["su_pending_admin"].id,
    }

    # Super admin approves DIT pending admin and rejects SU pending admin.
    approve_resp = client.post(
        f"/api/admin/users/{users['dit_pending_admin'].id}/approve",
        headers=super_headers,
        json={"reason": "Invitation verified"},
    )
    assert approve_resp.status_code == 200
    assert approve_resp.json()["user"]["status"] == "active"

    reject_resp = client.post(
        f"/api/admin/users/{users['su_pending_admin'].id}/reject",
        headers=super_headers,
        json={"reason": "Could not verify employment"},
    )
    assert reject_resp.status_code == 200
    assert reject_resp.json()["user"]["status"] == "suspended"

    assert mailer.status_emails == [
        ("pending.admin@demo-it.edu", True, "Invitation verified"),
        ("pending.admin@sample-uni.edu", False, "Could not verify employment"),
    ]

    actions = set(db.scalars(select(AuditLog.action)).all())
    assert {"user.approved", "user.rejected"}.issubset(actions)


def test_self_approval_and_already_active_user_rejected(
    admin_env: tuple[
        TestClient, Session, CapturingMailer, dict[str, Institution], dict[str, User]
    ],
) -> None:
    client, _, _, _, users = admin_env
    dit_admin_headers = _auth_header(users["dit_admin"])
    super_headers = _auth_header(users["super_admin"])

    # Self-approval / self-suspension rejected.
    assert (
        client.post(
            f"/api/admin/users/{users['dit_admin'].id}/approve",
            headers=dit_admin_headers,
        ).status_code
        == 400
    )
    assert (
        client.post(
            f"/api/admin/users/{users['super_admin'].id}/approve",
            headers=super_headers,
        ).status_code
        == 400
    )
    assert (
        client.post(
            f"/api/admin/users/{users['dit_admin'].id}/suspend",
            headers=dit_admin_headers,
        ).status_code
        == 400
    )

    # Approve DIT faculty once, then approving already-active faculty fails with 400.
    first = client.post(
        f"/api/admin/users/{users['dit_pending_faculty'].id}/approve",
        headers=dit_admin_headers,
    )
    assert first.status_code == 200
    second = client.post(
        f"/api/admin/users/{users['dit_pending_faculty'].id}/approve",
        headers=dit_admin_headers,
    )
    assert second.status_code == 400

    # Approving an already-active admin as super_admin also fails with 400.
    active_admin_retry = client.post(
        f"/api/admin/users/{users['dit_other_admin'].id}/approve",
        headers=super_headers,
    )
    assert active_admin_retry.status_code == 400


def test_suspension_revokes_refresh_tokens_blocks_login_and_admin_list(
    admin_env: tuple[
        TestClient, Session, CapturingMailer, dict[str, Institution], dict[str, User]
    ],
) -> None:
    client, db, _, _, users = admin_env
    dit_admin_headers = _auth_header(users["dit_admin"])

    # Student logs in to acquire a refresh cookie and active session.
    login_resp = client.post(
        "/api/auth/login",
        json={"email": users["dit_student"].email, "password": TEST_PASSWORD},
    )
    assert login_resp.status_code == 200
    student_access = login_resp.json()["access_token"]
    student_cookie = client.cookies.get("refresh_token")
    assert student_cookie is not None

    # Admin cannot suspend another admin.
    assert (
        client.post(
            f"/api/admin/users/{users['dit_other_admin'].id}/suspend",
            headers=dit_admin_headers,
            json={"reason": "Not allowed"},
        ).status_code
        == 403
    )

    # Admin suspends DIT student -> revokes refresh tokens, blocks token & login.
    suspend_resp = client.post(
        f"/api/admin/users/{users['dit_student'].id}/suspend",
        headers=dit_admin_headers,
        json={"reason": "Compromised credentials"},
    )
    assert suspend_resp.status_code == 200
    assert suspend_resp.json()["user"]["status"] == "suspended"

    db.expire_all()
    active_refresh = db.scalars(
        select(RefreshToken).where(
            RefreshToken.user_id == users["dit_student"].id,
            RefreshToken.revoked_at.is_(None),
        )
    ).all()
    assert len(active_refresh) == 0

    assert (
        client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {student_access}"},
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/auth/login",
            json={"email": users["dit_student"].email, "password": TEST_PASSWORD},
        ).status_code
        == 403
    )

    # Reactivate restores active status and login works again.
    reactivate_resp = client.post(
        f"/api/admin/users/{users['dit_student'].id}/reactivate",
        headers=dit_admin_headers,
        json={"reason": "Password rotated"},
    )
    assert reactivate_resp.status_code == 200
    assert reactivate_resp.json()["user"]["status"] == "active"
    assert (
        client.post(
            "/api/auth/login",
            json={"email": users["dit_student"].email, "password": TEST_PASSWORD},
        ).status_code
        == 200
    )

    # List users scoped to DIT, respects filters & pagination, never leaks secrets.
    list_resp = client.get(
        "/api/admin/users?role=student&status=active&limit=20",
        headers=dit_admin_headers,
    )
    assert list_resp.status_code == 200
    items = list_resp.json()["items"]
    assert len(items) == 1
    assert items[0]["id"] == users["dit_student"].id
    assert "password_hash" not in items[0]

    assert (
        client.get("/api/admin/users?limit=101", headers=dit_admin_headers).status_code
        == 422
    )


def test_invitations_and_superadmin_institution_onboarding(
    admin_env: tuple[
        TestClient, Session, CapturingMailer, dict[str, Institution], dict[str, User]
    ],
) -> None:
    client, db, _, insts, users = admin_env
    super_headers = _auth_header(users["super_admin"])

    # Super admin onboards a new institution and departments.
    inst_resp = client.post(
        "/api/superadmin/institutions",
        headers=super_headers,
        json={
            "name": "Apex Polytechnic",
            "code": "APEX",
            "email_domain": "apex.edu",
        },
    )
    assert inst_resp.status_code == 201
    new_inst_id = inst_resp.json()["id"]

    dept_resp = client.post(
        f"/api/superadmin/institutions/{new_inst_id}/departments",
        headers=super_headers,
        json={"names": ["Cybersecurity", "Software Engineering"]},
    )
    assert dept_resp.status_code == 201
    assert len(dept_resp.json()) == 2

    all_insts = client.get("/api/superadmin/institutions", headers=super_headers)
    assert all_insts.status_code == 200
    assert len(all_insts.json()) == 3

    # Create invitation -> plain code returned once; only SHA-256 hash stored.
    inv_resp = client.post(
        "/api/admin/invitations",
        headers=super_headers,
        json={"institution_id": insts["dit"].id, "designation": "Campus CISO"},
    )
    assert inv_resp.status_code == 201
    plain_code = inv_resp.json()["invitation_code"]
    inv_id = inv_resp.json()["id"]

    inv_row = db.get(AdminInvitation, inv_id)
    assert inv_row is not None
    assert inv_row.code_hash == hash_token(plain_code)
    assert inv_row.code_hash != plain_code

    # Add an already-used invitation and expired invitation to verify list statuses.
    now = datetime.now(timezone.utc)
    db.add_all(
        [
            AdminInvitation(
                institution_id=insts["dit"].id,
                code_hash=hash_token("USED-CODE-123"),
                expires_at=now + timedelta(days=3),
                used_at=now,
            ),
            AdminInvitation(
                institution_id=insts["dit"].id,
                code_hash=hash_token("EXPIRED-CODE-456"),
                expires_at=now - timedelta(hours=2),
            ),
        ]
    )
    db.commit()

    list_inv = client.get("/api/admin/invitations", headers=super_headers)
    assert list_inv.status_code == 200
    statuses = {row["status"] for row in list_inv.json()["items"]}
    assert statuses == {"unused", "used", "expired"}
    for row in list_inv.json()["items"]:
        assert "invitation_code" not in row
        assert "code_hash" not in row

    # Revoke unused invitation -> status becomes expired and cannot be redeemed.
    revoke_resp = client.post(
        f"/api/admin/invitations/{inv_id}/revoke",
        headers=super_headers,
        json={"reason": "Issued in error"},
    )
    assert revoke_resp.status_code == 200
    assert revoke_resp.json()["status"] == "expired"

    redeem_revoked = client.post(
        "/api/auth/register/admin",
        json={
            "full_name": "Revoked Admin",
            "email": "revoked.admin@demo-it.edu",
            "password": "AdminPassword1",
            "confirm_password": "AdminPassword1",
            "institution_id": insts["dit"].id,
            "employee_id": "ADM-999",
            "designation": "CISO",
            "invitation_code": plain_code,
        },
    )
    assert redeem_revoked.status_code == 400


def test_student_cannot_call_any_admin_or_superadmin_route(
    admin_env: tuple[
        TestClient, Session, CapturingMailer, dict[str, Institution], dict[str, User]
    ],
) -> None:
    client, _, _, insts, users = admin_env
    student_headers = _auth_header(users["dit_student"])
    admin_headers = _auth_header(users["dit_admin"])

    admin_routes = [
        ("GET", "/api/admin/users/pending"),
        ("GET", "/api/admin/users"),
        ("POST", f"/api/admin/users/{users['dit_pending_faculty'].id}/approve"),
        ("POST", f"/api/admin/users/{users['dit_pending_faculty'].id}/reject"),
        ("POST", f"/api/admin/users/{users['dit_pending_faculty'].id}/suspend"),
        ("POST", f"/api/admin/users/{users['dit_pending_faculty'].id}/reactivate"),
        ("POST", "/api/admin/invitations"),
        ("GET", "/api/admin/invitations"),
        ("POST", "/api/admin/invitations/some-id/revoke"),
        ("POST", "/api/superadmin/institutions"),
        ("POST", f"/api/superadmin/institutions/{insts['dit'].id}/departments"),
        ("GET", "/api/superadmin/institutions"),
    ]

    for method, path in admin_routes:
        resp = client.request(method, path, headers=student_headers)
        assert resp.status_code == 403, f"Expected 403 for student on {method} {path}"

    # Institution admin also cannot call superadmin-only invitation or onboarding routes.
    super_only_routes = [
        ("POST", "/api/admin/invitations"),
        ("GET", "/api/admin/invitations"),
        ("POST", "/api/admin/invitations/some-id/revoke"),
        ("POST", "/api/superadmin/institutions"),
        ("POST", f"/api/superadmin/institutions/{insts['dit'].id}/departments"),
        ("GET", "/api/superadmin/institutions"),
    ]
    for method, path in super_only_routes:
        resp = client.request(method, path, headers=admin_headers)
        assert resp.status_code == 403, f"Expected 403 for admin on {method} {path}"
