"""Institution ORM model."""

from typing import TYPE_CHECKING

from sqlalchemy import Boolean, String, false
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin

if TYPE_CHECKING:
    from app.models.admin_invitation import AdminInvitation
    from app.models.audit_log import AuditLog
    from app.models.demo_workspace import DemoWorkspace
    from app.models.department import Department
    from app.models.incident import Incident
    from app.models.user import User


class Institution(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Educational institution tenant boundary."""

    __tablename__ = "institutions"

    name: Mapped[str] = mapped_column(String(255), nullable=False)
    code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    email_domain: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    is_demo: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
        index=True,
    )

    departments: Mapped[list["Department"]] = relationship(
        back_populates="institution",
        cascade="all, delete-orphan",
    )
    users: Mapped[list["User"]] = relationship(back_populates="institution")
    admin_invitations: Mapped[list["AdminInvitation"]] = relationship(
        back_populates="institution",
        cascade="all, delete-orphan",
    )
    audit_logs: Mapped[list["AuditLog"]] = relationship(back_populates="institution")
    incidents: Mapped[list["Incident"]] = relationship(back_populates="institution")
    demo_workspace: Mapped["DemoWorkspace | None"] = relationship(
        back_populates="institution",
        uselist=False,
    )
