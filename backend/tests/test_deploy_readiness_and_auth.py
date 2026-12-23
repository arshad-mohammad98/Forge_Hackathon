"""Regression tests for PostgreSQL compatibility, readiness checks, storage paths, and auth onboarding."""

from __future__ import annotations

from contextlib import contextmanager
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


@contextmanager
def _isolated_session() -> Generator[Session, None, None]:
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
    with _isolated_session() as db:
        seed_institutions_only(db)

        app_instance = create_app(Settings(ENV="development"))

        def _override_db() -> Generator[Session, None, None]:
            yield db

        app_instance.dependency_overrides[get_db] = _override_db
        with TestClient(app_instance) as client:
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

            try:
                app_instance.dependency_overrides[get_db] = _override_empty_db
                unready_resp = client.get("/api/ready")
                assert unready_resp.status_code == 503
                assert unready_resp.json()["status"] == "not_ready"
                assert unready_resp.json()["database"] == "unavailable"
            finally:
                empty_db.close()
                empty_engine.dispose()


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
    with _isolated_session() as db:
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


def test_registration_response_never_leaks_token_and_expired_link_can_resend() -> None:
    """Registration never leaks verification tokens and expired tokens can be refreshed via resend."""
    with _isolated_session() as db:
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
        with TestClient(app_instance) as client:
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

    with _isolated_session() as db:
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
        with TestClient(app_instance) as client:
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


def test_provision_ml_models_strict_host_no_redirect_sb_secret_and_require_models(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """ML provisioning checks exact Supabase hosts, handles sb_secret_ vs JWT, blocks redirects, and fails closed."""
    import hashlib
    import joblib
    import httpx
    from sklearn.feature_extraction.text import CountVectorizer
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import Pipeline
    from app.ml.features import FEATURE_NAMES, extract_feature_vector
    from scripts.provision_ml_models import provision_models

    # Build lightweight valid sklearn bundles purely in tmp_path
    src_dir = tmp_path / "src_bundles"
    src_dir.mkdir()
    vec0 = extract_feature_vector("https://portal.university.example.test/courses")
    vec1 = extract_feature_vector("http://192.0.2.10/login/verify")
    url_clf = LogisticRegression().fit([vec0, vec1], [0, 1])
    msg_pipe = Pipeline(
        [("vec", CountVectorizer()), ("clf", LogisticRegression())]
    ).fit(["class reminder monday room 204", "urgent verify password bank otp"], [0, 1])

    url_bytes_path = src_dir / "url_model.joblib"
    msg_bytes_path = src_dir / "message_model.joblib"
    joblib.dump(
        {"model": url_clf, "feature_names": list(FEATURE_NAMES), "model_version": "url-test-v1"},
        url_bytes_path,
    )
    joblib.dump(
        {"model": msg_pipe, "model_version": "msg-test-v1"},
        msg_bytes_path,
    )
    url_bytes = url_bytes_path.read_bytes()
    msg_bytes = msg_bytes_path.read_bytes()
    url_sha = hashlib.sha256(url_bytes).hexdigest()
    msg_sha = hashlib.sha256(msg_bytes).hexdigest()

    monkeypatch.setenv("SUPABASE_URL", "https://proj123.supabase.co/rest/v1")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "sb_secret_unit_test_value")
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)

    # 1. Exact Supabase Storage host receives apikey ONLY (never Bearer) for sb_secret_
    seen_headers: list[tuple[str, dict[str, str]]] = []

    def _sb_secret_transport(request: httpx.Request) -> httpx.Response:
        seen_headers.append((str(request.url), dict(request.headers)))
        if str(request.url).endswith("url_model.joblib"):
            return httpx.Response(200, content=url_bytes)
        return httpx.Response(200, content=msg_bytes)

    dest1 = tmp_path / "dest_sb"
    monkeypatch.setenv("ML_URL_MODEL_URL", "https://proj123.supabase.co/storage/v1/object/ml-models/url_model.joblib")
    monkeypatch.setenv("ML_URL_MODEL_SHA256", url_sha)
    monkeypatch.setenv("ML_MESSAGE_MODEL_URL", "https://proj123.supabase.co/storage/v1/object/ml-models/message_model.joblib")
    monkeypatch.setenv("ML_MESSAGE_MODEL_SHA256", msg_sha)
    res1 = provision_models(
        models_dir=dest1,
        require_models=True,
        transport=httpx.MockTransport(_sb_secret_transport),
    )
    assert res1["status"] == "ready"
    assert len(seen_headers) == 2
    for _u, hdrs in seen_headers:
        assert hdrs.get("apikey") == "sb_secret_unit_test_value"
        assert "authorization" not in {k.lower() for k in hdrs}

    # 2. Lookalike host must NEVER receive Supabase credentials
    evil_headers: list[dict[str, str]] = []

    def _evil_host_transport(request: httpx.Request) -> httpx.Response:
        evil_headers.append(dict(request.headers))
        return httpx.Response(200, content=url_bytes)

    dest2 = tmp_path / "dest_evil"
    monkeypatch.setenv("ML_URL_MODEL_URL", "https://proj123.supabase.co.evil.test/storage/v1/object/ml-models/url_model.joblib")
    monkeypatch.delenv("ML_MESSAGE_MODEL_URL", raising=False)
    provision_models(
        models_dir=dest2,
        require_models=False,
        transport=httpx.MockTransport(_evil_host_transport),
    )
    assert len(evil_headers) == 1
    assert "apikey" not in {k.lower() for k in evil_headers[0]}
    assert "authorization" not in {k.lower() for k in evil_headers[0]}

    # 3. Redirects are refused cleanly without following
    dest3 = tmp_path / "dest_redirect"
    monkeypatch.setenv("ML_URL_MODEL_URL", "https://proj123.supabase.co/storage/v1/object/ml-models/url_model.joblib")
    with pytest.raises(ValueError, match="redirect"):
        provision_models(
            models_dir=dest3,
            require_models=True,
            transport=httpx.MockTransport(
                lambda _r: httpx.Response(302, headers={"Location": "https://attacker.test/steal"})
            ),
        )

    # 4. Private/loopback destinations are refused when allow_http=False
    monkeypatch.setenv("ML_URL_MODEL_URL", "https://127.0.0.1/url_model.joblib")
    with pytest.raises(ValueError, match="untrusted"):
        provision_models(models_dir=dest3, require_models=True)

    # 5. Strict require_models fails when trained models are missing
    monkeypatch.delenv("ML_URL_MODEL_URL", raising=False)
    monkeypatch.delenv("ML_URL_MODEL_SHA256", raising=False)
    monkeypatch.delenv("ML_MESSAGE_MODEL_SHA256", raising=False)
    with pytest.raises(RuntimeError, match="unavailable"):
        provision_models(models_dir=tmp_path / "still_missing", require_models=True)


