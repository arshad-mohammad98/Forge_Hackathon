"""Module M9 SQLAlchemy models for learner awareness progress, quiz attempts, and preferences."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    UniqueConstraint,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin, utc_now


class AwarenessModuleProgress(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Per-user, per-module completion and quiz score summary inside an institution."""

    __tablename__ = "awareness_module_progress"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "module_slug",
            name="uq_awareness_prog_user_mod",
        ),
        Index(
            "ix_awareness_prog_inst_mod",
            "institution_id",
            "module_slug",
        ),
    )

    institution_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    module_slug: Mapped[str] = mapped_column(String(48), nullable=False)
    lesson_completed: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
    )
    lesson_completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    best_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    latest_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    total_questions: Mapped[int] = mapped_column(Integer, nullable=False, default=6)
    attempt_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    passed: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
    )
    missed_topics_json: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )


class AwarenessQuizAttempt(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Server-graded knowledge check attempt history scoped by user and institution."""

    __tablename__ = "awareness_quiz_attempts"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "module_slug",
            "submission_idempotency_key",
            name="uq_awareness_attempt_idemp",
        ),
        Index(
            "ix_awareness_att_user_mod_ts",
            "user_id",
            "module_slug",
            "submitted_at",
        ),
        Index(
            "ix_awareness_att_inst_mod",
            "institution_id",
            "module_slug",
        ),
    )

    institution_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    module_slug: Mapped[str] = mapped_column(String(48), nullable=False)
    submission_idempotency_key: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
    )
    score: Mapped[int] = mapped_column(Integer, nullable=False)
    total_questions: Mapped[int] = mapped_column(Integer, nullable=False)
    score_pct: Mapped[float] = mapped_column(Float, nullable=False)
    passed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    answers_json: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    submitted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
    )


class AwarenessPreference(TimestampMixin, Base):
    """Optional learner-selected topic interests respected only with active privacy consent."""

    __tablename__ = "awareness_preferences"

    user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    institution_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    selected_topics_json: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
