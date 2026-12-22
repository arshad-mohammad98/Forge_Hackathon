"""add m5 investigations evidence recommendations and approvals

Revision ID: f8c3d2a19e45
Revises: e7a4b9c21d08
Create Date: 2026-12-22 08:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "f8c3d2a19e45"
down_revision: Union[str, Sequence[str], None] = "e7a4b9c21d08"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create Module M5 normalized investigation and approval workflow tables."""
    op.create_table(
        "investigation_counters",
        sa.Column("institution_id", sa.String(length=36), nullable=False),
        sa.Column("year", sa.Integer(), nullable=False),
        sa.Column("last_number", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("institution_id", "year"),
    )

    op.create_table(
        "investigations",
        sa.Column("institution_id", sa.String(length=36), nullable=False),
        sa.Column("reference", sa.String(length=32), nullable=False),
        sa.Column("title", sa.String(length=240), nullable=False),
        sa.Column("source_type", sa.String(length=32), nullable=False),
        sa.Column("source_campaign_id", sa.String(length=80), nullable=True),
        sa.Column("source_incident_ids", sa.JSON(), nullable=False),
        sa.Column("created_by", sa.String(length=36), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("priority", sa.String(length=24), nullable=False),
        sa.Column("priority_score", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("why_this_priority", sa.Text(), nullable=False),
        sa.Column(
            "review_status",
            sa.String(length=24),
            nullable=False,
            server_default="active",
        ),
        sa.Column(
            "is_outdated",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
        sa.Column("outdated_reason", sa.String(length=255), nullable=True),
        sa.Column("outdated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("evidence_fingerprint", sa.String(length=64), nullable=False),
        sa.Column("threat_classification", sa.String(length=64), nullable=False),
        sa.Column("executive_summary", sa.Text(), nullable=False),
        sa.Column("ml_risk_scores", sa.JSON(), nullable=False),
        sa.Column("shared_indicators", sa.JSON(), nullable=False),
        sa.Column("related_incident_refs", sa.JSON(), nullable=False),
        sa.Column("affected_departments", sa.JSON(), nullable=False),
        sa.Column("reporting_window_start", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reporting_window_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("potential_impact", sa.Text(), nullable=False),
        sa.Column("false_positive_explanations", sa.JSON(), nullable=False),
        sa.Column("uncertainty_limitations", sa.Text(), nullable=False),
        sa.Column("analysis_method", sa.String(length=80), nullable=False),
        sa.Column("model_version", sa.String(length=120), nullable=False),
        sa.Column("version_history", sa.JSON(), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "institution_id",
            "reference",
            name="uq_investigations_institution_reference",
        ),
    )
    op.create_index(
        "ix_investigations_institution_id",
        "investigations",
        ["institution_id"],
        unique=False,
    )
    op.create_index(
        "ix_investigations_inst_priority",
        "investigations",
        ["institution_id", "priority"],
        unique=False,
    )
    op.create_index(
        "ix_investigations_inst_status",
        "investigations",
        ["institution_id", "review_status"],
        unique=False,
    )
    op.create_index(
        "ix_investigations_inst_created",
        "investigations",
        ["institution_id", "created_at"],
        unique=False,
    )

    op.create_table(
        "investigation_evidence",
        sa.Column("institution_id", sa.String(length=36), nullable=False),
        sa.Column("investigation_id", sa.String(length=36), nullable=False),
        sa.Column(
            "investigation_version",
            sa.Integer(),
            nullable=False,
            server_default="1",
        ),
        sa.Column("incident_id", sa.String(length=36), nullable=True),
        sa.Column("incident_reference", sa.String(length=32), nullable=True),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("source_channel", sa.String(length=32), nullable=False),
        sa.Column("indicator_code", sa.String(length=64), nullable=False),
        sa.Column("label", sa.String(length=200), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("confidence", sa.String(length=32), nullable=True),
        sa.Column("weight", sa.Integer(), nullable=True),
        sa.Column("sanitized_indicator", sa.String(length=512), nullable=True),
        sa.Column("department_name", sa.String(length=120), nullable=True),
        sa.Column("observed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["incident_id"], ["incidents.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(
            ["investigation_id"], ["investigations.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_investigation_evidence_institution_id",
        "investigation_evidence",
        ["institution_id"],
        unique=False,
    )
    op.create_index(
        "ix_inv_evidence_inv_ver",
        "investigation_evidence",
        ["investigation_id", "investigation_version"],
        unique=False,
    )
    op.create_index(
        "ix_inv_evidence_inc",
        "investigation_evidence",
        ["incident_id"],
        unique=False,
    )

    op.create_table(
        "response_recommendations",
        sa.Column("institution_id", sa.String(length=36), nullable=False),
        sa.Column("investigation_id", sa.String(length=36), nullable=False),
        sa.Column(
            "investigation_version",
            sa.Integer(),
            nullable=False,
            server_default="1",
        ),
        sa.Column("reference", sa.String(length=32), nullable=False),
        sa.Column("catalog_key", sa.String(length=64), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("explanation", sa.Text(), nullable=False),
        sa.Column("supporting_evidence_refs", sa.JSON(), nullable=False),
        sa.Column("suggested_priority", sa.String(length=24), nullable=False),
        sa.Column("expected_benefit", sa.Text(), nullable=False),
        sa.Column("limitations", sa.Text(), nullable=False),
        sa.Column(
            "approval_status",
            sa.String(length=32),
            nullable=False,
            server_default="draft",
        ),
        sa.Column("submitted_by", sa.String(length=36), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("submission_note", sa.String(length=500), nullable=True),
        sa.Column("decision_version", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("decided_by", sa.String(length=36), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("latest_decision_reason", sa.String(length=1000), nullable=True),
        sa.Column(
            "is_execution_advisory",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["decided_by"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(
            ["investigation_id"], ["investigations.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["submitted_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "institution_id",
            "reference",
            name="uq_recommendations_institution_reference",
        ),
    )
    op.create_index(
        "ix_response_recommendations_institution_id",
        "response_recommendations",
        ["institution_id"],
        unique=False,
    )
    op.create_index(
        "ix_rec_inst_status",
        "response_recommendations",
        ["institution_id", "approval_status"],
        unique=False,
    )
    op.create_index(
        "ix_rec_inv_ver",
        "response_recommendations",
        ["investigation_id", "investigation_version"],
        unique=False,
    )

    op.create_table(
        "approval_decisions",
        sa.Column("institution_id", sa.String(length=36), nullable=False),
        sa.Column("investigation_id", sa.String(length=36), nullable=False),
        sa.Column("recommendation_id", sa.String(length=36), nullable=False),
        sa.Column("investigation_version", sa.Integer(), nullable=False),
        sa.Column("reviewer_id", sa.String(length=36), nullable=True),
        sa.Column("reviewer_name", sa.String(length=160), nullable=False),
        sa.Column("action", sa.String(length=24), nullable=False),
        sa.Column("previous_status", sa.String(length=32), nullable=False),
        sa.Column("new_status", sa.String(length=32), nullable=False),
        sa.Column("reason", sa.String(length=1000), nullable=True),
        sa.Column("decision_seq", sa.Integer(), nullable=False),
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(
            ["investigation_id"], ["investigations.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["recommendation_id"],
            ["response_recommendations.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(["reviewer_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "recommendation_id",
            "decision_seq",
            name="uq_approval_rec_decision_seq",
        ),
    )
    op.create_index(
        "ix_approval_decisions_institution_id",
        "approval_decisions",
        ["institution_id"],
        unique=False,
    )
    op.create_index(
        "ix_approval_inst_created",
        "approval_decisions",
        ["institution_id", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_approval_rec_created",
        "approval_decisions",
        ["recommendation_id", "created_at"],
        unique=False,
    )

    if op.get_bind().dialect.name == "postgresql":
        op.execute(
            """
            DO $$
            DECLARE
                m5_tables TEXT[] := ARRAY[
                    'investigation_counters',
                    'investigations',
                    'investigation_evidence',
                    'response_recommendations',
                    'approval_decisions'
                ];
                tbl_name TEXT;
                has_anon BOOLEAN;
                has_authenticated BOOLEAN;
            BEGIN
                SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') INTO has_anon;
                SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') INTO has_authenticated;

                FOREACH tbl_name IN ARRAY m5_tables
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
    """Drop Module M5 investigation and approval workflow tables."""
    op.drop_index("ix_approval_rec_created", table_name="approval_decisions")
    op.drop_index("ix_approval_inst_created", table_name="approval_decisions")
    op.drop_index("ix_approval_decisions_institution_id", table_name="approval_decisions")
    op.drop_table("approval_decisions")

    op.drop_index("ix_rec_inv_ver", table_name="response_recommendations")
    op.drop_index("ix_rec_inst_status", table_name="response_recommendations")
    op.drop_index(
        "ix_response_recommendations_institution_id",
        table_name="response_recommendations",
    )
    op.drop_table("response_recommendations")

    op.drop_index("ix_inv_evidence_inc", table_name="investigation_evidence")
    op.drop_index("ix_inv_evidence_inv_ver", table_name="investigation_evidence")
    op.drop_index(
        "ix_investigation_evidence_institution_id",
        table_name="investigation_evidence",
    )
    op.drop_table("investigation_evidence")

    op.drop_index("ix_investigations_inst_created", table_name="investigations")
    op.drop_index("ix_investigations_inst_status", table_name="investigations")
    op.drop_index("ix_investigations_inst_priority", table_name="investigations")
    op.drop_index("ix_investigations_institution_id", table_name="investigations")
    op.drop_table("investigations")

    op.drop_table("investigation_counters")
