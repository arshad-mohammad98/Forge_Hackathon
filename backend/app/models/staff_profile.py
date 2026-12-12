"""Staff profile ORM model for faculty and institution administrators."""

from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.mixins import TimestampMixin

if TYPE_CHECKING:
    from app.models.user import User


class StaffProfile(TimestampMixin, Base):
    """Employment metadata shared by faculty and administrator users."""

    __tablename__ = "staff_profiles"

    user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    employee_id: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
        index=True,
    )
    designation: Mapped[str] = mapped_column(String(128), nullable=False)

    user: Mapped["User"] = relationship(back_populates="staff_profile")
