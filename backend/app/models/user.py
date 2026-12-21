"""User ORM model."""

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum as SAEnum,
    ForeignKey,
    Index,
    String,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship, validates

from app.core.database import Base
from app.models.enums import AccountStatus, UserRole
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin, enum_values

if TYPE_CHECKING:
    from app.models.department import Department
    from app.models.email_verification_token import EmailVerificationToken
    from app.models.institution import Institution
    from app.models.login_history import LoginHistory
    from app.models.refresh_token import RefreshToken
    from app.models.staff_profile import StaffProfile
    from app.models.student_profile import StudentProfile


class User(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Platform user account scoped to an institution (except super_admin)."""

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "(role = 'super_admin' AND institution_id IS NULL) OR "
            "(role != 'super_admin' AND institution_id IS NOT NULL)",
            name="ck_users_institution_scope",
        ),
        Index("ix_users_institution_role", "institution_id", "role"),
        Index("ix_users_institution_status", "institution_id", "status"),
    )

    institution_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    role: Mapped[UserRole] = mapped_column(
        SAEnum(
            UserRole,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
        index=True,
    )
    status: Mapped[AccountStatus] = mapped_column(
        SAEnum(
            AccountStatus,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
        default=AccountStatus.PENDING_VERIFICATION,
        index=True,
    )
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    email: Mapped[str] = mapped_column(
        String(320),
        unique=True,
        nullable=False,
        index=True,
    )
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    email_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_demo: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
        index=True,
    )
    is_evaluation: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
        index=True,
    )
    department_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("departments.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    profile_picture_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    consented_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    ai_redacted_llm_consent: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
    )
    ai_redacted_llm_consented_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    optional_analytics_consent: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
    )
    optional_analytics_consented_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    is_minor: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
        index=True,
    )
    guardian_consent_confirmed: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
    )
    guardian_email: Mapped[str | None] = mapped_column(String(320), nullable=True)
    consent_withdrawn_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    erased_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    last_login_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    institution: Mapped["Institution | None"] = relationship(back_populates="users")
    department: Mapped["Department | None"] = relationship(back_populates="users")
    student_profile: Mapped["StudentProfile | None"] = relationship(
        back_populates="user",
        uselist=False,
        cascade="all, delete-orphan",
    )
    staff_profile: Mapped["StaffProfile | None"] = relationship(
        back_populates="user",
        uselist=False,
        cascade="all, delete-orphan",
    )
    email_verification_tokens: Mapped[list["EmailVerificationToken"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
    refresh_tokens: Mapped[list["RefreshToken"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
    login_history: Mapped[list["LoginHistory"]] = relationship(back_populates="user")

    @validates("email")
    def _normalize_email(self, _key: str, value: str) -> str:
        """Store user email addresses normalized to lowercase."""
        return value.strip().lower()
