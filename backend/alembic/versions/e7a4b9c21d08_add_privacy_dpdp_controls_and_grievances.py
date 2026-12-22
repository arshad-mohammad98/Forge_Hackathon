"""add privacy dpdp controls consent ledger and grievance tables

Revision ID: e7a4b9c21d08
Revises: d4b2c8e19f03
Create Date: 2026-12-21 18:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "e7a4b9c21d08"
down_revision: Union[str, Sequence[str], None] = "d4b2c8e19f03"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add DPDP privacy preference columns on users plus consent_records & privacy_grievances."""
    op.add_column(
        "users",
        sa.Column(
            "ai_redacted_llm_consent",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.add_column(
        "users",
        sa.Column(
            "ai_redacted_llm_consented_at",
            sa.DateTime(timezone=True),
            nullable=True,
        ),
    )
    op.add_column(
        "users",
        sa.Column(
            "optional_analytics_consent",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.add_column(
        "users",
        sa.Column(
            "optional_analytics_consented_at",
            sa.DateTime(timezone=True),
            nullable=True,
        ),
    )
    op.add_column(
        "users",
        sa.Column(
            "is_minor",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.create_index("ix_users_is_minor", "users", ["is_minor"], unique=False)
    op.add_column(
        "users",
        sa.Column(
            "guardian_consent_confirmed",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.add_column(
        "users",
        sa.Column("guardian_email", sa.String(length=320), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column("consent_withdrawn_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column("erased_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "consent_records",
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("institution_id", sa.String(length=36), nullable=True),
        sa.Column("purpose", sa.String(length=64), nullable=False),
        sa.Column("granted", sa.Boolean(), nullable=False),
        sa.Column("policy_version", sa.String(length=32), nullable=False),
        sa.Column("source", sa.String(length=64), nullable=False),
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["institution_id"],
            ["institutions.id"],
            name="fk_consent_records_institution_id_institutions",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_consent_records_user_id_users",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_consent_records_user_id", "consent_records", ["user_id"], unique=False
    )
    op.create_index(
        "ix_consent_records_institution_id",
        "consent_records",
        ["institution_id"],
        unique=False,
    )
    op.create_index(
        "ix_consent_records_user_created",
        "consent_records",
        ["user_id", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_consent_records_inst_purpose",
        "consent_records",
        ["institution_id", "purpose"],
        unique=False,
    )

    op.create_table(
        "privacy_grievances",
        sa.Column("reference", sa.String(length=32), nullable=False),
        sa.Column("institution_id", sa.String(length=36), nullable=True),
        sa.Column("user_id", sa.String(length=36), nullable=True),
        sa.Column("contact_name", sa.String(length=160), nullable=False),
        sa.Column("contact_email", sa.String(length=320), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("details", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("reviewed_by", sa.String(length=36), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("resolution_note", sa.Text(), nullable=True),
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["institution_id"],
            ["institutions.id"],
            name="fk_privacy_grievances_institution_id_institutions",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["reviewed_by"],
            ["users.id"],
            name="fk_privacy_grievances_reviewed_by_users",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_privacy_grievances_user_id_users",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("reference", name="uq_privacy_grievances_reference"),
    )
    op.create_index(
        "ix_privacy_grievances_reference",
        "privacy_grievances",
        ["reference"],
        unique=False,
    )
    op.create_index(
        "ix_privacy_grievances_institution_id",
        "privacy_grievances",
        ["institution_id"],
        unique=False,
    )
    op.create_index(
        "ix_privacy_grievances_user_id",
        "privacy_grievances",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_privacy_grievances_status",
        "privacy_grievances",
        ["status"],
        unique=False,
    )
    op.create_index(
        "ix_privacy_grievances_inst_status",
        "privacy_grievances",
        ["institution_id", "status"],
        unique=False,
    )
    op.create_index(
        "ix_privacy_grievances_user_created",
        "privacy_grievances",
        ["user_id", "created_at"],
        unique=False,
    )

    if op.get_bind().dialect.name == "postgresql":
        op.execute(
            """
            DO $$
            DECLARE
                has_anon BOOLEAN;
                has_authenticated BOOLEAN;
            BEGIN
                ALTER TABLE IF EXISTS public.consent_records ENABLE ROW LEVEL SECURITY;
                ALTER TABLE IF EXISTS public.privacy_grievances ENABLE ROW LEVEL SECURITY;

                REVOKE ALL ON TABLE public.consent_records FROM PUBLIC;
                REVOKE ALL ON TABLE public.privacy_grievances FROM PUBLIC;

                SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') INTO has_anon;
                SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') INTO has_authenticated;

                IF has_anon THEN
                    REVOKE ALL ON TABLE public.consent_records FROM anon;
                    REVOKE ALL ON TABLE public.privacy_grievances FROM anon;
                END IF;
                IF has_authenticated THEN
                    REVOKE ALL ON TABLE public.consent_records FROM authenticated;
                    REVOKE ALL ON TABLE public.privacy_grievances FROM authenticated;
                END IF;
            END $$;
            """
        )


def downgrade() -> None:
    """Revert DPDP privacy tables and user columns."""
    op.drop_index("ix_privacy_grievances_user_created", table_name="privacy_grievances")
    op.drop_index("ix_privacy_grievances_inst_status", table_name="privacy_grievances")
    op.drop_index("ix_privacy_grievances_status", table_name="privacy_grievances")
    op.drop_index("ix_privacy_grievances_user_id", table_name="privacy_grievances")
    op.drop_index("ix_privacy_grievances_institution_id", table_name="privacy_grievances")
    op.drop_index("ix_privacy_grievances_reference", table_name="privacy_grievances")
    op.drop_table("privacy_grievances")

    op.drop_index("ix_consent_records_inst_purpose", table_name="consent_records")
    op.drop_index("ix_consent_records_user_created", table_name="consent_records")
    op.drop_index("ix_consent_records_institution_id", table_name="consent_records")
    op.drop_index("ix_consent_records_user_id", table_name="consent_records")
    op.drop_table("consent_records")

    op.drop_index("ix_users_is_minor", table_name="users")
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("erased_at")
        batch_op.drop_column("consent_withdrawn_at")
        batch_op.drop_column("guardian_email")
        batch_op.drop_column("guardian_consent_confirmed")
        batch_op.drop_column("is_minor")
        batch_op.drop_column("optional_analytics_consented_at")
        batch_op.drop_column("optional_analytics_consent")
        batch_op.drop_column("ai_redacted_llm_consented_at")
        batch_op.drop_column("ai_redacted_llm_consent")
