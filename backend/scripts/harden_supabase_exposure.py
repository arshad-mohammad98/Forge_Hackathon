"""Apply idempotent Supabase Data API (RLS + role grant) hardening on PostgreSQL.

Usage:
    cd backend
    python -m scripts.harden_supabase_exposure
"""

from __future__ import annotations

from pathlib import Path
import re
import sys

from sqlalchemy import create_engine, text

if __name__ == "__main__" and "app" not in sys.path:
    import os

    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.config import settings

SQL_PATH = Path(__file__).resolve().with_name("supabase_rls_hardening.sql")
_USERINFO_RE = re.compile(r"(://[^:/@\s]+:)([^@/\s]+)(@)")


def redact_secrets(message: str) -> str:
    """Remove any embedded database password from diagnostic error text."""
    return _USERINFO_RE.sub(r"\1***\3", message)


def main() -> int:
    """Execute Supabase RLS and Data API privilege hardening against PostgreSQL."""
    db_url = settings.normalized_database_url
    if not db_url.startswith("postgresql"):
        print(
            "Skipping: configured DATABASE_URL is not PostgreSQL "
            "(Supabase Data API hardening applies only to PostgreSQL)."
        )
        return 0

    raw_sql = SQL_PATH.read_text(encoding="utf-8")
    # Strip transaction markers since SQLAlchemy engine.begin() manages the transaction.
    statements = [
        line
        for line in raw_sql.splitlines()
        if not line.strip().startswith("--")
        and line.strip().upper() not in {"BEGIN;", "COMMIT;"}
    ]
    cleaned_sql = "\n".join(statements)

    engine = create_engine(
        db_url,
        connect_args={"prepare_threshold": None, "connect_timeout": 10},
    )
    try:
        with engine.begin() as conn:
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
                    "WHERE schemaname = 'public' AND rowsecurity = false "
                    "ORDER BY tablename"
                )
            ).scalars().all()
        if rls_disabled:
            print(f"WARNING: RLS remains disabled on: {', '.join(rls_disabled)}")
            return 1
        print(
            "Supabase PostgreSQL exposure hardening complete: "
            "RLS enabled and anon/authenticated Data API access revoked on schema public."
        )
        return 0
    except Exception as exc:
        print(f"ERROR applying Supabase exposure hardening: {redact_secrets(str(exc))}")
        return 1
    finally:
        engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
