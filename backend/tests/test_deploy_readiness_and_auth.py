"""Regression tests for PostgreSQL compatibility, readiness checks, storage paths, and auth onboarding."""

from __future__ import annotations

from collections.abc import Generator
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool
from sqlalchemy.schema import CreateTable

from app.core.config import (
    PLACEHOLDER_SEED_PASSWORD,
    Settings,
    normalize_database_url,
    settings,
)
from app.core.database import Base, get_db
from app.core.rate_limit import login_attempt_limiter, rate_limiter
from app.core.security import hash_password
from app.main import create_app
from app.models import AccountStatus, EmailVerificationToken, Institution, User, UserRole
from app.services.analysis_service import get_models_dir
from app.services.email_service import (
    ConsoleEmailService,
    NoopEmailService,
    get_email_service,
)
from app.services.file_service import get_uploads_root
from scripts.seed_dev import seed_dev_data, seed_institutions_only


def _isolated_session() -> Session:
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
    return TestingSession()


def test_postgres_url_normalization_and_ddl_compilation() -> None:
    """DATABASE_URL normalizes Railway schemes and all ORM models compile under PostgreSQL DDL."""
    assert (
        normalize_database_url("postgres://u:p@host:5432/appdb")
        == "postgresql+psycopg://u:p@host:5432/appdb"
    )
    assert (
        normalize_database_url("postgresql://u:p@host:5432/appdb")
        == "postgresql+psycopg://u:p@host:5432/appdb"
    )
    assert (
        normalize_database_url("postgresql+psycopg://u:p@host:5432/appdb")
        == "postgresql+psycopg://u:p@host:5432/appdb"
    )
    assert (
        normalize_database_url("sqlite:///./cyber_platform.db")
        == "sqlite:///./cyber_platform.db"
    )

    pg_dialect = postgresql.dialect()
    for table in Base.metadata.sorted_tables:
        ddl_sql = str(CreateTable(table).compile(dialect=pg_dialect))
        assert table.name in ddl_sql


def test_readiness_endpoint_reports_db_schema_and_handles_unmigrated_db() -> None:
    """GET /api/ready verifies DB connectivity, seeded institutions, and safe 503 failure."""
    db = _isolated_session()
    seed_institutions_only(db)

    app_instance = create_app(Settings(ENV="development"))

    def _override_db() -> Generator[Session, None, None]:
        yield db

    app_instance.dependency_overrides[get_db] = _override_db
    client = TestClient(app_instance)

    ready_resp = client.get("/api/ready")
    assert ready_resp.status_code == 200
    body = ready_resp.json()
    assert body["status"] == "ready"
    assert body["database"] == "ok"
    assert body["active_institutions"] == 2
    assert body["ml_models"] in {"loaded", "rules_fallback"}
    assert "DATABASE_URL" not in str(body)

    # Simulate an unmigrated database missing the institutions table.
    empty_engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    EmptySession = sessionmaker(bind=empty_engine)
    empty_db = EmptySession()

    def _override_empty_db() -> Generator[Session, None, None]:
        yield empty_db

    app_instance.dependency_overrides[get_db] = _override_empty_db
    unready_resp = client.get("/api/ready")
    assert unready_resp.status_code == 503
    assert unready_resp.json()["status"] == "not_ready"
    assert unready_resp.json()["database"] == "unavailable"

    empty_db.close()
    db.close()


def test_production_blocks_console_email_and_config_paths_override(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """Production never returns ConsoleEmailService; UPLOAD_DIR and ML_MODELS_DIR override defaults."""
    monkeypatch.setattr(settings, "ENV", "production")
    monkeypatch.setattr(settings, "EMAIL_BACKEND", "console")
    mailer = get_email_service()
    assert isinstance(mailer, NoopEmailService)
    assert not isinstance(mailer, ConsoleEmailService)

    custom_uploads = tmp_path / "persisted_uploads"
    custom_models = tmp_path / "persisted_models"
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(custom_uploads))
    monkeypatch.setattr(settings, "ML_MODELS_DIR", str(custom_models))
    assert get_uploads_root() == custom_uploads.resolve()
    assert get_models_dir() == custom_models.resolve()


