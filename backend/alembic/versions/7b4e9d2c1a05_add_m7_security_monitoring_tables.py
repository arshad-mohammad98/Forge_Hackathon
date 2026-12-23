"""add m7 security monitoring simulation tables

Revision ID: 7b4e9d2c1a05
Revises: f8c3d2a19e45
Create Date: 2026-12-23 22:15:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "7b4e9d2c1a05"
down_revision: Union[str, Sequence[str], None] = "f8c3d2a19e45"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create Module M7 synthetic security monitoring tables with PostgreSQL RLS."""
    op.create_table(
        "monitoring_workspaces",
        sa.Column("institution_id", sa.String(length=36), nullable=False),
        sa.Column(
            "active_scenario",
            sa.String(length=32),
            nullable=False,
            server_default="normal",
        ),
        sa.Column("last_generated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.String(length=36), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["updated_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("institution_id"),
    )

    op.create_table(
        "monitoring_exposures",
        sa.Column("institution_id", sa.String(length=36), nullable=False),
        sa.Column("scenario_key", sa.String(length=32), nullable=False),
        sa.Column("reference", sa.String(length=32), nullable=False),
        sa.Column("account_label", sa.String(length=120), nullable=False),
        sa.Column("fictional_email", sa.String(length=160), nullable=False),
        sa.Column("department_name", sa.String(length=120), nullable=False),
        sa.Column("exposure_status", sa.String(length=24), nullable=False),
        sa.Column("simulated_exposure_date", sa.String(length=20), nullable=True),
        sa.Column("exposure_category", sa.String(length=100), nullable=False),
        sa.Column("severity", sa.String(length=24), nullable=False),
        sa.Column("affected_data_categories", sa.JSON(), nullable=False),
        sa.Column("explanation", sa.Text(), nullable=False),
        sa.Column("recommended_actions", sa.JSON(), nullable=False),
        sa.Column(
            "review_status",
            sa.String(length=24),
            nullable=False,
            server_default="unresolved",
        ),
        sa.Column("review_note", sa.Text(), nullable=True),
        sa.Column("reviewed_by", sa.String(length=36), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["reviewed_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "institution_id",
            "reference",
            name="uq_mon_exp_inst_ref",
        ),
    )
    op.create_index(
        "ix_monitoring_exposures_institution_id",
        "monitoring_exposures",
        ["institution_id"],
        unique=False,
    )
    op.create_index(
        "ix_mon_exp_inst_scen",
        "monitoring_exposures",
        ["institution_id", "scenario_key"],
        unique=False,
    )

    op.create_table(
        "monitoring_events",
        sa.Column("institution_id", sa.String(length=36), nullable=False),
        sa.Column("scenario_key", sa.String(length=32), nullable=False),
        sa.Column("reference", sa.String(length=32), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("event_type", sa.String(length=32), nullable=False),
        sa.Column("severity", sa.String(length=24), nullable=False),
        sa.Column("department_name", sa.String(length=120), nullable=False),
        sa.Column("department_id", sa.String(length=36), nullable=True),
        sa.Column("explanation", sa.Text(), nullable=False),
        sa.Column("statistical_basis", sa.Text(), nullable=False),
        sa.Column("evidence_json", sa.JSON(), nullable=False),
        sa.Column("recommended_action", sa.Text(), nullable=False),
        sa.Column("observed_value", sa.Float(), nullable=True),
        sa.Column("baseline_value", sa.Float(), nullable=True),
        sa.Column("z_score", sa.Float(), nullable=True),
        sa.Column(
            "review_status",
            sa.String(length=24),
            nullable=False,
            server_default="open",
        ),
        sa.Column("review_note", sa.Text(), nullable=True),
        sa.Column("dismiss_reason", sa.Text(), nullable=True),
        sa.Column("reviewed_by", sa.String(length=36), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("linked_incident_id", sa.String(length=36), nullable=True),
        sa.Column("linked_incident_reference", sa.String(length=32), nullable=True),
        sa.Column("linked_investigation_id", sa.String(length=36), nullable=True),
        sa.Column("linked_investigation_reference", sa.String(length=32), nullable=True),
        sa.Column("event_timestamp", sa.DateTime(timezone=True), nullable=False),
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["department_id"], ["departments.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["linked_incident_id"], ["incidents.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(
            ["linked_investigation_id"], ["investigations.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(["reviewed_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "institution_id",
            "reference",
            name="uq_mon_evt_inst_ref",
        ),
    )
    op.create_index(
        "ix_monitoring_events_institution_id",
        "monitoring_events",
        ["institution_id"],
        unique=False,
    )
    op.create_index(
        "ix_mon_evt_inst_scen_ts",
        "monitoring_events",
        ["institution_id", "scenario_key", "event_timestamp"],
        unique=False,
    )
    op.create_index(
        "ix_mon_evt_inst_status",
        "monitoring_events",
        ["institution_id", "review_status"],
        unique=False,
    )
    op.create_index(
        "ix_mon_evt_inst_sev",
        "monitoring_events",
        ["institution_id", "severity"],
        unique=False,
    )

    if op.get_bind().dialect.name == "postgresql":
        op.execute(
            """
            DO $$
            DECLARE
                m7_tables TEXT[] := ARRAY[
                    'monitoring_workspaces',
                    'monitoring_exposures',
                    'monitoring_events'
                ];
                tbl_name TEXT;
                has_anon BOOLEAN;
                has_authenticated BOOLEAN;
            BEGIN
                SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') INTO has_anon;
                SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') INTO has_authenticated;

                FOREACH tbl_name IN ARRAY m7_tables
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
    """Drop Module M7 security monitoring simulation tables."""
    op.drop_index("ix_mon_evt_inst_sev", table_name="monitoring_events")
    op.drop_index("ix_mon_evt_inst_status", table_name="monitoring_events")
    op.drop_index("ix_mon_evt_inst_scen_ts", table_name="monitoring_events")
    op.drop_index("ix_monitoring_events_institution_id", table_name="monitoring_events")
    op.drop_table("monitoring_events")

    op.drop_index("ix_mon_exp_inst_scen", table_name="monitoring_exposures")
    op.drop_index("ix_monitoring_exposures_institution_id", table_name="monitoring_exposures")
    op.drop_table("monitoring_exposures")

    op.drop_table("monitoring_workspaces")
