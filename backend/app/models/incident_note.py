"""Incident note ORM model."""

from typing import TYPE_CHECKING

from sqlalchemy import Enum as SAEnum, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import NoteVisibility
from app.models.mixins import CreatedAtMixin, UUIDPrimaryKeyMixin, enum_values

if TYPE_CHECKING:
    from app.models.incident import Incident
    from app.models.user import User


class IncidentNote(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    """Plain-text note attached to an incident with strict visibility control."""

    __tablename__ = "incident_notes"
    __table_args__ = (
        Index("ix_incident_notes_incident_created", "incident_id", "created_at"),
        Index("ix_incident_notes_incident_visibility", "incident_id", "visibility"),
    )

    incident_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("incidents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    institution_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    author_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)
    visibility: Mapped[NoteVisibility] = mapped_column(
        SAEnum(
            NoteVisibility,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
    )

    incident: Mapped["Incident"] = relationship(back_populates="notes")
    author: Mapped["User"] = relationship(foreign_keys=[author_id])
