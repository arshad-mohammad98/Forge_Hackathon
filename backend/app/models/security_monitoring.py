"""SQLAlchemy ORM models for Module M7: Educational Security Monitoring Simulator."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import (
    DateTime,
    Enum as SAEnum,
    Float,
    ForeignKey,
    Index,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.enums import (
    ExposureReviewStatus,
    ExposureStatus,
    IncidentSeverity,
    MonitoringEventStatus,
    MonitoringEventType,
    MonitoringScenarioKey,
)
from app.models.mixins import (
    TimestampMixin,
    UUIDPrimaryKeyMixin,
    enum_values,
    utc_now,
)


class MonitoringWorkspace(TimestampMixin, Base):
    """Tracks active simulated M7 scenario selection scoped strictly per institution."""

    __tablename__ = "monitoring_workspaces"

    institution_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="CASCADE"),
        primary_key=True,
    )
    active_scenario: Mapped[MonitoringScenarioKey] = mapped_column(
        SAEnum(
            MonitoringScenarioKey,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
        default=MonitoringScenarioKey.NORMAL,
    )
    last_generated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
    )
    updated_by: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )


class MonitoringExposure(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Predefined fictional account exposure awareness simulation record (zero real emails/credentials)."""

    __tablename__ = "monitoring_exposures"
    __table_args__ = (
        UniqueConstraint(
            "institution_id",
            "reference",
            name="uq_mon_exp_inst_ref",
        ),
        Index("ix_mon_exp_inst_scen", "institution_id", "scenario_key"),
    )

    institution_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    scenario_key: Mapped[MonitoringScenarioKey] = mapped_column(
        SAEnum(
            MonitoringScenarioKey,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
    )
    reference: Mapped[str] = mapped_column(String(32), nullable=False)
    account_label: Mapped[str] = mapped_column(String(120), nullable=False)
    fictional_email: Mapped[str] = mapped_column(String(160), nullable=False)
    department_name: Mapped[str] = mapped_column(String(120), nullable=False)
    exposure_status: Mapped[ExposureStatus] = mapped_column(
        SAEnum(
            ExposureStatus,
            values_callable=enum_values,
            native_enum=False,
            length=24,
        ),
        nullable=False,
    )
    simulated_exposure_date: Mapped[str | None] = mapped_column(String(20), nullable=True)
    exposure_category: Mapped[str] = mapped_column(String(100), nullable=False)
    severity: Mapped[str] = mapped_column(String(24), nullable=False)
    affected_data_categories: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    recommended_actions: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    review_status: Mapped[ExposureReviewStatus] = mapped_column(
        SAEnum(
            ExposureReviewStatus,
            values_callable=enum_values,
            native_enum=False,
            length=24,
        ),
        nullable=False,
        default=ExposureReviewStatus.UNRESOLVED,
    )
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_by: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )


class MonitoringEvent(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Institution-scoped synthetic security monitoring event timeline entry."""

    __tablename__ = "monitoring_events"
    __table_args__ = (
        UniqueConstraint(
            "institution_id",
            "reference",
            name="uq_mon_evt_inst_ref",
        ),
        Index(
            "ix_mon_evt_inst_scen_ts",
            "institution_id",
            "scenario_key",
            "event_timestamp",
        ),
        Index("ix_mon_evt_inst_status", "institution_id", "review_status"),
        Index("ix_mon_evt_inst_sev", "institution_id", "severity"),
    )

    institution_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("institutions.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    scenario_key: Mapped[MonitoringScenarioKey] = mapped_column(
        SAEnum(
            MonitoringScenarioKey,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
    )
    reference: Mapped[str] = mapped_column(String(32), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    event_type: Mapped[MonitoringEventType] = mapped_column(
        SAEnum(
            MonitoringEventType,
            values_callable=enum_values,
            native_enum=False,
            length=32,
        ),
        nullable=False,
    )
    severity: Mapped[IncidentSeverity] = mapped_column(
        SAEnum(
            IncidentSeverity,
            values_callable=enum_values,
            native_enum=False,
            length=24,
        ),
        nullable=False,
    )
    department_name: Mapped[str] = mapped_column(String(120), nullable=False)
    department_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("departments.id", ondelete="SET NULL"),
        nullable=True,
    )
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    statistical_basis: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_json: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    recommended_action: Mapped[str] = mapped_column(Text, nullable=False)
    observed_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    baseline_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    z_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    review_status: Mapped[MonitoringEventStatus] = mapped_column(
        SAEnum(
            MonitoringEventStatus,
            values_callable=enum_values,
            native_enum=False,
            length=24,
        ),
        nullable=False,
        default=MonitoringEventStatus.OPEN,
    )
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    dismiss_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_by: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    linked_incident_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("incidents.id", ondelete="SET NULL"),
        nullable=True,
    )
    linked_incident_reference: Mapped[str | None] = mapped_column(
        String(32),
        nullable=True,
    )
    linked_investigation_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("investigations.id", ondelete="SET NULL"),
        nullable=True,
    )
    linked_investigation_reference: Mapped[str | None] = mapped_column(
        String(32),
        nullable=True,
    )
    event_timestamp: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )
