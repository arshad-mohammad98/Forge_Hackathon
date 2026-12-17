"""Regression tests for PostgreSQL compatibility, readiness checks, storage paths, and auth onboarding."""

from __future__ import annotations

from collections.abc import Generator
from datetime import datetime, timedelta, timezone
import logging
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


def test_supabase_ssl_normalization_and_brevo_https_email(
    caplog: pytest.LogCaptureFixture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Supabase URIs enforce SSL defaults and Brevo HTTPS mailer delivers safely without leaking secrets."""
    import json
    import httpx

    from app.services.email_service import BrevoEmailService, get_email_service

    supabase_uri = "postgresql://postgres.proj:secret@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
    assert (
        normalize_database_url(supabase_uri)
        == "postgresql+psycopg://postgres.proj:secret@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require"
    )
    assert (
        normalize_database_url(supabase_uri + "?sslmode=verify-full")
        == "postgresql+psycopg://postgres.proj:secret@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=verify-full"
    )
    prod_settings = Settings(
        ENV="production",
        DATABASE_URL="postgresql://u:p@db.example.com:5432/app",
        SECRET_KEY="super-secret-prod-key",
    )
    assert (
        prod_settings.normalized_database_url
        == "postgresql+psycopg://u:p@db.example.com:5432/app?sslmode=require"
    )

    sent_requests: list[tuple[str, dict[str, str], dict[str, object]]] = []

    def _ok_handler(request: httpx.Request) -> httpx.Response:
        sent_requests.append(
            (
                str(request.url),
                dict(request.headers),
                json.loads(request.content.decode("utf-8")),
            )
        )
        return httpx.Response(201, json={"messageId": "<ok@brevo>"})

    mailer = BrevoEmailService(
        frontend_base_url="https://campusguard.example.test",
        api_key="xkeysib-secret-test-value",
        sender_email="noreply@campusguard.example.test",
        sender_name="CampusGuard",
        transport=httpx.MockTransport(_ok_handler),
    )
    mailer.send_verification_email("student@demo-it.edu", "tok_verify_secret_999")
    assert len(sent_requests) == 1
    req_url, req_headers, req_body = sent_requests[0]
    assert req_url == "https://api.brevo.com/v3/smtp/email"
    assert req_headers["api-key"] == "xkeysib-secret-test-value"
    assert "https://campusguard.example.test/verify-email?token=tok_verify_secret_999" in str(
        req_body["textContent"]
    )

    # Delivery failure logs only domain & status without leaking key, token, or PII.
    caplog.clear()
    failing_mailer = BrevoEmailService(
        frontend_base_url="https://campusguard.example.test",
        api_key="xkeysib-secret-test-value",
        sender_email="noreply@campusguard.example.test",
        transport=httpx.MockTransport(lambda _r: httpx.Response(401, text="bad key xkeysib")),
    )
    with caplog.at_level(logging.WARNING):
        failing_mailer.send_verification_email("student@demo-it.edu", "tok_secret_never_log")
    assert "xkeysib-secret-test-value" not in caplog.text
    assert "tok_secret_never_log" not in caplog.text
    assert "student@demo-it.edu" not in caplog.text
    assert "demo-it.edu" in caplog.text

    monkeypatch.setattr(settings, "ENV", "production")
    monkeypatch.setattr(settings, "EMAIL_BACKEND", "brevo")
    monkeypatch.setattr(settings, "BREVO_API_KEY", "xkeysib-secret-test-value")
    monkeypatch.setattr(settings, "BREVO_SENDER_EMAIL", "noreply@campusguard.example.test")
    assert isinstance(get_email_service(), BrevoEmailService)


def test_private_supabase_storage_upload_download_scoping_and_cleanup(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Private Supabase Storage uploads, streams privately under RBAC, and blocks cross-tenant access."""
    import httpx
    from app.models import Department
    from app.services import storage_service

    db = _isolated_session()
    seed_institutions_only(db)
    dit = db.scalar(select(Institution).where(Institution.code == "DIT"))
    su = db.scalar(select(Institution).where(Institution.code == "SU"))
    assert dit is not None and su is not None
    dit_dept = db.scalar(select(Department).where(Department.institution_id == dit.id))
    assert dit_dept is not None

    pw_hash = hash_password("StrongTestPass1")
    dit_student = User(
        institution_id=dit.id,
        department_id=dit_dept.id,
        role=UserRole.STUDENT,
        status=AccountStatus.ACTIVE,
        full_name="DIT Reporter",
        email="reporter@demo-it.edu",
        password_hash=pw_hash,
        email_verified=True,
    )
    su_admin = User(
        institution_id=su.id,
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        full_name="SU Admin",
        email="admin@sample-uni.edu",
        password_hash=pw_hash,
        email_verified=True,
    )
    db.add_all([dit_student, su_admin])
    db.commit()

    stored_objects: dict[str, tuple[bytes, str]] = {}
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32

    def _storage_handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["authorization"] == "Bearer sb-service-secret"
        path = request.url.path
        if request.method == "POST" and "/storage/v1/object/incident-attachments/" in path:
            key = path.split("/storage/v1/object/incident-attachments/", 1)[1]
            stored_objects[key] = (request.content, request.headers.get("content-type", "application/octet-stream"))
            return httpx.Response(200, json={"Key": f"incident-attachments/{key}"})
        if request.method == "GET" and "/storage/v1/object/authenticated/incident-attachments/" in path:
            key = path.split("/storage/v1/object/authenticated/incident-attachments/", 1)[1]
            if key not in stored_objects:
                return httpx.Response(404, json={"error": "not_found"})
            content, ctype = stored_objects[key]
            return httpx.Response(200, content=content, headers={"Content-Type": ctype})
        if request.method == "DELETE" and "/storage/v1/object/incident-attachments/" in path:
            key = path.split("/storage/v1/object/incident-attachments/", 1)[1]
            stored_objects.pop(key, None)
            return httpx.Response(200, json={})
        return httpx.Response(400)

    fake_storage = storage_service.SupabasePrivateStorage(
        supabase_url="https://demo-proj.supabase.co",
        service_role_key="sb-service-secret",
        bucket="incident-attachments",
        transport=httpx.MockTransport(_storage_handler),
    )
    monkeypatch.setattr(storage_service, "get_attachment_storage", lambda *_a, **_kw: fake_storage)
    from app.services import file_service, incident_service
    monkeypatch.setattr(file_service, "get_attachment_storage", lambda *_a, **_kw: fake_storage)
    monkeypatch.setattr(incident_service, "get_attachment_storage", lambda *_a, **_kw: fake_storage)

    rate_limiter.reset()
    app_instance = create_app(Settings(ENV="development"))

    def _override_db() -> Generator[Session, None, None]:
        yield db

    app_instance.dependency_overrides[get_db] = _override_db
    client = TestClient(app_instance)

    from app.core.security import create_access_token

    student_token = create_access_token(
        user_id=dit_student.id, role=dit_student.role.value, institution_id=dit.id
    )
    su_admin_token = create_access_token(
        user_id=su_admin.id, role=su_admin.role.value, institution_id=su.id
    )

    create_resp = client.post(
        "/api/incidents",
        headers={"Authorization": f"Bearer {student_token}"},
        data={"type": "phishing", "description": "Suspicious screenshot uploaded via private bucket."},
        files=[("files", ("evidence.png", png_bytes, "image/png"))],
    )
    assert create_resp.status_code == 201, create_resp.text
    assert len(stored_objects) == 1
    obj_key = next(iter(stored_objects))
    assert obj_key.startswith(f"incidents/{dit.id}/")

    detail = client.get(
        f"/api/incidents/{create_resp.json()['id']}",
        headers={"Authorization": f"Bearer {student_token}"},
    )
    assert detail.status_code == 200
    att_id = detail.json()["attachments"][0]["id"]

    # Authorized student downloads attachment privately via authenticated proxy endpoint.
    dl_ok = client.get(
        f"/api/incidents/{create_resp.json()['id']}/attachments/{att_id}",
        headers={"Authorization": f"Bearer {student_token}"},
    )
    assert dl_ok.status_code == 200
    assert dl_ok.content == png_bytes
    assert dl_ok.headers["cache-control"] == "private, no-store"
    assert dl_ok.headers["x-content-type-options"] == "nosniff"

    # Cross-institution admin receives 404 without hitting Supabase Storage.
    dl_cross = client.get(
        f"/api/incidents/{create_resp.json()['id']}/attachments/{att_id}",
        headers={"Authorization": f"Bearer {su_admin_token}"},
    )
    assert dl_cross.status_code == 404

    db.close()


def test_missing_ml_artifacts_report_honest_degraded_mode_and_provision_sha256(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Missing ML artifacts never pretend models are active, and SHA-256 verification blocks tampering."""
    import hashlib
    import httpx
    from app.services import analysis_service, scan_service
    from scripts.provision_ml_models import provision_models

    empty_models = tmp_path / "empty_models"
    empty_models.mkdir()
    monkeypatch.setattr(settings, "ML_MODELS_DIR", str(empty_models))
    analysis_service.clear_model_cache()

    info = scan_service.get_model_info(empty_models)
    assert info.degraded_mode is True
    assert info.data_source == "rules-only"
    assert info.model_version == "rules-only"
    assert info.models_loaded == {"url_classifier": False, "message_classifier": False}
    assert info.degraded_reason and "rules-only fallback" in info.degraded_reason

    bad_payload = b"untrusted-artifact-bytes"
    expected_sha = hashlib.sha256(b"trusted-url-model").hexdigest()
    monkeypatch.setenv("ML_URL_MODEL_URL", "https://models.example.test/url_model.joblib")
    monkeypatch.setenv("ML_URL_MODEL_SHA256", expected_sha)
    monkeypatch.delenv("ML_MESSAGE_MODEL_URL", raising=False)
    monkeypatch.delenv("ML_METRICS_URL", raising=False)

    with pytest.raises(ValueError, match="SHA-256 mismatch"):
        provision_models(
            models_dir=empty_models,
            transport=httpx.MockTransport(lambda _r: httpx.Response(200, content=bad_payload)),
        )
    assert not (empty_models / "url_model.joblib").exists()

    # Corrupt/unreadable .joblib artifact must fail cleanly to rules-only without crashing.
    (empty_models / "url_model.joblib").write_bytes(b"corrupt-pickle-header")
    analysis_service.clear_model_cache()
    corrupt_info = scan_service.get_model_info(empty_models)
    assert corrupt_info.degraded_mode is True
    assert corrupt_info.models_loaded == {"url_classifier": False, "message_classifier": False}
    degraded_scan = analysis_service.analyze_content("Verify password http://evil.example.test", "", models_dir=empty_models)
    assert degraded_scan.model_version == "rules-only"
    analysis_service.clear_model_cache()