def test_production_readiness_fails_closed_redacts_details_and_checks_security_bounds(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """ENV=production fails /api/ready without valid models, redacts details, and blocks weak keys/wildcard proxies."""
    import joblib
    from sklearn.feature_extraction.text import CountVectorizer
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import Pipeline
    from app.core.config import validate_runtime_security
    from app.ml.features import FEATURE_NAMES, extract_feature_vector
    from app.services import analysis_service

    with _isolated_session() as db:
        seed_institutions_only(db)

        empty_dir = tmp_path / "prod_empty_models"
        empty_dir.mkdir()
        monkeypatch.setattr(settings, "ML_MODELS_DIR", str(empty_dir))
        analysis_service.clear_model_cache()

        prod_cfg = Settings(
            ENV="production",
            SHARE_MODE=True,
            SECRET_KEY="a-very-strong-production-secret-key",
            ML_MODELS_DIR=str(empty_dir),
        )
        app_instance = create_app(prod_cfg)

        def _override_prod_db() -> Generator[Session, None, None]:
            yield db

        app_instance.dependency_overrides[get_db] = _override_prod_db
        with TestClient(app_instance) as client:
            fail_ready = client.get("/api/ready")
            assert fail_ready.status_code == 503
            fail_body = fail_ready.json()
            assert fail_body["status"] == "not_ready"
            assert fail_body["ml_models"] == "rules_fallback"
            for redacted_key in (
                "database_backend",
                "active_institutions",
                "email_backend",
                "storage_backend",
                "gemini_configured",
            ):
                assert redacted_key not in fail_body

            # Populate valid models -> returns 200 ready while keeping details redacted
            vec0 = extract_feature_vector("https://portal.university.example.test/courses")
            vec1 = extract_feature_vector("http://192.0.2.10/login/verify")
            joblib.dump(
                {
                    "model": LogisticRegression().fit([vec0, vec1], [0, 1]),
                    "feature_names": list(FEATURE_NAMES),
                    "model_version": "url-prod-check",
                },
                empty_dir / "url_model.joblib",
            )
            joblib.dump(
                {
                    "model": Pipeline([("v", CountVectorizer()), ("c", LogisticRegression())]).fit(
                        ["class room 204", "urgent verify otp password"], [0, 1]
                    ),
                    "model_version": "msg-prod-check",
                },
                empty_dir / "message_model.joblib",
            )
            analysis_service.clear_model_cache()

            ok_ready = client.get("/api/ready")
            assert ok_ready.status_code == 200
            ok_body = ok_ready.json()
            assert ok_body == {
                "status": "ready",
                "service": "cyber-platform-api",
                "database": "ok",
                "ml_models": "loaded",
            }

            with pytest.raises(RuntimeError, match="32 characters"):
                validate_runtime_security(Settings(ENV="production", SECRET_KEY="too-short"))
            with pytest.raises(RuntimeError, match="FORWARDED_ALLOW_IPS"):
                validate_runtime_security(
                    Settings(
                        ENV="production",
                        SECRET_KEY="a-very-strong-production-secret-key",
                        FORWARDED_ALLOW_IPS="*",
                    )
                )

            analysis_service.clear_model_cache()


def test_upload_ml_models_refuses_public_bucket_and_overwrites(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Uploader aborts if bucket is public or versioned objects already exist."""
    import json
    import joblib
    import httpx
    from sklearn.feature_extraction.text import CountVectorizer
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import Pipeline
    from app.ml.features import FEATURE_NAMES, extract_feature_vector
    from scripts.upload_ml_models import upload_and_verify_artifacts

    models_dir = tmp_path / "models"
    models_dir.mkdir()
    vec0 = extract_feature_vector("https://portal.university.example.test/courses")
    vec1 = extract_feature_vector("http://192.0.2.10/login/verify")
    joblib.dump(
        {"model": LogisticRegression().fit([vec0, vec1], [0, 1]), "feature_names": list(FEATURE_NAMES), "model_version": "url-v1"},
        models_dir / "url_model.joblib",
    )
    joblib.dump(
        {"model": Pipeline([("v", CountVectorizer()), ("c", LogisticRegression())]).fit(["hello world", "urgent otp"], [0, 1]), "model_version": "msg-v1"},
        models_dir / "message_model.joblib",
    )
    (models_dir / "metrics.json").write_text(json.dumps({"data_source": "real", "trained_at": "2026-12-14T16:19:22+00:00"}), encoding="utf-8")

    monkeypatch.setenv("SUPABASE_URL", "https://proj123.supabase.co")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "sb_secret_unit_test_value")
    env_file = tmp_path / "empty.env"
    env_file.write_text("", encoding="utf-8")

    with pytest.raises(RuntimeError, match="not private"):
        upload_and_verify_artifacts(
            models_dir=models_dir,
            bucket="ml-models",
            env_path=env_file,
            transport=httpx.MockTransport(
                lambda _r: httpx.Response(200, json={"name": "ml-models", "public": True})
            ),
        )

    def _existing_obj_transport(request: httpx.Request) -> httpx.Response:
        if request.method == "GET" and "/storage/v1/bucket/" in str(request.url):
            return httpx.Response(200, json={"name": "ml-models", "public": False})
        if request.method == "HEAD":
            return httpx.Response(200)
        raise AssertionError(f"Unexpected write/request attempted: {request.method} {request.url}")

    with pytest.raises(RuntimeError, match="already exists"):
        upload_and_verify_artifacts(
            models_dir=models_dir,
            bucket="ml-models",
            release_tag="v-existing",
            env_path=env_file,
            transport=httpx.MockTransport(_existing_obj_transport),
        )


def test_health_skips_ml_and_ready_caches_verified_models_and_checks_sha256(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """/api/health avoids ML loading; /api/ready verifies once, caches valid bundles, and checks SHA-256."""
    import joblib
    from sklearn.feature_extraction.text import CountVectorizer
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import Pipeline
    from app.ml.features import FEATURE_NAMES, extract_feature_vector
    from app.services import analysis_service
    from scripts.provision_ml_models import verify_local_models

    with _isolated_session() as db:
        seed_institutions_only(db)

        models_dir = tmp_path / "cached_models"
        models_dir.mkdir()
        monkeypatch.setattr(settings, "ML_MODELS_DIR", str(models_dir))
        analysis_service.clear_model_cache()

        # Verify missing models report accurately without crashing startup or caching None forever
        assert verify_local_models(models_dir=models_dir)["status"] == "missing"
        assert analysis_service._load_joblib_bundle(str(models_dir / "url_model.joblib")) is None

        app_instance = create_app(
            Settings(
                ENV="production",
                SHARE_MODE=True,
                SECRET_KEY="a-very-strong-production-secret-key",
                ML_MODELS_DIR=str(models_dir),
            )
        )

        def _override_db() -> Generator[Session, None, None]:
            yield db

        app_instance.dependency_overrides[get_db] = _override_db
        with TestClient(app_instance) as client:
            # /api/health returns 200 immediately even before ML models exist
            health_resp = client.get("/api/health")
            assert health_resp.status_code == 200
            assert health_resp.json()["status"] == "ok"

            # Write valid models onto disk after initial None lookup (verifies None was NOT cached)
            vec0 = extract_feature_vector("https://portal.university.example.test/courses")
            vec1 = extract_feature_vector("http://192.0.2.10/login/verify")
            joblib.dump(
                {"model": LogisticRegression().fit([vec0, vec1], [0, 1]), "feature_names": list(FEATURE_NAMES), "model_version": "url-cache-v1"},
                models_dir / "url_model.joblib",
            )
            joblib.dump(
                {"model": Pipeline([("v", CountVectorizer()), ("c", LogisticRegression())]).fit(["class schedule", "urgent otp"], [0, 1]), "model_version": "msg-cache-v1"},
                models_dir / "message_model.joblib",
            )

            url_sha = analysis_service.sha256_local_file(models_dir / "url_model.joblib")
            msg_sha = analysis_service.sha256_local_file(models_dir / "message_model.joblib")
            assert (
                verify_local_models(
                    models_dir=models_dir,
                    url_sha256=url_sha,
                    msg_sha256=msg_sha,
                )["status"]
                == "present"
            )
            assert (
                verify_local_models(
                    models_dir=models_dir,
                    url_sha256="0" * 64,
                    msg_sha256=msg_sha,
                )["status"]
                == "checksum_mismatch"
            )

            load_calls = 0
            original_joblib_load = joblib.load

            def _counting_joblib_load(*args, **kwargs):
                nonlocal load_calls
                load_calls += 1
                return original_joblib_load(*args, **kwargs)

            monkeypatch.setattr(joblib, "load", _counting_joblib_load)

            first_ready = client.get("/api/ready")
            assert first_ready.status_code == 200
            assert first_ready.json()["ml_models"] == "loaded"
            assert load_calls == 2  # url_model + message_model loaded once

            # Repeated /api/ready checks hit readiness cache without re-running joblib.load
            for _ in range(3):
                repeat_ready = client.get("/api/ready")
                assert repeat_ready.status_code == 200
                assert repeat_ready.json()["ml_models"] == "loaded"
            assert load_calls == 2

            # Pinned checksum mismatch must fail readiness closed with 503
            bad_hash_app = create_app(
                Settings(
                    ENV="production",
                    SHARE_MODE=True,
                    SECRET_KEY="a-very-strong-production-secret-key",
                    ML_MODELS_DIR=str(models_dir),
                    ML_URL_MODEL_SHA256="f" * 64,
                )
            )
            bad_hash_app.dependency_overrides[get_db] = _override_db
            with TestClient(bad_hash_app) as bad_client:
                bad_ready = bad_client.get("/api/ready")
                assert bad_ready.status_code == 503
                assert bad_ready.json()["ml_models"] == "checksum_mismatch"

            analysis_service.clear_model_cache()


