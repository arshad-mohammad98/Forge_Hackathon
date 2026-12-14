"""User threat scan result ORM model storing only bounded previews and SHA-256 hashes."""

from typing import TYPE_CHECKING, Any

from sqlalchemy import Enum as SAEnum, ForeignKey, Index, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import ScanInputType
from app.models.mixins import CreatedAtMixin, UUIDPrimaryKeyMixin, enum_values

if TYPE_CHECKING:
    from app.models.institution import Institution
    from app.models.user import User


class ScanResult(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    """Persisted standalone link/message threat scan record scoped to user & institution."""

    __tablename__ = "scan_results"
    __table_args__ = (
        Index("ix_scan_results_user_created", "user_id", "created_at"),
        Index("ix_scan_results_inst_created", "institution_id", "created_at"),
    )

    institution_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    input_type: Mapped[ScanInputType] = mapped_column(
        SAEnum(
            ScanInputType,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
    )
    # Never persist full submitted messages/URLs; store a 200-char preview + digest only.
    input_preview: Mapped[str] = mapped_column(String(200), nullable=False)
    input_sha256: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    category: Mapped[str | None] = mapped_column(String(32), nullable=True)
    risk_score: Mapped[int] = mapped_column(Integer, nullable=False)
    threat_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    classification: Mapped[str] = mapped_column(String(32), nullable=False)
    signals: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    model_version: Mapped[str] = mapped_column(String(128), nullable=False)

    institution: Mapped["Institution | None"] = relationship(foreign_keys=[institution_id])
    user: Mapped["User"] = relationship(foreign_keys=[user_id])
