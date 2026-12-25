"""add m9 awareness progress, quiz attempts, and preferences tables

Revision ID: 9c2d4e8a1b07
Revises: 7b4e9d2c1a05
Create Date: 2026-12-25 20:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "9c2d4e8a1b07"
down_revision: Union[str, Sequence[str], None] = "7b4e9d2c1a05"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create Module M9 learner awareness persistence tables with PostgreSQL RLS."""
    op.create_table(
        "awareness_module_progress",
        sa.Column("institution_id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("module_slug", sa.String(length=48), nullable=False),
        sa.Column(
            "lesson_completed",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
        sa.Column("lesson_completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("best_score", sa.Integer(), nullable=True),
        sa.Column("latest_score", sa.Integer(), nullable=True),
        sa.Column("total_questions", sa.Integer(), nullable=False, server_default="6"),
        sa.Column("attempt_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "passed",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
        sa.Column("missed_topics_json", sa.JSON(), nullable=False),
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "module_slug", name="uq_awareness_prog_user_mod"),
    )
    op.create_index(
        "ix_awareness_module_progress_institution_id",
        "awareness_module_progress",
        ["institution_id"],
        unique=False,
    )
    op.create_index(
        "ix_awareness_module_progress_user_id",
        "awareness_module_progress",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_awareness_prog_inst_mod",
        "awareness_module_progress",
        ["institution_id", "module_slug"],
        unique=False,
    )

    op.create_table(
        "awareness_quiz_attempts",
        sa.Column("institution_id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("module_slug", sa.String(length=48), nullable=False),
        sa.Column("submission_idempotency_key", sa.String(length=64), nullable=True),
        sa.Column("score", sa.Integer(), nullable=False),
        sa.Column("total_questions", sa.Integer(), nullable=False),
        sa.Column("score_pct", sa.Float(), nullable=False),
        sa.Column("passed", sa.Boolean(), nullable=False),
        sa.Column("answers_json", sa.JSON(), nullable=False),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id",
            "module_slug",
            "submission_idempotency_key",
            name="uq_awareness_attempt_idemp",
        ),
    )
    op.create_index(
        "ix_awareness_quiz_attempts_institution_id",
        "awareness_quiz_attempts",
        ["institution_id"],
        unique=False,
    )
    op.create_index(
        "ix_awareness_quiz_attempts_user_id",
        "awareness_quiz_attempts",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_awareness_att_user_mod_ts",
        "awareness_quiz_attempts",
        ["user_id", "module_slug", "submitted_at"],
        unique=False,
    )
    op.create_index(
        "ix_awareness_att_inst_mod",
        "awareness_quiz_attempts",
        ["institution_id", "module_slug"],
        unique=False,
    )

    op.create_table(
        "awareness_preferences",
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("institution_id", sa.String(length=36), nullable=False),
        sa.Column("selected_topics_json", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id"),
    )
    op.create_index(
        "ix_awareness_preferences_institution_id",
        "awareness_preferences",
        ["institution_id"],
        unique=False,
    )

    if op.get_bind().dialect.name == "postgresql":
        op.execute(
            """
            DO $$
            DECLARE
                m9_tables TEXT[] := ARRAY[
                    'awareness_module_progress',
                    'awareness_quiz_attempts',
                    'awareness_preferences'
                ];
                tbl_name TEXT;
                has_anon BOOLEAN;
                has_authenticated BOOLEAN;
            BEGIN
                SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') INTO has_anon;
                SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') INTO has_authenticated;

                FOREACH tbl_name IN ARRAY m9_tables
                LOOP
                    EXECUTE format('ALTER TABLE IF EXISTS public.%I ENABLE ROW LEVEL SECURITY;', tbl_name);
                    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC;', tbl_name);
                    IF has_anon THEN
                        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon;', tbl_name);
                    END IF;
                    IF has_authenticated THEN
                        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated;', tbl_name);
                    END IF;
                END LOOP;
            END $$;
            """
        )


def downgrade() -> None:
    """Drop Module M9 learner awareness persistence tables."""
    op.drop_index("ix_awareness_preferences_institution_id", table_name="awareness_preferences")
    op.drop_table("awareness_preferences")

    op.drop_index("ix_awareness_att_inst_mod", table_name="awareness_quiz_attempts")
    op.drop_index("ix_awareness_att_user_mod_ts", table_name="awareness_quiz_attempts")
    op.drop_index("ix_awareness_quiz_attempts_user_id", table_name="awareness_quiz_attempts")
    op.drop_index("ix_awareness_quiz_attempts_institution_id", table_name="awareness_quiz_attempts")
    op.drop_table("awareness_quiz_attempts")

    op.drop_index("ix_awareness_prog_inst_mod", table_name="awareness_module_progress")
    op.drop_index("ix_awareness_module_progress_user_id", table_name="awareness_module_progress")
    op.drop_index("ix_awareness_module_progress_institution_id", table_name="awareness_module_progress")
    op.drop_table("awareness_module_progress")
