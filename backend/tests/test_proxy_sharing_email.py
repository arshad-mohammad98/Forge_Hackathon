"""Tests for tunnel proxy readiness, CORS parsing, Secure cookies, SMTP, share safety, and IP isolation."""

from __future__ import annotations

from contextlib import contextmanager
from collections.abc import Generator
import logging
import smtplib
from email.message import EmailMessage

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from app.core.config import (
    PLACEHOLDER_SEED_PASSWORD,
    Settings,
    parse_cors_origins,
    validate_runtime_security,
)
from app.core.database import Base, get_db
from app.core.rate_limit import login_attempt_limiter, rate_limiter
from app.core.security import hash_password
from app.main import create_app
from app.models import (
    AccountStatus,
    Department,
    Institution,
    LoginHistory,
    User,
    UserRole,
)
from app.services.email_service import ConsoleEmailService, SMTPEmailService


@contextmanager
def _build_inmemory_db() -> Generator[Session, None, None]:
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
    try:
        yield db
    finally:
        db.close()
        engine.dispose()


def test_cors_env_parsing_and_wildcard_rejection() -> None:
    """CORS_ORIGINS parses comma lists cleanly and forbids '*' with credentials."""
    assert parse_cors_origins("http://localhost:3000") == ["http://localhost:3000"]
    assert parse_cors_origins(
        " https://tunnel-a.example.test/ , http://localhost:3000 , https://tunnel-a.example.test "
    ) == ["https://tunnel-a.example.test", "http://localhost:3000"]
    assert parse_cors_origins("   ") == []

    with pytest.raises(ValueError, match=r"\*"):
        parse_cors_origins("http://localhost:3000, *")

    cors_app = create_app(Settings(CORS_ORIGINS="https://share.example.test"))
    client = TestClient(cors_app)
    allowed_resp = client.get(
        "/api/health",
        headers={"Origin": "https://share.example.test"},
    )
    assert allowed_resp.status_code == 200
    assert allowed_resp.headers.get("access-control-allow-origin") == "https://share.example.test"
    assert allowed_resp.headers.get("access-control-allow-credentials") == "true"

    disallowed_resp = client.get(
        "/api/health",
        headers={"Origin": "https://other.example.test"},
    )
    assert disallowed_resp.headers.get("access-control-allow-origin") is None


