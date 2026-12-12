"""Audit log ORM model."""

from typing import TYPE_CHECKING, Any

from sqlalchemy import JSON, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.mixins import CreatedAtMixin, UUIDPrimaryKeyMixin

if TYPE_CHECKING:
    from app.models.institution import Institution
    from app.models.user import User


class AuditLog(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    """Immutable audit log entry for consequential security and admin actions."""

    __tablename__ = "audit_logs"
    __table_args__ = (
        Index("ix_audit_logs_institution_created", "institution_id", "created_at"),
        Index("ix_audit_logs_action", "action"),
    )

    institution_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="SET NULL"),
        nullable=True,
    )
    actor_user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    action: Mapped[str] = mapped_column(String(128), nullable=False)
    entity_type: Mapped[str] = mapped_column(String(64), nullable=False)
    entity_id: Mapped[str] = mapped_column(String(64), nullable=False)
    # Mapped to DB column "metadata" to avoid colliding with Base.metadata.
    metadata_json: Mapped[dict[str, Any]] = mapped_column(
        "metadata",
        JSON,
        nullable=False,
        default=dict,
    )
    ip_address: Mapped[str | None] = mapped_column(String(45), nullable=True)

    institution: Mapped["Institution | None"] = relationship(back_populates="audit_logs")
    actor: Mapped["User | None"] = relationship(foreign_keys=[actor_user_id])
