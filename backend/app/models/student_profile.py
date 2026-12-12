"""Student profile ORM model."""

from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.mixins import TimestampMixin

if TYPE_CHECKING:
    from app.models.user import User


class StudentProfile(TimestampMixin, Base):
    """Academic metadata for student accounts."""

    __tablename__ = "student_profiles"

    user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    # Per-institution uniqueness is enforced in the service layer; plain index here.
    enrollment_number: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
        index=True,
    )
    course: Mapped[str] = mapped_column(String(255), nullable=False)
    current_year: Mapped[str] = mapped_column(String(64), nullable=False)
    semester: Mapped[str] = mapped_column(String(64), nullable=False)

    user: Mapped["User"] = relationship(back_populates="student_profile")
