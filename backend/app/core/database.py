"""SQLAlchemy database engine, session factory, and declarative base."""

from collections.abc import Generator

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import settings

_db_url = settings.normalized_database_url
_is_sqlite = _db_url.startswith("sqlite")

# SQLite requires check_same_thread=False for FastAPI request concurrency;
# PostgreSQL uses pool_pre_ping to recover cleanly from dropped connections.
connect_args = {"check_same_thread": False} if _is_sqlite else {}
engine_kwargs = {"connect_args": connect_args} if _is_sqlite else {"connect_args": connect_args, "pool_pre_ping": True}

engine = create_engine(_db_url, **engine_kwargs)


@event.listens_for(Engine, "connect")
def _set_sqlite_pragma(dbapi_connection: object, _connection_record: object) -> None:
    """Ensure SQLite enforces foreign key constraints like PostgreSQL."""
    if _is_sqlite:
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
