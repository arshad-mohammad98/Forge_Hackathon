"""Safe database connectivity, Alembic migration, seed, Storage, and exposure diagnostic.

Usage:
    cd backend
    python -m scripts.check_db_connection
    python -m scripts.check_db_connection --target supabase --check-storage --allow-empty

Never prints database passwords, usernames, connection URLs, API keys, or tokens.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import os
from pathlib import Path
import re
import sys
from urllib.parse import parse_qsl, urlsplit

from alembic.config import Config as AlembicConfig
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect, text

if __name__ == "__main__" and "app" not in sys.path:
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import app.models  # noqa: F401 - ensure Base.metadata registers all application tables
from app.core.config import normalize_database_url, settings
from app.core.database import Base
from app.services.storage_service import (
    PLACEHOLDER_SUPABASE_SECRET_KEYS,
    PLACEHOLDER_SUPABASE_URL,
    SupabasePrivateStorage,
)

_USERINFO_RE = re.compile(r"(://[^:/@\s]+:)([^@/\s]+)(@)")
_URL_SCHEME_RE = re.compile(r"(postgresql(?:\+[a-z0-9_]+)?://|postgres://|https?://)\S+", re.I)
_POOLER_HOST_RE = re.compile(r"[a-z0-9-]+\.pooler\.supabase\.com", re.I)


@dataclass(frozen=True)
class RedactedTarget:
    """Credential-free summary of the configured database endpoint."""

    dialect: str
    driver: str
    host_pattern: str
    port: int | None
    database: str
    sslmode: str
    is_supabase_session_pooler: bool


def redact_secrets(text_value: str) -> str:
    """Mask any URL passwords, endpoints, or connection strings if surfaced in an error."""
    masked = _USERINFO_RE.sub(r"\1***\3", text_value)
    masked = _URL_SCHEME_RE.sub(r"\1<redacted>", masked)
    return _POOLER_HOST_RE.sub("aws-*.pooler.supabase.com", masked)


def _mask_host(hostname: str) -> str:
    """Return a non-identifying host pattern so project refs/endpoints are not exposed."""
    host = (hostname or "unknown").lower()
    if host.endswith(".pooler.supabase.com"):
        parts = host.split(".")
        prefix = parts[0].split("-")[0] if parts else "aws"
        return f"{prefix}-*.pooler.supabase.com"
    if host.endswith(".supabase.co"):
        return "*.supabase.co"
    if host in {"localhost", "127.0.0.1", "local-file"}:
        return host
    parts = host.split(".")
    if len(parts) >= 2:
        return "*." + ".".join(parts[-2:])
    return host


def summarize_database_target(
    raw_url: str,
    *,
    ssl_mode: str = "",
    mask_host: bool = False,
) -> RedactedTarget:
    """Parse normalized DB target details without exposing username or password."""
    normalized = normalize_database_url(raw_url, ssl_mode=ssl_mode)
    parsed = urlsplit(normalized)
    scheme_parts = parsed.scheme.split("+", 1)
    dialect = scheme_parts[0] or "unknown"
    driver = scheme_parts[1] if len(scheme_parts) > 1 else "default"

    if dialect == "sqlite":
        return RedactedTarget(
            dialect="sqlite",
            driver=driver,
            host_pattern="local-file",
            port=None,
            database=parsed.path.lstrip("/") or ":memory:",
            sslmode="n/a",
            is_supabase_session_pooler=False,
        )

    query_map = {k.lower(): v for k, v in parse_qsl(parsed.query, keep_blank_values=True)}
    raw_host = (parsed.hostname or "unknown").lower()
    port = parsed.port
    is_session_pooler = raw_host.endswith(".pooler.supabase.com") and port == 5432
    return RedactedTarget(
        dialect=dialect,
        driver=driver,
        host_pattern=_mask_host(raw_host) if mask_host else raw_host,
        port=port,
        database=parsed.path.lstrip("/") or "postgres",
        sslmode=query_map.get("sslmode", "unset"),
        is_supabase_session_pooler=is_session_pooler,
    )


def get_expected_alembic_head() -> str | None:
    """Read expected Alembic head revision from backend/alembic.ini."""
    backend_dir = Path(__file__).resolve().parents[1]
    alembic_ini = backend_dir / "alembic.ini"
    cfg = AlembicConfig(str(alembic_ini))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    script = ScriptDirectory.from_config(cfg)
    return script.get_current_head()


def check_supabase_credentials_presence() -> dict[str, object]:
    """Verify configured Supabase credentials exist cleanly without exposing values."""
    supa_db = settings.SUPABASE_DATABASE_URL.strip()
    supa_url = settings.SUPABASE_URL.strip()
    supa_key = settings.SUPABASE_SERVICE_ROLE_KEY.strip()
    bucket = settings.SUPABASE_STORAGE_BUCKET.strip()
    return {
        "supabase_database_url_configured": bool(
            supa_db and supa_db.lower().startswith(("postgres://", "postgresql://", "postgresql+psycopg://"))
        ),
        "supabase_url_configured": bool(
            supa_url
            and supa_url != PLACEHOLDER_SUPABASE_URL
            and supa_url.lower().startswith("https://")
        ),
        "supabase_secret_key_configured": bool(
            supa_key and supa_key not in PLACEHOLDER_SUPABASE_SECRET_KEYS
        ),
        "supabase_secret_key_format": (
            "sb_secret"
            if supa_key.startswith("sb_secret_")
            else ("legacy_jwt" if supa_key.count(".") == 2 else "other")
        )
        if supa_key
        else "missing",
        "supabase_storage_bucket": bucket or "(unset)",
    }


def run_diagnostic(
    raw_url: str | None = None,
    *,
    ssl_mode: str | None = None,
    app_env: str | None = None,
    target_name: str = "active",
    mask_host: bool = False,
    allow_empty: bool = False,
) -> tuple[int, dict[str, object]]:
    """Run read-only DB connectivity, migration, seed, and exposure checks."""
    effective_env = (app_env if app_env is not None else settings.ENV).strip().lower()
    effective_ssl = (
        ssl_mode.strip()
        if ssl_mode is not None
        else (
            settings.DB_SSL_MODE.strip()
            or ("require" if (effective_env == "production" or target_name == "supabase") else "")
        )
    )
    if raw_url is not None:
        source_url = raw_url
    elif target_name == "supabase":
        source_url = settings.SUPABASE_DATABASE_URL.strip()
    else:
        source_url = settings.DATABASE_URL

    if not source_url:
        return 1, {
            "target": target_name,
            "connectivity": "failed",
            "error": f"No connection URL configured for target '{target_name}'.",
        }

    normalized_url = normalize_database_url(source_url, ssl_mode=effective_ssl)
    target = summarize_database_target(
        source_url, ssl_mode=effective_ssl, mask_host=mask_host
    )

    expected_app_tables = sorted(Base.metadata.tables.keys())
    report: dict[str, object] = {
        "target": target_name,
        "dialect": target.dialect,
        "driver": target.driver,
        "host": target.host_pattern,
        "port": target.port,
        "database": target.database,
        "sslmode": target.sslmode,
        "supabase_session_pooler_5432": target.is_supabase_session_pooler,
        "connectivity": "failed",
        "select_1_ok": False,
        "postgres_version": None,
        "client_tls_ssl_in_use": None,
        "server_pg_stat_ssl": None,
        "expected_alembic_head": get_expected_alembic_head(),
        "current_alembic_revision": None,
        "schema_state": "unknown",
        "table_count": 0,
        "existing_app_tables": [],
        "missing_app_tables_count": len(expected_app_tables),
        "standard_active_institutions": 0,
        "evaluation_institution_seeded": False,
        "evaluation_departments_count": 0,
        "unprotected_public_tables": [],
        "exposed_anon_authenticated_grants": [],
    }

    connect_args = (
        {"prepare_threshold": None, "connect_timeout": 10}
        if normalized_url.startswith("postgresql+psycopg")
        else {}
    )
    engine_kwargs: dict[str, object] = {"connect_args": connect_args}
    if target.dialect == "postgresql":
        engine_kwargs["isolation_level"] = "AUTOCOMMIT"
    engine = create_engine(normalized_url, **engine_kwargs)
    try:
        with engine.connect() as conn:
            one = conn.execute(text("SELECT 1")).scalar()
            report["connectivity"] = "ok" if one == 1 else "unexpected"
            report["select_1_ok"] = one == 1

            # Inspect libpq socket TLS state directly on psycopg connection without modifying DB.
            if target.dialect == "postgresql":
                raw_conn = getattr(conn, "connection", None)
                dbapi_conn = getattr(raw_conn, "dbapi_connection", raw_conn)
                pgconn = getattr(dbapi_conn, "pgconn", None)
                if pgconn is not None and hasattr(pgconn, "ssl_in_use"):
                    report["client_tls_ssl_in_use"] = bool(pgconn.ssl_in_use)

                version_str = conn.execute(text("SELECT version()")).scalar()
                if version_str:
                    report["postgres_version"] = str(version_str).split(",")[0]

            inspector = inspect(conn)
            tables = sorted(inspector.get_table_names())
            tables_set = set(tables)
            report["table_count"] = len(tables_set)
            present_app = sorted(tables_set & set(expected_app_tables))
            report["existing_app_tables"] = present_app
            report["missing_app_tables_count"] = len(set(expected_app_tables) - tables_set)

            if "alembic_version" in tables_set:
                rev = conn.execute(
                    text("SELECT version_num FROM alembic_version LIMIT 1")
                ).scalar()
                report["current_alembic_revision"] = rev

            if report["table_count"] == 0 or (
                report["current_alembic_revision"] is None and not present_app
            ):
                report["schema_state"] = "empty_uninitialized"
            elif report["current_alembic_revision"] == report["expected_alembic_head"]:
                report["schema_state"] = "up_to_date"
            else:
                report["schema_state"] = "pending_or_behind"

            if "institutions" in tables_set:
                std_count = conn.execute(
                    text(
                        "SELECT COUNT(*) FROM institutions "
                        "WHERE is_active = true AND is_demo = false AND is_evaluation = false"
                    )
                    if target.dialect == "postgresql"
                    else text(
                        "SELECT COUNT(*) FROM institutions "
                        "WHERE is_active = 1 AND is_demo = 0 AND is_evaluation = 0"
                    )
                ).scalar()
                report["standard_active_institutions"] = int(std_count or 0)

                eval_inst_id = conn.execute(
                    text(
                        "SELECT id FROM institutions "
                        "WHERE is_active = true AND is_evaluation = true LIMIT 1"
                    )
                    if target.dialect == "postgresql"
                    else text(
                        "SELECT id FROM institutions "
                        "WHERE is_active = 1 AND is_evaluation = 1 LIMIT 1"
                    )
                ).scalar()
                report["evaluation_institution_seeded"] = eval_inst_id is not None
                if eval_inst_id and "departments" in tables_set:
                    dept_cnt = conn.execute(
                        text(
                            "SELECT COUNT(*) FROM departments WHERE institution_id = :inst_id"
                        ),
                        {"inst_id": eval_inst_id},
                    ).scalar()
                    report["evaluation_departments_count"] = int(dept_cnt or 0)

            if target.dialect == "postgresql":
                try:
                    ssl_used = conn.execute(
                        text(
                            "SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid() LIMIT 1"
                        )
                    ).scalar()
                    report["server_pg_stat_ssl"] = (
                        bool(ssl_used) if ssl_used is not None else None
                    )
                except Exception:
                    report["server_pg_stat_ssl"] = None

                unprotected = conn.execute(
                    text(
                        "SELECT tablename FROM pg_tables "
                        "WHERE schemaname = 'public' AND rowsecurity = false "
                        "ORDER BY tablename"
                    )
                ).scalars().all()
                report["unprotected_public_tables"] = list(unprotected)

                exposed_grants = conn.execute(
                    text(
                        "SELECT grantee || ':' || table_name || ':' || privilege_type "
                        "FROM information_schema.role_table_grants "
                        "WHERE table_schema = 'public' "
                        "AND grantee IN ('anon', 'authenticated') "
                        "ORDER BY grantee, table_name, privilege_type"
                    )
                ).scalars().all()
                report["exposed_anon_authenticated_grants"] = list(exposed_grants)
    except Exception as exc:
        report["error"] = redact_secrets(f"{type(exc).__name__}: {exc}")
        return 1, report
    finally:
        engine.dispose()

    has_exposure = bool(
        report["unprotected_public_tables"] or report["exposed_anon_authenticated_grants"]
    )
    migration_mismatch = (
        report["current_alembic_revision"] != report["expected_alembic_head"]
    )
    if allow_empty and report["schema_state"] == "empty_uninitialized":
        migration_mismatch = False
    if has_exposure or migration_mismatch:
        return 2, report
    return 0, report


def run_storage_diagnostic() -> tuple[int, dict[str, object]]:
    """Verify Supabase Storage connectivity & private bucket status read-only."""
    storage = SupabasePrivateStorage(
        supabase_url=settings.SUPABASE_URL,
        service_role_key=settings.SUPABASE_SERVICE_ROLE_KEY,
        bucket=settings.SUPABASE_STORAGE_BUCKET,
    )
    result = storage.inspect_bucket_readonly()
    ok = bool(
        result.get("connected")
        and result.get("bucket_exists")
        and result.get("bucket_private") is True
    )
    return (0 if ok else 1), result


def main() -> int:
    """CLI entrypoint printing a credential-free readiness summary."""
    parser = argparse.ArgumentParser(
        description="Safe read-only database & Supabase Storage diagnostic."
    )
    parser.add_argument(
        "--target",
        choices=("active", "supabase"),
        default="active",
        help="Check active DATABASE_URL (default) or SUPABASE_DATABASE_URL cleanly.",
    )
    parser.add_argument(
        "--check-storage",
        action="store_true",
        help="Run read-only GET check on the configured Supabase Storage bucket.",
    )
    parser.add_argument(
        "--allow-empty",
        action="store_true",
        help="Treat an empty uninitialized schema as expected (exit 0 when connected & SSL OK).",
    )
    args = parser.parse_args()

    creds = check_supabase_credentials_presence()
    code, report = run_diagnostic(
        target_name=args.target,
        mask_host=(args.target == "supabase"),
        allow_empty=args.allow_empty,
    )

    print("=== CampusGuard Safe Database Diagnostic ===")
    for key, value in report.items():
        print(f"  {key}: {value}")

    if args.target == "supabase" or args.check_storage:
        print("=== Supabase Credential Presence (Values Hidden) ===")
        for key, value in creds.items():
            print(f"  {key}: {value}")

    if args.check_storage:
        s_code, s_report = run_storage_diagnostic()
        print("=== Supabase Private Storage Read-Only Check ===")
        for key, value in s_report.items():
            print(f"  {key}: {value}")
        if s_code != 0 and code == 0:
            code = s_code

    if code == 2:
        print(
            "\nAction needed: ensure `alembic upgrade head` and "
            "`python -m scripts.harden_supabase_exposure` have been applied to this target."
        )
    return code


if __name__ == "__main__":
    raise SystemExit(main())
