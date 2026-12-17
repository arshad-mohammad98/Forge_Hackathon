"""Server-managed isolated workspace ORM model for the Judge Demo Environment."""

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum as SAEnum,
    ForeignKey,
    Index,
    Integer,
    String,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import UserRole
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin, enum_values, utc_now

if TYPE_CHECKING:
    from app.models.institution import Institution
    from app.models.user import User


class DemoWorkspace(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Isolated synthetic workspace bound 1:1 to a single judge browser session."""

    __tablename__ = "demo_workspaces"
    __table_args__ = (
        Index("ix_demo_workspaces_active_expires", "is_active", "expires_at"),
    )

    institution_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
        index=True,
    )
    # SHA-256 hex digest of the unpredictable httpOnly demo_session cookie token.
    session_hash: Mapped[str] = mapped_column(
        String(64),
        unique=True,
        nullable=False,
        index=True,
    )
    student_user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    faculty_user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    admin_user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    current_role: Mapped[UserRole] = mapped_column(
        SAEnum(
            UserRole,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
    )
    # Monotonic epoch incremented on start, role switch, reset, or exit so old JWTs fail immediately.
    session_version: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        index=True,
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        index=True,
    )
    last_activity_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
    )

    institution: Mapped["Institution"] = relationship(
        back_populates="demo_workspace",
        foreign_keys=[institution_id],
    )
    student_user: Mapped["User"] = relationship(foreign_keys=[student_user_id])
    faculty_user: Mapped["User"] = relationship(foreign_keys=[faculty_user_id])
    admin_user: Mapped["User"] = relationship(foreign_keys=[admin_user_id])

    def user_id_for_role(self, role: UserRole) -> str | None:
        """Resolve the synthetic user ID mapped to a permitted demo role."""
        if role == UserRole.STUDENT:
            return self.student_user_id
        if role == UserRole.FACULTY:
            return self.faculty_user_id
        if role == UserRole.ADMIN:
            return self.admin_user_id
        return None
