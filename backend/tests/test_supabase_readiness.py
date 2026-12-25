"""Offline verification tests for Supabase PostgreSQL readiness, Pooler SSL,
modern sb_secret_ vs legacy Storage auth, RLS SQL completeness, safe DB diagnostics,
clean-cloud idempotent seeding, and FastAPI demo/evaluation independence.
"""

from __future__ import annotations

from collections.abc import Generator
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from fastapi.testclient import TestClient
import httpx
import pytest
from sqlalchemy import create_engine, event, func, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import Settings, normalize_database_url, settings
from app.core.database import Base, get_db
from app.core.rate_limit import login_attempt_limiter, rate_limiter
from app.main import create_app
from app.models import AdminInvitation, Institution, User
from app.services.email_service import get_email_service
from app.services.storage_service import SupabasePrivateStorage
from scripts.check_db_connection import (
    redact_secrets,
    run_diagnostic,
    summarize_database_target,
)
from scripts.seed_dev import seed_institutions_only
from scripts.seed_evaluation import seed_evaluation_environment

BACKEND_DIR = Path(__file__).resolve().parents[1]
RLS_SQL_PATH = BACKEND_DIR / "scripts" / "supabase_rls_hardening.sql"


class _SpyMailer:
    def __init__(self) -> None:
        self.tokens: list[tuple[str, str]] = []

    def send_verification_email(self, recipient_email: str, raw_token: str) -> None:
        self.tokens.append((recipient_email, raw_token))

    def send_password_reset_email(self, recipient_email: str, raw_token: str) -> None:
        self.tokens.append((recipient_email, raw_token))

    def send_account_status_email(
        self,
        recipient_email: str,
        *,
        full_name: str,
        approved: bool,
        reason: str | None = None,
    ) -> None:
        return None


def test_psycopg_driver_installed_and_session_pooler_ssl_normalization() -> None:
    import psycopg

    assert psycopg.__version__

    aws0 = "postgresql://postgres.myproj:Pass%40Word%231@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
    aws1 = "postgres://postgres.myproj:Pass%40Word%231@aws-1-us-east-1.pooler.supabase.com:5432/postgres"

    norm0 = normalize_database_url(aws0)
    norm1 = normalize_database_url(aws1)
    assert norm0 == (
        "postgresql+psycopg://postgres.myproj:Pass%40Word%231"
        "@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require"
    )
    assert norm1 == (
        "postgresql+psycopg://postgres.myproj:Pass%40Word%231"
        "@aws-1-us-east-1.pooler.supabase.com:5432/postgres?sslmode=require"
    )

    summary = summarize_database_target(aws0)
    assert summary.dialect == "postgresql"
    assert summary.driver == "psycopg"
    assert summary.host_pattern == "aws-0-ap-south-1.pooler.supabase.com"
    assert summary.port == 5432
    assert summary.database == "postgres"
    assert summary.sslmode == "require"
    assert summary.is_supabase_session_pooler is True
    assert "Pass%40Word" not in str(summary)
    assert "postgres.myproj" not in str(summary)

    masked_summary = summarize_database_target(aws0, mask_host=True)
    assert masked_summary.host_pattern == "aws-*.pooler.supabase.com"

    # Unescaped '@' in database password must normalize safely for SQLAlchemy make_url().
    from sqlalchemy.engine import make_url

    raw_at_pw = "postgresql://postgres.myproj:My@SecretPw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
    norm_at_pw = normalize_database_url(raw_at_pw)
    parsed_sa = make_url(norm_at_pw)
    assert parsed_sa.host == "aws-0-ap-south-1.pooler.supabase.com"
    assert parsed_sa.port == 5432
    assert parsed_sa.username == "postgres.myproj"
    assert parsed_sa.password == "My@SecretPw"


