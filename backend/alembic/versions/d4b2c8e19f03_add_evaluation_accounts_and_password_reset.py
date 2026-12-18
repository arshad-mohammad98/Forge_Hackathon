"""add evaluation institution policy flags and password_reset_tokens table

Revision ID: d4b2c8e19f03
Revises: c3e1d9a48f21
Create Date: 2026-12-18 14:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "d4b2c8e19f03"
down_revision: Union[str, Sequence[str], None] = "c3e1d9a48f21"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema with evaluation registration policy flags and password reset tokens."""
    op.add_column(
        "institutions",
        sa.Column(
            "institution_type",
            sa.String(length=32),
            nullable=False,
            server_default="standard",
        ),
    )
    op.create_index(
        "ix_institutions_institution_type",
        "institutions",
        ["institution_type"],
        unique=False,
    )

    institutions_table = sa.table(
        "institutions",
        sa.column("is_demo", sa.Boolean()),
        sa.column("institution_type", sa.String(length=32)),
    )
    op.execute(
        institutions_table.update()
        .where(institutions_table.c.is_demo.is_(True))
        .values(institution_type="demo")
    )

    op.add_column(
        "institutions",
        sa.Column(
            "is_evaluation",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.create_index(
        "ix_institutions_is_evaluation",
        "institutions",
        ["is_evaluation"],
        unique=False,
    )

    op.add_column(
        "users",
        sa.Column(
            "is_evaluation",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.create_index("ix_users_is_evaluation", "users", ["is_evaluation"], unique=False)

    op.create_table(
        "password_reset_tokens",
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_password_reset_tokens_user_id_users",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token_hash", name="uq_password_reset_tokens_token_hash"),
    )
    op.create_index(
        "ix_password_reset_tokens_user_id",
        "password_reset_tokens",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_password_reset_tokens_token_hash",
        "password_reset_tokens",
        ["token_hash"],
        unique=False,
    )


def downgrade() -> None:
    """Revert evaluation registration schema additions and password reset tokens."""
    op.drop_index("ix_password_reset_tokens_token_hash", table_name="password_reset_tokens")
    op.drop_index("ix_password_reset_tokens_user_id", table_name="password_reset_tokens")
    op.drop_table("password_reset_tokens")

    op.drop_index("ix_users_is_evaluation", table_name="users")
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("is_evaluation")

    op.drop_index("ix_institutions_is_evaluation", table_name="institutions")
    op.drop_index("ix_institutions_institution_type", table_name="institutions")
    with op.batch_alter_table("institutions") as batch_op:
        batch_op.drop_column("is_evaluation")
        batch_op.drop_column("institution_type")
