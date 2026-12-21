"""Privacy consent ledger and DPDP grievance request ORM models."""

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import Boolean, DateTime, Enum as SAEnum, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import GrievanceStatus, PrivacyRequestCategory
from app.models.mixins import (
    CreatedAtMixin,
    TimestampMixin,
    UUIDPrimaryKeyMixin,
    enum_values,
)

if TYPE_CHECKING:
    from app.models.institution import Institution
    from app.models.user import User


class ConsentRecord(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    """Append-only record of explicit consent grants, updates, and withdrawals."""

    __tablename__ = "consent_records"
    __table_args__ = (
        Index("ix_consent_records_user_created", "user_id", "created_at"),
        Index("ix_consent_records_inst_purpose", "institution_id", "purpose"),
    )

    user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    institution_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    purpose: Mapped[str] = mapped_column(String(64), nullable=False)
    granted: Mapped[bool] = mapped_column(Boolean, nullable=False)
    policy_version: Mapped[str] = mapped_column(String(32), nullable=False)
    source: Mapped[str] = mapped_column(String(64), nullable=False)

    user: Mapped["User"] = relationship(foreign_keys=[user_id])
    institution: Mapped["Institution | None"] = relationship(
        foreign_keys=[institution_id]
    )


class PrivacyGrievance(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Data Principal privacy rights inquiry or grievance ticket."""

    __tablename__ = "privacy_grievances"
    __table_args__ = (
        Index("ix_privacy_grievances_inst_status", "institution_id", "status"),
        Index("ix_privacy_grievances_user_created", "user_id", "created_at"),
    )

    reference: Mapped[str] = mapped_column(
        String(32),
        unique=True,
        nullable=False,
        index=True,
    )
    institution_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    contact_name: Mapped[str] = mapped_column(String(160), nullable=False)
    contact_email: Mapped[str] = mapped_column(String(320), nullable=False)
    category: Mapped[PrivacyRequestCategory] = mapped_column(
        SAEnum(
            PrivacyRequestCategory,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
    )
    details: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[GrievanceStatus] = mapped_column(
        SAEnum(
            GrievanceStatus,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
        default=GrievanceStatus.OPEN,
        index=True,
    )
    reviewed_by: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    resolution_note: Mapped[str | None] = mapped_column(Text, nullable=True)

    institution: Mapped["Institution | None"] = relationship(
        foreign_keys=[institution_id]
    )
    user: Mapped["User | None"] = relationship(foreign_keys=[user_id])
    reviewer: Mapped["User | None"] = relationship(foreign_keys=[reviewed_by])
