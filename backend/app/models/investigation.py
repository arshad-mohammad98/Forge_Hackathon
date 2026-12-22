"""SQLAlchemy ORM models for Module M5: AI Security Analyst and Human Approval Workflow."""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum as SAEnum,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
    false,
    true,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import (
    ApprovalDecisionAction,
    EvidenceCategory,
    InvestigationPriority,
    InvestigationReviewStatus,
    InvestigationSourceType,
    RecommendationStatus,
)
from app.models.mixins import (
    CreatedAtMixin,
    TimestampMixin,
    UUIDPrimaryKeyMixin,
    enum_values,
)

if TYPE_CHECKING:
    from app.models.incident import Incident
    from app.models.institution import Institution
    from app.models.user import User


class InvestigationCounter(Base):
    """Per-institution yearly atomic sequence counter for INV-YYYY-NNNN references."""

    __tablename__ = "investigation_counters"

    institution_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="CASCADE"),
        primary_key=True,
    )
    year: Mapped[int] = mapped_column(Integer, primary_key=True)
    last_number: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class Investigation(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Structured administrator-only threat investigation brief with versioned snapshots."""

    __tablename__ = "investigations"
    __table_args__ = (
        UniqueConstraint(
            "institution_id",
            "reference",
            name="uq_investigations_institution_reference",
        ),
        Index("ix_investigations_inst_priority", "institution_id", "priority"),
        Index("ix_investigations_inst_status", "institution_id", "review_status"),
        Index("ix_investigations_inst_created", "institution_id", "created_at"),
    )

    institution_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    reference: Mapped[str] = mapped_column(String(32), nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    source_type: Mapped[InvestigationSourceType] = mapped_column(
        SAEnum(
            InvestigationSourceType,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
    )
    source_campaign_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    source_incident_ids: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    created_by: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    priority: Mapped[InvestigationPriority] = mapped_column(
        SAEnum(
            InvestigationPriority,
            values_callable=enum_values,
            native_enum=False,
            length=24,
        ),
        nullable=False,
        default=InvestigationPriority.MEDIUM,
    )
    priority_score: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    why_this_priority: Mapped[str] = mapped_column(Text, nullable=False)
    review_status: Mapped[InvestigationReviewStatus] = mapped_column(
        SAEnum(
            InvestigationReviewStatus,
            values_callable=enum_values,
            native_enum=False,
            length=24,
        ),
        nullable=False,
        default=InvestigationReviewStatus.ACTIVE,
    )
    is_outdated: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
    )
    outdated_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)
    outdated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    evidence_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    threat_classification: Mapped[str] = mapped_column(String(64), nullable=False)
    executive_summary: Mapped[str] = mapped_column(Text, nullable=False)
    ml_risk_scores: Mapped[dict[str, Any]] = mapped_column(
        JSON,
        nullable=False,
        default=dict,
    )
    shared_indicators: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    related_incident_refs: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    affected_departments: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    reporting_window_start: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    reporting_window_end: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    potential_impact: Mapped[str] = mapped_column(Text, nullable=False)
    false_positive_explanations: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    uncertainty_limitations: Mapped[str] = mapped_column(Text, nullable=False)
    analysis_method: Mapped[str] = mapped_column(String(80), nullable=False)
    model_version: Mapped[str] = mapped_column(String(120), nullable=False)
    version_history: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    institution: Mapped["Institution"] = relationship()
    creator: Mapped["User | None"] = relationship(foreign_keys=[created_by])
    evidence_items: Mapped[list["InvestigationEvidence"]] = relationship(
        back_populates="investigation",
        cascade="all, delete-orphan",
        order_by="InvestigationEvidence.created_at.asc()",
    )
    recommendations: Mapped[list["ResponseRecommendation"]] = relationship(
        back_populates="investigation",
        cascade="all, delete-orphan",
        order_by="ResponseRecommendation.created_at.asc()",
    )
    decisions: Mapped[list["ApprovalDecision"]] = relationship(
        back_populates="investigation",
        cascade="all, delete-orphan",
        order_by="ApprovalDecision.created_at.desc()",
    )


class InvestigationEvidence(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    """Normalized, immutable snapshot of evidence backing a specific investigation version."""

    __tablename__ = "investigation_evidence"
    __table_args__ = (
        Index("ix_inv_evidence_inv_ver", "investigation_id", "investigation_version"),
        Index("ix_inv_evidence_inc", "incident_id"),
    )

    institution_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    investigation_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("investigations.id", ondelete="CASCADE"),
        nullable=False,
    )
    investigation_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    incident_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("incidents.id", ondelete="SET NULL"),
        nullable=True,
    )
    incident_reference: Mapped[str | None] = mapped_column(String(32), nullable=True)
    category: Mapped[EvidenceCategory] = mapped_column(
        SAEnum(
            EvidenceCategory,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
    )
    source_channel: Mapped[str] = mapped_column(String(32), nullable=False)
    indicator_code: Mapped[str] = mapped_column(String(64), nullable=False)
    label: Mapped[str] = mapped_column(String(200), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    confidence: Mapped[str | None] = mapped_column(String(32), nullable=True)
    weight: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sanitized_indicator: Mapped[str | None] = mapped_column(String(512), nullable=True)
    department_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    observed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    investigation: Mapped["Investigation"] = relationship(back_populates="evidence_items")
    incident: Mapped["Incident | None"] = relationship()


class ResponseRecommendation(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Advisory defensive action proposed from catalog logic and queued for human approval."""

    __tablename__ = "response_recommendations"
    __table_args__ = (
        UniqueConstraint(
            "institution_id",
            "reference",
            name="uq_recommendations_institution_reference",
        ),
        Index("ix_rec_inst_status", "institution_id", "approval_status"),
        Index("ix_rec_inv_ver", "investigation_id", "investigation_version"),
    )

    institution_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    investigation_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("investigations.id", ondelete="CASCADE"),
        nullable=False,
    )
    investigation_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    reference: Mapped[str] = mapped_column(String(32), nullable=False)
    catalog_key: Mapped[str] = mapped_column(String(64), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    supporting_evidence_refs: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    suggested_priority: Mapped[InvestigationPriority] = mapped_column(
        SAEnum(
            InvestigationPriority,
            values_callable=enum_values,
            native_enum=False,
            length=24,
        ),
        nullable=False,
        default=InvestigationPriority.MEDIUM,
    )
    expected_benefit: Mapped[str] = mapped_column(Text, nullable=False)
    limitations: Mapped[str] = mapped_column(Text, nullable=False)
    approval_status: Mapped[RecommendationStatus] = mapped_column(
        SAEnum(
            RecommendationStatus,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
        default=RecommendationStatus.DRAFT,
    )
    submitted_by: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    submitted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    submission_note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    decision_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    decided_by: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    decided_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    latest_decision_reason: Mapped[str | None] = mapped_column(
        String(1000),
        nullable=True,
    )
    is_execution_advisory: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=true(),
    )

    investigation: Mapped["Investigation"] = relationship(back_populates="recommendations")
    submitter: Mapped["User | None"] = relationship(foreign_keys=[submitted_by])
    decider: Mapped["User | None"] = relationship(foreign_keys=[decided_by])
    decisions: Mapped[list["ApprovalDecision"]] = relationship(
        back_populates="recommendation",
        cascade="all, delete-orphan",
        order_by="ApprovalDecision.created_at.desc()",
    )


class ApprovalDecision(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    """Immutable human decision record enforcing sequential optimistic concurrency."""

    __tablename__ = "approval_decisions"
    __table_args__ = (
        UniqueConstraint(
            "recommendation_id",
            "decision_seq",
            name="uq_approval_rec_decision_seq",
        ),
        Index("ix_approval_inst_created", "institution_id", "created_at"),
        Index("ix_approval_rec_created", "recommendation_id", "created_at"),
    )

    institution_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    investigation_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("investigations.id", ondelete="CASCADE"),
        nullable=False,
    )
    recommendation_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("response_recommendations.id", ondelete="CASCADE"),
        nullable=False,
    )
    investigation_version: Mapped[int] = mapped_column(Integer, nullable=False)
    reviewer_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewer_name: Mapped[str] = mapped_column(String(160), nullable=False)
    action: Mapped[ApprovalDecisionAction] = mapped_column(
        SAEnum(
            ApprovalDecisionAction,
            values_callable=enum_values,
            native_enum=False,
            length=24,
        ),
        nullable=False,
    )
    previous_status: Mapped[RecommendationStatus] = mapped_column(
        SAEnum(
            RecommendationStatus,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
    )
    new_status: Mapped[RecommendationStatus] = mapped_column(
        SAEnum(
            RecommendationStatus,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
    )
    reason: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    decision_seq: Mapped[int] = mapped_column(Integer, nullable=False)

    investigation: Mapped["Investigation"] = relationship(back_populates="decisions")
    recommendation: Mapped["ResponseRecommendation"] = relationship(
        back_populates="decisions"
    )
    reviewer: Mapped["User | None"] = relationship(foreign_keys=[reviewer_id])