def test_frontend_base_url_used_in_console_and_smtp_links(
    capsys: pytest.CaptureFixture[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """FRONTEND_BASE_URL drives both verification and approval links without leaking secrets."""
    tunnel_url = "https://campus-demo.example.test"

    console_mailer = ConsoleEmailService(frontend_base_url=tunnel_url, app_env="development")
    console_mailer.send_verification_email("student@demo-it.edu", "tok_abc_123")
    console_mailer.send_account_status_email(
        "faculty@demo-it.edu",
        full_name="Dr. Rao",
        approved=True,
    )
    captured = capsys.readouterr().out
    assert f"{tunnel_url}/verify-email?token=tok_abc_123" in captured
    assert f"{tunnel_url}/login" in captured

    sent_messages: list[EmailMessage] = []
    smtp_events: list[str] = []

    class FakeSMTP:
        def __init__(self, host: str, port: int, timeout: float = 15.0) -> None:
            smtp_events.append(f"init:{host}:{port}:{timeout}")

        def __enter__(self) -> "FakeSMTP":
            return self

        def __exit__(self, *_args: object) -> None:
            return None

        def ehlo(self) -> None:
            smtp_events.append("ehlo")

        def starttls(self, context: object = None) -> None:
            smtp_events.append("starttls")

        def login(self, user: str, password: str) -> None:
            smtp_events.append(f"login:{user}")

        def send_message(self, msg: EmailMessage) -> None:
            sent_messages.append(msg)

    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)

    smtp_mailer = SMTPEmailService(
        frontend_base_url=tunnel_url,
        host="smtp.example.test",
        port=587,
        user="mailer@example.test",
        password="super-secret-smtp-password",
        from_address="noreply@example.test",
        starttls=True,
    )
    smtp_mailer.send_verification_email("student@demo-it.edu", "raw_verif_tok")
    smtp_mailer.send_account_status_email(
        "faculty@demo-it.edu",
        full_name="Dr. Rao",
        approved=True,
    )

    assert len(sent_messages) == 2
    verify_body = sent_messages[0].get_content()
    approval_body = sent_messages[1].get_content()
    assert f"{tunnel_url}/verify-email?token=raw_verif_tok" in verify_body
    assert f"{tunnel_url}/login" in approval_body
    assert sent_messages[0]["From"] == "noreply@example.test"
    assert sent_messages[0]["To"] == "student@demo-it.edu"
    assert "starttls" in smtp_events
    assert "login:mailer@example.test" in smtp_events


def test_smtp_failure_logs_only_domain_and_never_logs_secret(
    caplog: pytest.LogCaptureFixture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """SMTP delivery failure logs only exception class & recipient domain cleanly."""

    class FailingSMTP:
        def __init__(self, host: str, port: int, timeout: float = 15.0) -> None:
            pass

        def __enter__(self) -> "FailingSMTP":
            return self

        def __exit__(self, *_args: object) -> None:
            return None

        def ehlo(self) -> None:
            pass

        def starttls(self, context: object = None) -> None:
            pass

        def login(self, user: str, password: str) -> None:
            raise smtplib.SMTPAuthenticationError(535, b"Bad credentials")

        def send_message(self, msg: EmailMessage) -> None:
            pass

    monkeypatch.setattr(smtplib, "SMTP", FailingSMTP)

    smtp_mailer = SMTPEmailService(
        frontend_base_url="https://campus-demo.example.test",
        host="smtp.example.test",
        port=587,
        user="mailer@example.test",
        password="DO_NOT_LOG_THIS_PASSWORD",
        from_address="noreply@example.test",
        starttls=True,
    )

    with caplog.at_level(logging.WARNING):
        smtp_mailer.send_verification_email("alice@demo-it.edu", "DO_NOT_LOG_THIS_TOKEN")

    joined = caplog.text
    assert "demo-it.edu" in joined
    assert "SMTPAuthenticationError" in joined
    assert "DO_NOT_LOG_THIS_PASSWORD" not in joined
    assert "DO_NOT_LOG_THIS_TOKEN" not in joined
    assert "alice@" not in joined


def test_cookie_secure_flag_and_share_mode_guards(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """COOKIE_SECURE drives Secure attribute on refresh cookie; SHARE_MODE hides docs & warns on placeholder seed."""
    from app.core.config import settings as live_settings

    with _build_inmemory_db() as db:
        inst = Institution(
            name="Demo Institute of Technology",
            code="DIT",
            email_domain="demo-it.edu",
            is_active=True,
        )
        db.add(inst)
        db.flush()
        student = User(
            institution_id=inst.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name="Cookie Tester",
            email="cookie@demo-it.edu",
            password_hash=hash_password("SecureTestPass1"),
            email_verified=True,
        )
        db.add(student)
        db.commit()

        rate_limiter.reset()
        login_attempt_limiter.reset()

        app_instance = create_app(Settings(ENV="development", SHARE_MODE=True))

        def _override_db() -> Generator[Session, None, None]:
            yield db

        app_instance.dependency_overrides[get_db] = _override_db
        with TestClient(app_instance) as client:
            # SHARE_MODE=true disables OpenAPI/Swagger endpoints and /api/_test routes.
            assert client.get("/docs").status_code == 404
            assert client.get("/redoc").status_code == 404
            assert client.get("/openapi.json").status_code == 404
            assert client.get("/api/_test/student-only").status_code == 404

            # When COOKIE_SECURE=True, Set-Cookie contains Secure; HttpOnly; Path=/api/auth; SameSite=lax
            monkeypatch.setattr(live_settings, "COOKIE_SECURE", True)
            login_resp = client.post(
                "/api/auth/login",
                json={"email": "cookie@demo-it.edu", "password": "SecureTestPass1"},
            )
            assert login_resp.status_code == 200
            cookie_header = "; ".join(login_resp.headers.get_list("set-cookie"))
            assert "HttpOnly" in cookie_header
            assert "Path=/api/auth" in cookie_header
            assert "samesite=lax" in cookie_header.lower()
            assert "Secure" in cookie_header

            # Logout also emits Secure on cookie deletion when COOKIE_SECURE=True.
            logout_resp = client.post("/api/auth/logout")
            assert logout_resp.status_code == 200
            logout_cookie = "; ".join(logout_resp.headers.get_list("set-cookie"))
            assert "Secure" in logout_cookie

            # When COOKIE_SECURE=False, Set-Cookie omits Secure.
            monkeypatch.setattr(live_settings, "COOKIE_SECURE", False)
            http_login_resp = client.post(
                "/api/auth/login",
                json={"email": "cookie@demo-it.edu", "password": "SecureTestPass1"},
            )
            assert http_login_resp.status_code == 200
            http_cookie = "; ".join(http_login_resp.headers.get_list("set-cookie"))
            assert "HttpOnly" in http_cookie
            assert "Secure" not in http_cookie

            # Startup warning emitted if SHARE_MODE=true and SEED_DEFAULT_PASSWORD is placeholder.
            with pytest.warns(UserWarning, match="SEED_DEFAULT_PASSWORD"):
                validate_runtime_security(
                    Settings(SHARE_MODE=True, SEED_DEFAULT_PASSWORD=PLACEHOLDER_SEED_PASSWORD)
                )


def test_proxy_headers_client_ip_isolation_across_users() -> None:
    """Trusted 127.0.0.1 proxy headers preserve real IPs so one user's lockout never locks out another."""
    with _build_inmemory_db() as db:
        inst = Institution(
            name="Demo Institute of Technology",
            code="DIT",
            email_domain="demo-it.edu",
            is_active=True,
        )
        dept = Department(institution_id=inst.id, name="Computer Science")
        db.add(inst)
        db.flush()
        dept.institution_id = inst.id
        db.add(dept)

        pw_hash = hash_password("TeammatePass123")
        user_a = User(
            institution_id=inst.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name="Student One",
            email="user1@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        )
        user_b = User(
            institution_id=inst.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name="Student Two",
            email="user2@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        )
        db.add_all([user_a, user_b])
        db.commit()

        rate_limiter.reset()
        login_attempt_limiter.reset()

        base_app = create_app(Settings(ENV="development"))

        def _override_db() -> Generator[Session, None, None]:
            yield db

        base_app.dependency_overrides[get_db] = _override_db
        # Wrap exactly like `uvicorn ... --proxy-headers --forwarded-allow-ips 127.0.0.1`.
        proxied_app = ProxyHeadersMiddleware(base_app, trusted_hosts=["127.0.0.1"])

        with (
            TestClient(proxied_app, client=("127.0.0.1", 50001)) as client_proxy,
            TestClient(proxied_app, client=("198.51.100.99", 50002)) as client_untrusted,
        ):
            # User A fails 5 logins from real IP 198.51.100.10 -> gets locked out (429).
            for _ in range(5):
                r = client_proxy.post(
                    "/api/auth/login",
                    json={"email": "user1@demo-it.edu", "password": "WrongPassword99"},
                    headers={"X-Forwarded-For": "198.51.100.10"},
                )
                assert r.status_code == 401

            locked_a = client_proxy.post(
                "/api/auth/login",
                json={"email": "user1@demo-it.edu", "password": "TeammatePass123"},
                headers={"X-Forwarded-For": "198.51.100.10"},
            )
            assert locked_a.status_code == 429

            # User B from a different network (203.0.113.20) logs in cleanly at the same time.
            ok_b = client_proxy.post(
                "/api/auth/login",
                json={"email": "user2@demo-it.edu", "password": "TeammatePass123"},
                headers={"X-Forwarded-For": "203.0.113.20"},
            )
            assert ok_b.status_code == 200

            # Untrusted peer cannot spoof X-Forwarded-For; recorded IP must remain 198.51.100.99.
            ok_untrusted = client_untrusted.post(
                "/api/auth/login",
                json={"email": "user2@demo-it.edu", "password": "TeammatePass123"},
                headers={"X-Forwarded-For": "10.9.8.7"},
            )
            assert ok_untrusted.status_code == 200

            ips_recorded = set(db.scalars(select(LoginHistory.ip_address)).all())
            assert "198.51.100.10" in ips_recorded
            assert "203.0.113.20" in ips_recorded
            assert "198.51.100.99" in ips_recorded
            assert "10.9.8.7" not in ips_recorded
            assert "127.0.0.1" not in ips_recorded