def test_offline_alembic_postgresql_sql_generation_covers_all_tables() -> None:
    env = os.environ.copy()
    env["DATABASE_URL"] = (
        "postgresql://postgres.ref:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
    )
    proc = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head", "--sql"],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, proc.stderr
    assert "Context impl PostgresqlImpl" in proc.stderr

    sql_text = proc.stdout
    expected_tables = [
        "institutions",
        "departments",
        "users",
        "admin_invitations",
        "audit_logs",
        "email_verification_tokens",
        "password_reset_tokens",
        "login_history",
        "refresh_tokens",
        "staff_profiles",
        "student_profiles",
        "incident_counters",
        "incidents",
        "incident_attachments",
        "incident_events",
        "incident_notes",
        "notifications",
        "login_anomalies",
        "scan_results",
        "demo_workspaces",
        "consent_records",
        "privacy_grievances",
        "investigation_counters",
        "investigations",
        "investigation_evidence",
        "response_recommendations",
        "approval_decisions",
        "monitoring_workspaces",
        "monitoring_exposures",
        "monitoring_events",
        "awareness_module_progress",
        "awareness_quiz_attempts",
        "awareness_preferences",
    ]
    for tbl in expected_tables:
        assert f"CREATE TABLE {tbl}" in sql_text
    assert "institution_type" in sql_text
    assert "is_evaluation" in sql_text
    assert "is_demo" in sql_text
    assert "TIMESTAMP WITH TIME ZONE" in sql_text
    assert "d4b2c8e19f03" in sql_text
    assert "e7a4b9c21d08" in sql_text


def test_isolated_upgrade_from_d4b2c8e19f03_to_e7a4b9c21d08_and_pg_delta(
    tmp_path: Path,
) -> None:
    """Verify isolated DB at d4b2c8e19f03 with existing rows upgrades safely to e7a4b9c21d08 and downgrades cleanly."""
    from sqlalchemy import create_engine, inspect, text

    db_path = tmp_path / "isolated_upgrade.db"
    sqlite_url = f"sqlite:///{db_path.as_posix()}"

    env = os.environ.copy()
    env["DATABASE_URL"] = sqlite_url

    # 1. Upgrade isolated DB only up to previous production revision d4b2c8e19f03
    up_prev = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "d4b2c8e19f03"],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert up_prev.returncode == 0, up_prev.stderr

    # Seed pre-existing institution & user row under d4b2c8e19f03 schema
    eng = create_engine(sqlite_url)
    with eng.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO institutions (id, name, code, email_domain, institution_type, is_active, is_demo, is_evaluation, created_at, updated_at) "
                "VALUES ('inst-1', 'Test Uni', 'TU', 'test.edu', 'standard', 1, 0, 0, '2026-12-18T00:00:00+00:00', '2026-12-18T00:00:00+00:00')"
            )
        )
        conn.execute(
            text(
                "INSERT INTO users (id, institution_id, role, status, full_name, email, password_hash, email_verified, is_demo, is_evaluation, created_at, updated_at) "
                "VALUES ('usr-1', 'inst-1', 'student', 'active', 'Prior User', 'prior@test.edu', 'hash', 1, 0, 0, '2026-12-18T00:00:00+00:00', '2026-12-18T00:00:00+00:00')"
            )
        )
    eng.dispose()

    # 2. Upgrade to head (e7a4b9c21d08) with existing rows in users
    up_head = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert up_head.returncode == 0, up_head.stderr

    eng2 = create_engine(sqlite_url)
    insp = inspect(eng2)
    tables = set(insp.get_table_names())
    assert "consent_records" in tables
    assert "privacy_grievances" in tables
    user_cols = {c["name"] for c in insp.get_columns("users")}
    for col in (
        "ai_redacted_llm_consent",
        "optional_analytics_consent",
        "is_minor",
        "guardian_consent_confirmed",
        "consent_withdrawn_at",
        "erased_at",
    ):
        assert col in user_cols
    with eng2.connect() as conn:
        row = conn.execute(
            text(
                "SELECT ai_redacted_llm_consent, optional_analytics_consent, is_minor, guardian_consent_confirmed, erased_at "
                "FROM users WHERE id = 'usr-1'"
            )
        ).first()
        assert row is not None
        assert row[0] == 0 and row[1] == 0 and row[2] == 0 and row[3] == 0
        assert row[4] is None
    eng2.dispose()

    # 3. Verify downgrade -> re-upgrade roundtrip cleanly
    down_prev = subprocess.run(
        [sys.executable, "-m", "alembic", "downgrade", "d4b2c8e19f03"],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert down_prev.returncode == 0, down_prev.stderr

    # 4. Verify offline PostgreSQL delta SQL (d4b2c8e19f03:e7a4b9c21d08)
    pg_env = os.environ.copy()
    pg_env["DATABASE_URL"] = "postgresql://postgres.ref:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
    pg_delta = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "d4b2c8e19f03:e7a4b9c21d08", "--sql"],
        cwd=BACKEND_DIR,
        env=pg_env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert pg_delta.returncode == 0, pg_delta.stderr
    assert "ALTER TABLE users ADD COLUMN ai_redacted_llm_consent BOOLEAN DEFAULT false NOT NULL" in pg_delta.stdout
    assert "CREATE TABLE consent_records" in pg_delta.stdout
    assert "CREATE TABLE privacy_grievances" in pg_delta.stdout


