"""Unit and integration tests for security helpers, ORM models, and dev seeding."""

from collections.abc import Generator

import pytest
from passlib.context import CryptContext
from sqlalchemy import create_engine, event, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from app.core.database import Base
from app.core.security import hash_password, hash_token, verify_password
from app.models import (
    AccountStatus,
    AdminInvitation,
    Department,
    Institution,
    StaffProfile,
    StudentProfile,
    User,
    UserRole,
)
from scripts.seed_dev import seed_dev_data


@pytest.fixture()
def db_session() -> Generator[Session, None, None]:
    """Create a fresh in-memory SQLite database and yield a session per test."""
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
    )

    @event.listens_for(engine, "connect")
    def _enable_fk(dbapi_conn: object, _record: object) -> None:
        cursor = dbapi_conn.cursor()  # type: ignore[attr-defined]
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    session = TestingSession()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


def test_password_hashing_and_verification() -> None:
    """Verify Argon2 hashing, verification, mismatch rejection, and bcrypt fallback."""
    plain = "CampusSec!2026"
    hashed = hash_password(plain)

    assert hashed != plain
    assert hashed.startswith("$argon2")
    assert verify_password(plain, hashed) is True
    assert verify_password("WrongPassword!2026", hashed) is False
    assert verify_password("", hashed) is False

    # Verify bcrypt fallback remains supported for legacy hashes.
    bcrypt_hash = CryptContext(schemes=["bcrypt"]).hash(plain)
    assert verify_password(plain, bcrypt_hash) is True
    assert verify_password("WrongPassword!2026", bcrypt_hash) is False

    # Verify deterministic SHA-256 token hashing.
    raw_token = "sample-invite-token"
    digest = hash_token(raw_token)
    assert digest != raw_token
    assert len(digest) == 64
    assert digest == hash_token(raw_token)


def test_unique_email_constraint_enforced(db_session: Session) -> None:
    """Verify duplicate email (case-insensitive) violates the unique constraint."""
    inst = Institution(
        name="Test College",
        code="TEST",
        email_domain="test.edu",
        is_active=True,
    )
    db_session.add(inst)
    db_session.flush()

    user_one = User(
        institution_id=inst.id,
        role=UserRole.STUDENT,
        status=AccountStatus.ACTIVE,
        full_name="Alice Student",
        email="Alice@Test.EDU",
        password_hash=hash_password("ValidPass!123"),
        email_verified=True,
    )
    db_session.add(user_one)
    db_session.commit()

    # Stored email must be normalized to lowercase.
    assert user_one.email == "alice@test.edu"

    duplicate = User(
        institution_id=inst.id,
        role=UserRole.FACULTY,
        status=AccountStatus.ACTIVE,
        full_name="Bob Duplicate",
        email="alice@test.edu",
        password_hash=hash_password("OtherPass!456"),
        email_verified=True,
    )
    db_session.add(duplicate)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_seed_dev_is_idempotent(db_session: Session) -> None:
    """Verify running seed_dev_data twice creates expected rows with no duplicates."""
    first = seed_dev_data(db_session, "SyntheticSeedPass!123")
    assert first.institutions_created == 2
    assert first.departments_created == 9
    assert first.users_created == 4
    assert first.invitation_created is True
    assert first.plain_invitation_code is not None

    second = seed_dev_data(db_session, "SyntheticSeedPass!123")
    assert second.institutions_created == 0
    assert second.departments_created == 0
    assert second.users_created == 0
    assert second.invitation_created is False
    assert second.plain_invitation_code is None

    assert db_session.scalar(select(func.count(Institution.id))) == 2
    assert db_session.scalar(select(func.count(Department.id))) == 9
    assert db_session.scalar(select(func.count(User.id))) == 4
    assert db_session.scalar(select(func.count(StudentProfile.user_id))) == 1
    assert db_session.scalar(select(func.count(StaffProfile.user_id))) == 2
    assert db_session.scalar(select(func.count(AdminInvitation.id))) == 1

    invite = db_session.scalar(select(AdminInvitation))
    assert invite is not None
    assert invite.code_hash == hash_token(first.plain_invitation_code)
    assert invite.used_at is None

    super_admin = db_session.scalar(
        select(User).where(User.role == UserRole.SUPER_ADMIN)
    )
    assert super_admin is not None
    assert super_admin.institution_id is None
    assert super_admin.status == AccountStatus.ACTIVE
    assert super_admin.email_verified is True
