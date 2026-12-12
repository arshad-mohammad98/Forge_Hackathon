"""Department ORM model."""

from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin

if TYPE_CHECKING:
    from app.models.institution import Institution
    from app.models.user import User


class Department(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Academic or administrative department scoped to an institution."""

    __tablename__ = "departments"
    __table_args__ = (
        UniqueConstraint(
            "institution_id",
            "name",
            name="uq_departments_institution_name",
        ),
    )

    institution_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)

    institution: Mapped["Institution"] = relationship(back_populates="departments")
    users: Mapped[list["User"]] = relationship(back_populates="department")
