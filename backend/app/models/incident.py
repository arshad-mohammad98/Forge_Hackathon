"""Incident ORM model."""

from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    DateTime,
    Enum as SAEnum,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import (
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    ResolutionOutcome,
)
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin, enum_values

if TYPE_CHECKING:
    from app.models.department import Department
    from app.models.incident_attachment import IncidentAttachment
    from app.models.incident_event import IncidentEvent
    from app.models.incident_note import IncidentNote
    from app.models.institution import Institution
    from app.models.user import User


class Incident(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Cybersecurity incident report scoped strictly to one institution."""

    __tablename__ = "incidents"
    __table_args__ = (
        UniqueConstraint(
            "institution_id",
            "reference",
            name="uq_incidents_institution_reference",
        ),
        Index("ix_incidents_institution_status", "institution_id", "status"),
        Index("ix_incidents_institution_created", "institution_id", "created_at"),
        Index("ix_incidents_reporter_id", "reporter_id"),
    )

    institution_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    reference: Mapped[str] = mapped_column(String(32), nullable=False)
    reporter_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    department_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("departments.id", ondelete="SET NULL"),
        nullable=True,
    )
    type: Mapped[IncidentType] = mapped_column(
        SAEnum(
            IncidentType,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
    )
    description: Mapped[str] = mapped_column(Text, nullable=False)
    suspicious_url: Mapped[str | None] = mapped_column(String(2048), nullable=True)
    severity: Mapped[IncidentSeverity] = mapped_column(
        SAEnum(
            IncidentSeverity,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
    )
    status: Mapped[IncidentStatus] = mapped_column(
        SAEnum(
            IncidentStatus,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
        default=IncidentStatus.NEW,
    )
    assignee_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    resolution_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    resolution_outcome: Mapped[ResolutionOutcome | None] = mapped_column(
        SAEnum(
            ResolutionOutcome,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=True,
    )
    resolved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    closed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    # AI triage columns populated in P3 (fail-open; never block submission).
    category: Mapped[str | None] = mapped_column(String(32), nullable=True)
    ai_risk_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    threat_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    ai_classification: Mapped[str | None] = mapped_column(String(64), nullable=True)
    ai_signals: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    ai_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    ai_model_version: Mapped[str | None] = mapped_column(String(128), nullable=True)

    institution: Mapped["Institution"] = relationship(back_populates="incidents")
    reporter: Mapped["User"] = relationship(foreign_keys=[reporter_id])
    assignee: Mapped["User | None"] = relationship(foreign_keys=[assignee_id])
    department: Mapped["Department | None"] = relationship()
    attachments: Mapped[list["IncidentAttachment"]] = relationship(
        back_populates="incident",
        cascade="all, delete-orphan",
        order_by="IncidentAttachment.created_at",
    )
    notes: Mapped[list["IncidentNote"]] = relationship(
        back_populates="incident",
        cascade="all, delete-orphan",
        order_by="IncidentNote.created_at",
    )
    events: Mapped[list["IncidentEvent"]] = relationship(
        back_populates="incident",
        cascade="all, delete-orphan",
        order_by="IncidentEvent.created_at",
    )