def test_supabase_storage_supports_modern_sb_secret_and_legacy_jwt_keys() -> None:
    seen_secret_requests: list[tuple[str, str, dict[str, str]]] = []

    def _modern_handler(request: httpx.Request) -> httpx.Response:
        seen_secret_requests.append(
            (request.method, request.url.path, dict(request.headers))
        )
        assert "authorization" not in request.headers
        assert request.headers["apikey"] == "sb_secret_live_key_mock"
        assert request.headers["user-agent"] == "CampusGuard-Backend/1.0"
        if request.method == "GET":
            assert request.url.path == "/storage/v1/object/incident-attachments/incidents/inst1/shot.png"
            return httpx.Response(200, content=b"pngbytes")
        return httpx.Response(200, json={"Key": "ok"})

    modern_storage = SupabasePrivateStorage(
        supabase_url="https://projref.supabase.co",
        service_role_key="sb_secret_live_key_mock",
        bucket="incident-attachments",
        transport=httpx.MockTransport(_modern_handler),
    )
    modern_storage.save_bytes(
        institution_id="inst1",
        stored_filename="shot.png",
        data=b"pngbytes",
        content_type="image/png",
    )
    dl = modern_storage.read_for_download(
        institution_id="inst1",
        stored_filename="shot.png",
        content_type="image/png",
    )
    assert dl.content_bytes == b"pngbytes"
    modern_storage.delete_object(institution_id="inst1", stored_filename="shot.png")
    assert len(seen_secret_requests) == 3

    # Supabase Storage HTTP 400 with statusCode="404" / NoSuchKey maps cleanly to 404.
    missing_storage = SupabasePrivateStorage(
        supabase_url="https://projref.supabase.co",
        service_role_key="sb_secret_live_key_mock",
        bucket="incident-attachments",
        transport=httpx.MockTransport(
            lambda _req: httpx.Response(
                400,
                json={
                    "statusCode": "404",
                    "error": "not_found",
                    "message": "Object not found",
                    "code": "NoSuchKey",
                },
            )
        ),
    )
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as missing_exc:
        missing_storage.read_for_download(
            institution_id="inst1",
            stored_filename="missing.png",
            content_type="image/png",
        )
    assert missing_exc.value.status_code == 404

    seen_legacy_requests: list[tuple[str, str, dict[str, str]]] = []
    legacy_jwt = "eyJhbGciOiJIUzI1NiJ9.payload.sig"

    def _legacy_handler(request: httpx.Request) -> httpx.Response:
        seen_legacy_requests.append(
            (request.method, request.url.path, dict(request.headers))
        )
        assert request.headers["authorization"] == f"Bearer {legacy_jwt}"
        assert request.headers["apikey"] == legacy_jwt
        if request.method == "GET":
            assert (
                request.url.path
                == "/storage/v1/object/authenticated/incident-attachments/incidents/inst1/shot.png"
            )
            return httpx.Response(200, content=b"legacybytes")
        return httpx.Response(200, json={"Key": "ok"})

    legacy_storage = SupabasePrivateStorage(
        supabase_url="https://projref.supabase.co",
        service_role_key=legacy_jwt,
        bucket="incident-attachments",
        transport=httpx.MockTransport(_legacy_handler),
    )
    legacy_dl = legacy_storage.read_for_download(
        institution_id="inst1",
        stored_filename="shot.png",
        content_type="image/png",
    )
    assert legacy_dl.content_bytes == b"legacybytes"
    assert len(seen_legacy_requests) == 1

    # Read-only bucket inspection works cleanly for sb_secret_ without exposing secrets.
    def _bucket_handler(request: httpx.Request) -> httpx.Response:
        assert request.method == "GET"
        assert request.url.path == "/storage/v1/bucket/incident-attachments"
        assert "authorization" not in request.headers
        assert request.headers["apikey"] == "sb_secret_live_key_mock"
        return httpx.Response(200, json={"id": "incident-attachments", "name": "incident-attachments", "public": False})

    bucket_storage = SupabasePrivateStorage(
        supabase_url="https://projref.supabase.co/rest/v1/",
        service_role_key="sb_secret_live_key_mock",
        bucket="incident-attachments",
        transport=httpx.MockTransport(_bucket_handler),
    )
    assert bucket_storage.supabase_url == "https://projref.supabase.co"
    bucket_info = bucket_storage.inspect_bucket_readonly()
    assert bucket_info["connected"] is True
    assert bucket_info["bucket_exists"] is True
    assert bucket_info["bucket_private"] is True
    assert bucket_info["key_format"] == "sb_secret"

    # Alias SUPABASE_SECRET_KEY populates SUPABASE_SERVICE_ROLE_KEY cleanly.
    cfg = Settings(
        _env_file=None,
        SUPABASE_SECRET_KEY="sb_secret_alias_value",
        SUPABASE_DATABASE_URL="postgresql://postgres.ref:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres",
    )
    assert cfg.SUPABASE_SERVICE_ROLE_KEY == "sb_secret_alias_value"
    assert "pooler.supabase.com" in cfg.SUPABASE_DATABASE_URL


