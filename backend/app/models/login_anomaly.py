"""Login anomaly detection ORM model for institutional security review."""

from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import DateTime, Enum as SAEnum, ForeignKey, Index, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import AnomalyStatus
from app.models.mixins import UUIDPrimaryKeyMixin, enum_values, utc_now

if TYPE_CHECKING:
    from app.models.institution import Institution
    from app.models.user import User


class LoginAnomaly(UUIDPrimaryKeyMixin, Base):
    """Advisory login anomaly flagged for human admin review (never triggers auto-locks)."""

    __tablename__ = "login_anomalies"
    __table_args__ = (
        Index("ix_login_anomalies_inst_status", "institution_id", "status"),
        Index("ix_login_anomalies_inst_detected", "institution_id", "detected_at"),
        Index("ix_login_anomalies_user_detected", "user_id", "detected_at"),
    )

    institution_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    email_attempted: Mapped[str] = mapped_column(String(320), nullable=False, index=True)
    anomaly_score: Mapped[int] = mapped_column(Integer, nullable=False)
    signals: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    status: Mapped[AnomalyStatus] = mapped_column(
        SAEnum(
            AnomalyStatus,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
        default=AnomalyStatus.OPEN,
        index=True,
    )
    detected_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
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
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)

    institution: Mapped["Institution"] = relationship(foreign_keys=[institution_id])
    user: Mapped["User | None"] = relationship(foreign_keys=[user_id])
    reviewer: Mapped["User | None"] = relationship(foreign_keys=[reviewed_by])
