"""add demo_workspaces table and is_demo isolation flags

Revision ID: c3e1d9a48f21
Revises: a95b555c370e
Create Date: 2026-12-17 18:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "c3e1d9a48f21"
down_revision: Union[str, Sequence[str], None] = "a95b555c370e"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema with demo workspace isolation tables and flags."""
    op.add_column(
        "institutions",
        sa.Column(
            "is_demo",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.create_index("ix_institutions_is_demo", "institutions", ["is_demo"], unique=False)

    op.add_column(
        "users",
        sa.Column(
            "is_demo",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.create_index("ix_users_is_demo", "users", ["is_demo"], unique=False)

    op.create_table(
        "demo_workspaces",
        sa.Column("institution_id", sa.String(length=36), nullable=False),
        sa.Column("session_hash", sa.String(length=64), nullable=False),
        sa.Column("student_user_id", sa.String(length=36), nullable=False),
        sa.Column("faculty_user_id", sa.String(length=36), nullable=False),
        sa.Column("admin_user_id", sa.String(length=36), nullable=False),
        sa.Column("current_role", sa.String(length=32), nullable=False),
        sa.Column("session_version", sa.Integer(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_activity_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["admin_user_id"],
            ["users.id"],
            name="fk_demo_workspaces_admin_user_id_users",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["faculty_user_id"],
            ["users.id"],
            name="fk_demo_workspaces_faculty_user_id_users",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["institution_id"],
            ["institutions.id"],
            name="fk_demo_workspaces_institution_id_institutions",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["student_user_id"],
            ["users.id"],
            name="fk_demo_workspaces_student_user_id_users",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("institution_id", name="uq_demo_workspaces_institution_id"),
        sa.UniqueConstraint("session_hash", name="uq_demo_workspaces_session_hash"),
    )
    op.create_index(
        "ix_demo_workspaces_active_expires",
        "demo_workspaces",
        ["is_active", "expires_at"],
        unique=False,
    )
    op.create_index(
        "ix_demo_workspaces_expires_at",
        "demo_workspaces",
        ["expires_at"],
        unique=False,
    )
    op.create_index(
        "ix_demo_workspaces_institution_id",
        "demo_workspaces",
        ["institution_id"],
        unique=False,
    )
    op.create_index(
        "ix_demo_workspaces_is_active",
        "demo_workspaces",
        ["is_active"],
        unique=False,
    )
    op.create_index(
        "ix_demo_workspaces_session_hash",
        "demo_workspaces",
        ["session_hash"],
        unique=False,
    )


def downgrade() -> None:
    """Revert demo_workspaces table and is_demo columns."""
    op.drop_index("ix_demo_workspaces_session_hash", table_name="demo_workspaces")
    op.drop_index("ix_demo_workspaces_is_active", table_name="demo_workspaces")
    op.drop_index("ix_demo_workspaces_institution_id", table_name="demo_workspaces")
    op.drop_index("ix_demo_workspaces_expires_at", table_name="demo_workspaces")
    op.drop_index("ix_demo_workspaces_active_expires", table_name="demo_workspaces")
    op.drop_table("demo_workspaces")

    op.drop_index("ix_users_is_demo", table_name="users")
    op.drop_column("users", "is_demo")

    op.drop_index("ix_institutions_is_demo", table_name="institutions")
    op.drop_column("institutions", "is_demo")
