"""Integration tests for login, JWT access tokens, refresh rotation, RBAC, and lockout."""

from collections.abc import Generator
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from jose import jwt
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.deps import require_institution_record
from app.core.config import (
    PLACEHOLDER_SECRET_KEY,
    Settings,
    settings as live_settings,
    validate_runtime_security,
)
from app.core.database import Base, get_db
from app.core.rate_limit import login_attempt_limiter, rate_limiter
from app.core.security import (
    JWT_ALGORITHM,
    _get_jwt_signing_key,
    create_access_token,
    hash_password,
    hash_token,
)
from app.main import app, create_app
from app.models import (
    AccountStatus,
    AuditLog,
    Institution,
    LoginHistory,
    RefreshToken,
    User,
    UserRole,
)

TEST_PASSWORD = "SecureCampusPassword1"


@dataclass
class DummyRecord:
    institution_id: str | None


@pytest.fixture()
def auth_env(
    monkeypatch: pytest.MonkeyPatch,
) -> Generator[tuple[TestClient, Session, dict[str, User]], None, None]:
    """Create an in-memory SQLite DB seeded with active and restricted users."""
    monkeypatch.setattr(live_settings, "COOKIE_SECURE", False)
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
        "student": User(
            institution_id=dit.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name="Active Student",
            email="student@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "faculty": User(
            institution_id=dit.id,
            role=UserRole.FACULTY,
            status=AccountStatus.ACTIVE,
            full_name="Active Faculty",
            email="faculty@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "admin": User(
            institution_id=dit.id,
            role=UserRole.ADMIN,
            status=AccountStatus.ACTIVE,
            full_name="Active Admin",
            email="admin@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "super_admin": User(
            institution_id=None,
            role=UserRole.SUPER_ADMIN,
            status=AccountStatus.ACTIVE,
            full_name="Platform Super Admin",
            email="superadmin@cyberplatform.local",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "unverified": User(
            institution_id=dit.id,
            role=UserRole.STUDENT,
            status=AccountStatus.PENDING_VERIFICATION,
            full_name="Unverified Student",
            email="unverified@demo-it.edu",
            password_hash=pw_hash,
            email_verified=False,
        ),
        "pending_approval": User(
            institution_id=dit.id,
            role=UserRole.FACULTY,
            status=AccountStatus.PENDING_APPROVAL,
            full_name="Pending Faculty",
            email="pending@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "suspended": User(
            institution_id=dit.id,
            role=UserRole.STUDENT,
            status=AccountStatus.SUSPENDED,
            full_name="Suspended Student",
            email="suspended@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
    }
    db.add_all(users.values())
    db.commit()

    rate_limiter.reset()
    login_attempt_limiter.reset()

    def _override_get_db() -> Generator[Session, None, None]:
        try:
            yield db
        finally:
            pass

    app.dependency_overrides[get_db] = _override_get_db
    client = TestClient(app)
    try:
        yield client, db, users
    finally:
        app.dependency_overrides.clear()
        rate_limiter.reset()
        login_attempt_limiter.reset()
        db.close()
        engine.dispose()


def _login(client: TestClient, email: str, password: str = TEST_PASSWORD):
    return client.post("/api/auth/login", json={"email": email, "password": password})


def test_successful_login_for_each_role_and_me(
    auth_env: tuple[TestClient, Session, dict[str, User]],
) -> None:
    client, db, users = auth_env

    for role_key in ("student", "faculty", "admin", "super_admin"):
        target = users[role_key]
        resp = _login(client, target.email)
        assert resp.status_code == 200
        body = resp.json()

        assert "refresh_token" not in body
        assert "password_hash" not in body["user"]
        assert body["token_type"] == "bearer"
        assert body["user"]["email"] == target.email
        assert body["user"]["role"] == target.role.value

        # Refresh token cookie must be httpOnly and scoped to /api/auth.
        set_cookie = resp.headers.get("set-cookie", "")
        assert "refresh_token=" in set_cookie
        assert "HttpOnly" in set_cookie
        assert "Path=/api/auth" in set_cookie

        me_resp = client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {body['access_token']}"},
        )
        assert me_resp.status_code == 200
        assert me_resp.json()["id"] == target.id

        db.refresh(target)
        assert target.last_login_at is not None

        # Verify login_history recorded success.
        hist_resp = client.get(
            "/api/auth/login-history",
            headers={"Authorization": f"Bearer {body['access_token']}"},
        )
        assert hist_resp.status_code == 200
        assert len(hist_resp.json()) >= 1
        assert hist_resp.json()[0]["success"] is True