def test_rls_hardening_sql_covers_every_table_and_blocks_data_api_roles() -> None:
    sql_text = RLS_SQL_PATH.read_text(encoding="utf-8")
    all_tables = set(Base.metadata.tables.keys()) | {"alembic_version"}
    for table_name in sorted(all_tables):
        assert f"ALTER TABLE IF EXISTS public.{table_name} ENABLE ROW LEVEL SECURITY;" in sql_text
        assert f"'{table_name}'" in sql_text

    assert "REVOKE ALL ON TABLE public.%I FROM anon;" in sql_text
    assert "REVOKE ALL ON TABLE public.%I FROM authenticated;" in sql_text
    assert "REVOKE ALL ON TABLE public.%I FROM PUBLIC;" in sql_text
    assert "ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;" in sql_text
    assert "ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM authenticated;" in sql_text
    # Ensure we do not perform broad schema-wide revocations affecting unrelated helpers/functions.
    assert "REVOKE USAGE ON SCHEMA public" not in sql_text
    assert "REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public" not in sql_text


def test_safe_diagnostic_redacts_secrets_and_validates_fresh_db() -> None:
    masked = redact_secrets(
        "OperationalError: connection to postgresql+psycopg://postgres.proj:MySecretPW99@aws-0-ap-south-1.pooler.supabase.com:5432/postgres failed"
    )
    assert "MySecretPW99" not in masked
    assert "***" in masked or "<redacted>" in masked

    with tempfile.TemporaryDirectory() as tmpdir:
        db_path = Path(tmpdir) / "clean_supabase_sim.db"
        url = f"sqlite:///{db_path.as_posix()}"
        env = os.environ.copy()
        env["DATABASE_URL"] = url

        up = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=BACKEND_DIR,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        assert up.returncode == 0, up.stderr

        s1 = subprocess.run(
            [sys.executable, "-m", "scripts.seed_dev", "--institutions-only"],
            cwd=BACKEND_DIR,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        assert s1.returncode == 0, s1.stderr
        s2 = subprocess.run(
            [sys.executable, "-m", "scripts.seed_evaluation"],
            cwd=BACKEND_DIR,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        assert s2.returncode == 0, s2.stderr

        code, report = run_diagnostic(url, app_env="development")
        assert code == 0
        assert report["connectivity"] == "ok"
        assert report["current_alembic_revision"] == report["expected_alembic_head"]
        assert report["standard_active_institutions"] == 2
        assert report["evaluation_institution_seeded"] is True
        assert report["evaluation_departments_count"] == 6


def test_clean_cloud_seed_idempotency_no_admin_creds_plus_demo_and_eval_fastapi_auth(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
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

    # Empty cloud DB seeded only with institutions-only and evaluation institution.
    r1 = seed_institutions_only(db)
    r2 = seed_institutions_only(db)
    assert r1.institutions_created == 2
    assert r2.institutions_created == 0
    assert r2.departments_created == 0

    eval_1 = seed_evaluation_environment(db)
    eval_2 = seed_evaluation_environment(db)
    assert eval_1.id == eval_2.id

    # Strictly ZERO user accounts or admin invitations are created on clean cloud seed.
    assert db.scalar(select(func.count(User.id))) == 0
    assert db.scalar(select(func.count(AdminInvitation.id))) == 0

    monkeypatch.setattr(settings, "DEMO_MODE_ENABLED", True)
    monkeypatch.setattr(settings, "EVALUATION_SIGNUP_ENABLED", True)
    mailer = _SpyMailer()

    app = create_app()

    def _override_db() -> Generator[Session, None, None]:
        s = TestingSessionLocal()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_email_service] = lambda: mailer

    with TestClient(app) as client:
        # Clean cloud deployment starts isolated judge demo workspace with zero local dev data.
        demo_resp = client.post("/api/demo/start", json={"role": "student"})
        assert demo_resp.status_code == 200
        assert demo_resp.json()["user"]["is_demo"] is True

        # Evaluation registration uses FastAPI auth (not Supabase Auth) end-to-end.
        cfg = client.get("/api/auth/evaluation/config").json()
        assert cfg["enabled"] is True
        dept_id = cfg["departments"][0]["id"]

        reg = client.post(
            "/api/auth/register/evaluation",
            json={
                "full_name": "Cloud Eval Student",
                "email": "cloud.judge@gmail.example.test",
                "department_id": dept_id,
                "password": "CloudJudgePass1",
                "confirm_password": "CloudJudgePass1",
                "accepted_notice": True,
            },
        )
        assert reg.status_code == 201
        raw_token = mailer.tokens[-1][1]
        assert client.post("/api/auth/verify-email", json={"token": raw_token}).status_code == 200
        login = client.post(
            "/api/auth/login",
            json={"email": "cloud.judge@gmail.example.test", "password": "CloudJudgePass1"},
        )
        assert login.status_code == 200
        assert login.json()["user"]["is_evaluation"] is True
        assert login.json()["user"]["role"] == "student"

    app.dependency_overrides.clear()
    db.close()
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


def test_run_backend_cloud_overrides_keep_local_env_untouched(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from scripts.run_backend import build_runtime_overrides

    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("STORAGE_BACKEND", raising=False)

    with tempfile.TemporaryDirectory() as tmpdir:
        env_file = Path(tmpdir) / ".env"
        env_file.write_text(
            "\n".join(
                [
                    "DATABASE_URL=sqlite:///./cyber_platform.db",
                    "STORAGE_BACKEND=local",
                    "SUPABASE_DATABASE_URL=postgresql://postgres.ref12345678901234:SuperSecret@aws-0-ap-south-1.pooler.supabase.com:5432/postgres",
                    "SUPABASE_URL=https://ref12345678901234.supabase.co",
                    "SUPABASE_SECRET_KEY=sb_secret_mock_value",
                    "EMAIL_BACKEND=brevo",
                    "EVALUATION_SIGNUP_ENABLED=true",
                    "DEMO_MODE_ENABLED=true",
                    "COOKIE_SECURE=false",
                    "FRONTEND_BASE_URL=http://localhost:3000",
                ]
            ),
            encoding="utf-8",
        )

        cloud_overrides, cloud_summary = build_runtime_overrides(
            mode="cloud", env_path=env_file
        )
        assert cloud_overrides["STORAGE_BACKEND"] == "supabase"
        assert "pooler.supabase.com" in cloud_overrides["DATABASE_URL"]
        assert cloud_summary.db_dialect == "postgresql"
        assert cloud_summary.db_host_pattern == "aws-*.pooler.supabase.com"
        assert cloud_summary.storage_backend == "supabase"
        assert cloud_summary.email_backend == "brevo"
        assert cloud_summary.cookie_secure == "false"
        assert "SuperSecret" not in repr(cloud_summary)

        local_overrides, local_summary = build_runtime_overrides(
            mode="local", env_path=env_file
        )
        assert local_overrides == {}
        assert local_summary.db_dialect == "sqlite"
        assert local_summary.storage_backend == "local"

