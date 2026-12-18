"""Safe database connectivity, Alembic migration, seed, and exposure diagnostic.

Usage:
    cd backend
    python -m scripts.check_db_connection

Never prints database passwords, user credentials, API keys, or raw connection strings.
"""

from __future__ import annotations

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

from app.core.config import settings

_USERINFO_RE = re.compile(r"(://[^:/@\s]+:)([^@/\s]+)(@)")


@dataclass(frozen=True)
class RedactedTarget:
    """Credential-free summary of the configured database endpoint."""

    dialect: str
    driver: str
    host: str
    port: int | None
    database: str
    sslmode: str
    is_supabase_session_pooler: bool


def redact_secrets(text_value: str) -> str:
    """Mask any URL userinfo password if surfaced in an exception message."""
    return _USERINFO_RE.sub(r"\1***\3", text_value)


def summarize_database_target(raw_url: str, *, ssl_mode: str = "") -> RedactedTarget:
    """Parse normalized DB target details without exposing username or password."""
    from app.core.config import normalize_database_url

    normalized = normalize_database_url(raw_url, ssl_mode=ssl_mode)
    parsed = urlsplit(normalized)
    scheme_parts = parsed.scheme.split("+", 1)
    dialect = scheme_parts[0] or "unknown"
    driver = scheme_parts[1] if len(scheme_parts) > 1 else "default"

    if dialect == "sqlite":
        return RedactedTarget(
            dialect="sqlite",
            driver=driver,
            host="local-file",
            port=None,
            database=parsed.path.lstrip("/") or ":memory:",
            sslmode="n/a",
            is_supabase_session_pooler=False,
        )

    query_map = {k.lower(): v for k, v in parse_qsl(parsed.query, keep_blank_values=True)}
    host = (parsed.hostname or "unknown").lower()
    port = parsed.port
    is_session_pooler = host.endswith(".pooler.supabase.com") and port == 5432
    return RedactedTarget(
        dialect=dialect,
        driver=driver,
        host=host,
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


def run_diagnostic(
    raw_url: str | None = None,
    *,
    ssl_mode: str | None = None,
    app_env: str | None = None,
) -> tuple[int, dict[str, object]]:
    """Run read-only DB connectivity, migration, seed, and exposure checks."""
    effective_env = (app_env if app_env is not None else settings.ENV).strip().lower()
    effective_ssl = (
        ssl_mode.strip()
        if ssl_mode is not None
        else (
            settings.DB_SSL_MODE.strip()
            or ("require" if effective_env == "production" else "")
        )
    )
    source_url = raw_url if raw_url is not None else settings.DATABASE_URL
    from app.core.config import normalize_database_url

    normalized_url = normalize_database_url(source_url, ssl_mode=effective_ssl)
    target = summarize_database_target(source_url, ssl_mode=effective_ssl)

    report: dict[str, object] = {
        "dialect": target.dialect,
        "driver": target.driver,
        "host": target.host,
        "port": target.port,
        "database": target.database,
        "sslmode": target.sslmode,
        "supabase_session_pooler_5432": target.is_supabase_session_pooler,
        "connectivity": "failed",
        "expected_alembic_head": get_expected_alembic_head(),
        "current_alembic_revision": None,
        "table_count": 0,
        "standard_active_institutions": 0,
        "evaluation_institution_seeded": False,
        "evaluation_departments_count": 0,
        "postgres_ssl_active": None,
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
            conn.execute(text("SELECT 1"))
            report["connectivity"] = "ok"

            inspector = inspect(conn)
            tables = set(inspector.get_table_names())
            report["table_count"] = len(tables)

            if "alembic_version" in tables:
                rev = conn.execute(
                    text("SELECT version_num FROM alembic_version LIMIT 1")
                ).scalar()
                report["current_alembic_revision"] = rev

            if "institutions" in tables:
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
                if eval_inst_id and "departments" in tables:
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
                    report["postgres_ssl_active"] = (
                        bool(ssl_used) if ssl_used is not None else None
                    )
                except Exception:
                    report["postgres_ssl_active"] = None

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
    if has_exposure or migration_mismatch:
        return 2, report
    return 0, report


def main() -> int:
    """CLI entrypoint printing a credential-free database readiness summary."""
    code, report = run_diagnostic()
    print("=== CampusGuard Safe Database Diagnostic ===")
    for key, value in report.items():
        print(f"  {key}: {value}")
    if code == 2:
        print(
            "\nAction needed: ensure `alembic upgrade head` and "
            "`python -m scripts.harden_supabase_exposure` have both been applied."
        )
    return code


if __name__ == "__main__":
    raise SystemExit(main())