def test_wrong_password_and_account_state_checks(
    auth_env: tuple[TestClient, Session, dict[str, User]],
) -> None:
    client, db, users = auth_env

    bad_pw = _login(client, users["student"].email, "WrongPassword99")
    assert bad_pw.status_code == 401
    assert bad_pw.json()["detail"] == "Invalid email or password."

    unknown_email = _login(client, "doesnotexist@demo-it.edu", "WrongPassword99")
    assert unknown_email.status_code == 401
    assert unknown_email.json()["detail"] == "Invalid email or password."

    unverified = _login(client, users["unverified"].email)
    assert unverified.status_code == 403
    assert "pending_verification" in unverified.json()["detail"]

    pending = _login(client, users["pending_approval"].email)
    assert pending.status_code == 403
    assert "pending_approval" in pending.json()["detail"]

    suspended = _login(client, users["suspended"].email)
    assert suspended.status_code == 403
    assert "suspended" in suspended.json()["detail"].lower()

    history_rows = db.scalars(select(LoginHistory)).all()
    assert len(history_rows) == 5
    assert all(row.success is False for row in history_rows)


def test_refresh_rotation_and_reuse_detection_revokes_all_tokens(
    auth_env: tuple[TestClient, Session, dict[str, User]],
) -> None:
    client, db, users = auth_env

    login_resp = _login(client, users["student"].email)
    assert login_resp.status_code == 200
    old_cookie = client.cookies.get("refresh_token")
    assert old_cookie is not None

    # First refresh rotates old cookie to a new refresh token.
    refresh_resp = client.post("/api/auth/refresh")
    assert refresh_resp.status_code == 200
    new_cookie = client.cookies.get("refresh_token")
    assert new_cookie is not None
    assert new_cookie != old_cookie

    old_row = db.scalar(
        select(RefreshToken).where(RefreshToken.token_hash == hash_token(old_cookie))
    )
    assert old_row is not None
    assert old_row.revoked_at is not None

    # Replay the already-revoked old refresh cookie -> triggers reuse detection.
    client.cookies.clear()
    client.cookies.set(
        "refresh_token",
        old_cookie,
        domain="testserver.local",
        path="/api/auth",
    )
    reuse_resp = client.post("/api/auth/refresh")
    assert reuse_resp.status_code == 401

    # Confirm the newer rotated refresh token was also revoked.
    db.expire_all()
    active_tokens = db.scalars(
        select(RefreshToken).where(
            RefreshToken.user_id == users["student"].id,
            RefreshToken.revoked_at.is_(None),
        )
    ).all()
    assert len(active_tokens) == 0

    # Verify reuse detection audit entry exists.
    reuse_audit = db.scalar(
        select(AuditLog).where(AuditLog.action == "auth.refresh_reuse_detected")
    )
    assert reuse_audit is not None


def test_logout_revokes_token_and_change_password_revokes_sessions(
    auth_env: tuple[TestClient, Session, dict[str, User]],
) -> None:
    client, db, users = auth_env

    login_resp = _login(client, users["faculty"].email)
    assert login_resp.status_code == 200
    access_token = login_resp.json()["access_token"]
    refresh_cookie = client.cookies.get("refresh_token")
    assert refresh_cookie is not None

    logout_resp = client.post("/api/auth/logout")
    assert logout_resp.status_code == 200

    # Replaying revoked cookie after logout fails.
    client.cookies.clear()
    client.cookies.set(
        "refresh_token",
        refresh_cookie,
        domain="testserver.local",
        path="/api/auth",
    )
    after_logout = client.post("/api/auth/refresh")
    assert after_logout.status_code == 401
    client.cookies.clear()

    # Log back in, change password, and verify refresh session is revoked.
    login_resp_2 = _login(client, users["faculty"].email)
    assert login_resp_2.status_code == 200
    access_token = login_resp_2.json()["access_token"]
    active_cookie = client.cookies.get("refresh_token")
    assert active_cookie is not None

    pw_resp = client.post(
        "/api/auth/change-password",
        headers={"Authorization": f"Bearer {access_token}"},
        json={
            "current_password": TEST_PASSWORD,
            "new_password": "NewCampusPassword2",
            "confirm_new_password": "NewCampusPassword2",
        },
    )
    assert pw_resp.status_code == 200

    db.expire_all()
    remaining = db.scalars(
        select(RefreshToken).where(
            RefreshToken.user_id == users["faculty"].id,
            RefreshToken.revoked_at.is_(None),
        )
    ).all()
    assert len(remaining) == 0
    assert _login(client, users["faculty"].email, "NewCampusPassword2").status_code == 200