def test_seed_institutions_only_and_production_placeholder_guard(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """--institutions-only creates institutions without passworded accounts; prod rejects placeholder seed."""
    db = _isolated_session()
    res1 = seed_institutions_only(db)
    assert res1.institutions_created == 2
    assert res1.users_created == 0
    assert len(db.scalars(select(User)).all()) == 0

    res2 = seed_institutions_only(db)
    assert res2.institutions_created == 0
    assert res2.departments_created == 0

    monkeypatch.setattr(settings, "ENV", "production")
    with pytest.raises(ValueError, match="placeholder"):
        seed_dev_data(db, PLACEHOLDER_SEED_PASSWORD)

    db.close()


def test_registration_response_never_leaks_token_and_expired_link_can_resend() -> None:
    """Registration never leaks verification tokens and expired tokens can be refreshed via resend."""
    db = _isolated_session()
    seed_institutions_only(db)
    dit = db.scalar(select(Institution).where(Institution.code == "DIT"))
    assert dit is not None

    from app.models import Department

    dept = db.scalar(select(Department).where(Department.institution_id == dit.id))
    assert dept is not None

    captured_tokens: list[tuple[str, str]] = []

    class CaptureMailer:
        def send_verification_email(self, recipient_email: str, raw_token: str) -> None:
            captured_tokens.append((recipient_email, raw_token))

        def send_account_status_email(
            self,
            recipient_email: str,
            *,
            full_name: str,
            approved: bool,
            reason: str | None = None,
        ) -> None:
            pass

    from app.services.email_service import get_email_service as dep_email

    rate_limiter.reset()
    login_attempt_limiter.reset()

    app_instance = create_app(Settings(ENV="development"))

    def _override_db() -> Generator[Session, None, None]:
        yield db

    app_instance.dependency_overrides[get_db] = _override_db
    app_instance.dependency_overrides[dep_email] = lambda: CaptureMailer()
    client = TestClient(app_instance)

    reg_resp = client.post(
        "/api/auth/register/student",
        json={
            "full_name": "Regression Student",
            "email": "reg.student@demo-it.edu",
            "password": "StrongPassword123",
            "confirm_password": "StrongPassword123",
            "institution_id": dit.id,
            "department_id": dept.id,
            "enrollment_number": "DIT-REG-900",
            "course": "B.Tech CS",
            "current_year": "2nd Year",
            "semester": "Semester 4",
            "terms_accepted": True,
        },
    )
    assert reg_resp.status_code == 201
    assert captured_tokens and len(captured_tokens) == 1
    first_email, first_token = captured_tokens[0]
    assert first_email == "reg.student@demo-it.edu"
    # Raw verification token must never appear in the HTTP response body.
    assert first_token not in reg_resp.text

    # Force expiry of first token to simulate opening an expired link.
    token_row = db.scalar(select(EmailVerificationToken))
    assert token_row is not None
    token_row.expires_at = datetime.now(timezone.utc) - timedelta(hours=1)
    db.commit()

    expired_resp = client.post("/api/auth/verify-email", json={"token": first_token})
    assert expired_resp.status_code == 400

    # User triggers resend from /verify-email and verifies with fresh token.
    resend_resp = client.post(
        "/api/auth/resend-verification",
        json={"email": "reg.student@demo-it.edu"},
    )
    assert resend_resp.status_code == 200
    assert len(captured_tokens) == 2
    _, fresh_token = captured_tokens[1]
    assert fresh_token not in resend_resp.text

    verify_ok = client.post("/api/auth/verify-email", json={"token": fresh_token})
    assert verify_ok.status_code == 200
    assert verify_ok.json()["status"] == "active"

    # Student can now log in successfully.
    login_resp = client.post(
        "/api/auth/login",
        json={"email": "reg.student@demo-it.edu", "password": "StrongPassword123"},
    )
    assert login_resp.status_code == 200
    assert login_resp.json()["user"]["role"] == "student"

    db.close()
