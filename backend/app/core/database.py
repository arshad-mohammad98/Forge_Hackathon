"""SQLAlchemy database engine, session factory, and declarative base."""

from collections.abc import Generator
from typing import Any

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import settings

_db_url = settings.normalized_database_url
_is_sqlite = _db_url.startswith("sqlite")
_is_psycopg = _db_url.startswith("postgresql+psycopg")

# SQLite requires check_same_thread=False for FastAPI request concurrency.
# psycopg3 disables automatic server-side prepared statements (`prepare_threshold=None`)
# so both Supabase Session Pooler (5432) and Transaction Pooler (6543, PgBouncer) work reliably.
connect_args: dict[str, Any] = {}
engine_kwargs: dict[str, Any]
if _is_sqlite:
    connect_args["check_same_thread"] = False
    engine_kwargs = {"connect_args": connect_args}
else:
    if _is_psycopg:
        connect_args["prepare_threshold"] = None
        connect_args["connect_timeout"] = 5
        connect_args["keepalives"] = 1
        connect_args["keepalives_idle"] = 20
        connect_args["keepalives_interval"] = 10
        connect_args["keepalives_count"] = 3
    engine_kwargs = {
        "connect_args": connect_args,
        # Avoid paying an extra cross-region SELECT 1 RTT on every active checkout;
        # short pool recycle + TCP keepalives refresh idle sockets cleanly.
        "pool_pre_ping": False,
        "pool_timeout": 10,
        "pool_size": max(1, settings.DB_POOL_SIZE),
        "max_overflow": max(0, settings.DB_MAX_OVERFLOW),
        "pool_recycle": min(90, max(30, settings.DB_POOL_RECYCLE)),
    }

engine = create_engine(_db_url, **engine_kwargs)


@event.listens_for(engine, "connect")
def _set_sqlite_pragma(dbapi_connection: object, _connection_record: object) -> None:
    """Ensure SQLite enforces foreign key constraints like PostgreSQL."""
    if _is_sqlite and type(dbapi_connection).__module__.startswith("sqlite3"):
        cursor = dbapi_connection.cursor()  # type: ignore[attr-defined]
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    """Base class for SQLAlchemy ORM models."""


def get_db() -> Generator[Session, None, None]:
    """Yield a database session per request and ensure cleanup."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