def test_rbac_routes_expired_tampered_tokens_and_suspended_db_check(
    auth_env: tuple[TestClient, Session, dict[str, User]],
) -> None:
    client, db, users = auth_env

    student_token = _login(client, users["student"].email).json()["access_token"]
    admin_token = _login(client, users["admin"].email).json()["access_token"]
    super_token = _login(client, users["super_admin"].email).json()["access_token"]

    # Default development app keeps /api/_test/* disabled unless ENABLE_TEST_ROUTES=true.
    assert (
        client.get(
            "/api/_test/student-only",
            headers={"Authorization": f"Bearer {student_token}"},
        ).status_code
        == 404
    )

    test_routes_app = create_app(Settings(ENV="development", ENABLE_TEST_ROUTES=True))

    def _override_get_db() -> Generator[Session, None, None]:
        try:
            yield db
        finally:
            pass

    test_routes_app.dependency_overrides[get_db] = _override_get_db
    test_client = TestClient(test_routes_app)

    # Student allowed on student-only, forbidden on admin-only when test routes are enabled.
    assert (
        test_client.get(
            "/api/_test/student-only",
            headers={"Authorization": f"Bearer {student_token}"},
        ).status_code
        == 200
    )
    assert (
        test_client.get(
            "/api/_test/admin-only",
            headers={"Authorization": f"Bearer {student_token}"},
        ).status_code
        == 403
    )

    # Admin allowed on admin-only, forbidden on super-admin-only.
    assert (
        test_client.get(
            "/api/_test/admin-only",
            headers={"Authorization": f"Bearer {admin_token}"},
        ).status_code
        == 200
    )
    assert (
        test_client.get(
            "/api/_test/super-admin-only",
            headers={"Authorization": f"Bearer {admin_token}"},
        ).status_code
        == 403
    )

    # Super admin allowed on super-admin-only with institution_id None.
    sa_resp = test_client.get(
        "/api/_test/super-admin-only",
        headers={"Authorization": f"Bearer {super_token}"},
    )
    assert sa_resp.status_code == 200
    assert sa_resp.json()["institution_id"] is None

    # Expired token rejected with 401.
    expired_token = create_access_token(
        user_id=users["student"].id,
        role=UserRole.STUDENT.value,
        institution_id=users["student"].institution_id,
        expires_minutes=-5,
    )
    assert (
        client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {expired_token}"},
        ).status_code
        == 401
    )

    # Tampered token rejected with 401.
    assert (
        client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {student_token}tampered"},
        ).status_code
        == 401
    )

    # Token with wrong type claim rejected with 401.
    bad_type_token = jwt.encode(
        {
            "sub": users["student"].id,
            "role": "student",
            "institution_id": users["student"].institution_id,
            "type": "refresh",
            "exp": int((datetime.now(timezone.utc) + timedelta(minutes=10)).timestamp()),
        },
        _get_jwt_signing_key(),
        algorithm=JWT_ALGORITHM,
    )
    assert (
        client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {bad_type_token}"},
        ).status_code
        == 401
    )

    # User suspended in DB after token issuance is immediately rejected.
    users["student"].status = AccountStatus.SUSPENDED
    db.commit()
    assert (
        client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {student_token}"},
        ).status_code
        == 401
    )

    # Cross-institution helper returns 404 (not 403).
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as exc_info:
        require_institution_record(
            DummyRecord(institution_id="other-inst"),
            institution_scope=users["admin"].institution_id,
        )
    assert exc_info.value.status_code == 404


def test_login_lockout_after_repeated_failures_and_prod_secret_check(
    auth_env: tuple[TestClient, Session, dict[str, User]],
) -> None:
    client, _, users = auth_env

    for _ in range(5):
        resp = _login(client, users["student"].email, "WrongPassword99")
        assert resp.status_code == 401

    locked_resp = _login(client, users["student"].email, TEST_PASSWORD)
    assert locked_resp.status_code == 429

    # Production startup check rejects missing or placeholder SECRET_KEY.
    with pytest.raises(RuntimeError):
        validate_runtime_security(Settings(ENV="production", SECRET_KEY=""))
    with pytest.raises(RuntimeError):
        validate_runtime_security(
            Settings(ENV="production", SECRET_KEY=PLACEHOLDER_SECRET_KEY)
        )
    validate_runtime_security(
        Settings(ENV="production", SECRET_KEY="a-very-strong-production-secret-key")
    )
