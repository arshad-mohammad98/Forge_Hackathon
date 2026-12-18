"""Apply idempotent Supabase Data API (RLS + role grant) hardening on PostgreSQL.

Usage:
    cd backend
    python -m scripts.harden_supabase_exposure --pre-migration
    python -m scripts.harden_supabase_exposure
"""

from __future__ import annotations

import argparse
from pathlib import Path
import re
import sys

from sqlalchemy import create_engine, text

if __name__ == "__main__" and "app" not in sys.path:
    import os

    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import app.models  # noqa: F401 - register CampusGuard tables on Base.metadata
from app.core.config import settings
from app.core.database import Base

SQL_PATH = Path(__file__).resolve().with_name("supabase_rls_hardening.sql")
_USERINFO_RE = re.compile(r"(://[^:/@\s]+:)([^@/\s]+)(@)")

_PRE_MIGRATION_SQL = """
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM authenticated;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM authenticated;
    END IF;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC;
END $$;
"""


def redact_secrets(message: str) -> str:
    """Remove any embedded database password from diagnostic error text."""
    return _USERINFO_RE.sub(r"\1***\3", message)


def main(argv: list[str] | None = None) -> int:
    """Execute CampusGuard-scoped Supabase RLS and Data API privilege hardening."""
    parser = argparse.ArgumentParser(
        description="Harden CampusGuard PostgreSQL tables against unintended Supabase Data API exposure."
    )
    parser.add_argument(
        "--pre-migration",
        action="store_true",
        help="Revoke default table/sequence privileges for anon/authenticated before running migrations.",
    )
    args = parser.parse_args(argv)

    db_url = settings.normalized_database_url
    if not db_url.startswith("postgresql"):
        print(
            "Skipping: configured DATABASE_URL is not PostgreSQL "
            "(Supabase Data API hardening applies only to PostgreSQL)."
        )
        return 0

    campusguard_tables = sorted(set(Base.metadata.tables.keys()) | {"alembic_version"})

    engine = create_engine(
        db_url,
        connect_args={"prepare_threshold": None, "connect_timeout": 10},
    )
    try:
        with engine.begin() as conn:
            if args.pre_migration:
                conn.execute(text(_PRE_MIGRATION_SQL))
                print(
                    "Supabase pre-migration protection complete: "
                    "revoked default table/sequence privileges on public objects from anon, authenticated, and PUBLIC."
                )
                return 0

            raw_sql = SQL_PATH.read_text(encoding="utf-8")
            statements = [
                line
                for line in raw_sql.splitlines()
                if not line.strip().startswith("--")
                and line.strip().upper() not in {"BEGIN;", "COMMIT;"}
            ]
            cleaned_sql = "\n".join(statements)

            # Execute statement-by-statement cleanly; keep the DO block intact.
            pre_do, _, do_and_after = cleaned_sql.partition("DO $$")
            for stmt in pre_do.split(";"):
                s = stmt.strip()
                if s:
                    conn.execute(text(s))
            if do_and_after:
                body, _, _after = do_and_after.partition("END $$;")
                conn.execute(text(f"DO $${body}END $$;"))

            rls_disabled = conn.execute(
                text(
                    "SELECT tablename FROM pg_tables "
                    "WHERE schemaname = 'public' "
                    "AND tablename = ANY(:tables) "
                    "AND rowsecurity = false "
                    "ORDER BY tablename"
                ),
                {"tables": campusguard_tables},
            ).scalars().all()

            exposed_grants = conn.execute(
                text(
                    "SELECT grantee || ':' || table_name || ':' || privilege_type "
                    "FROM information_schema.role_table_grants "
                    "WHERE table_schema = 'public' "
                    "AND table_name = ANY(:tables) "
                    "AND grantee IN ('anon', 'authenticated', 'PUBLIC') "
                    "ORDER BY grantee, table_name, privilege_type"
                ),
                {"tables": campusguard_tables},
            ).scalars().all()

        if rls_disabled:
            print(f"WARNING: RLS remains disabled on: {', '.join(rls_disabled)}")
            return 1
        if exposed_grants:
            print(f"WARNING: Unexpected table grants remain: {', '.join(exposed_grants)}")
            return 1

        print(
            f"Supabase PostgreSQL exposure hardening complete: "
            f"RLS enabled and anon/authenticated/PUBLIC table access revoked across {len(campusguard_tables)} CampusGuard tables."
        )
        return 0
    except Exception as exc:
        print(f"ERROR applying Supabase exposure hardening: {redact_secrets(str(exc))}")
        return 1
    finally:
        engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
