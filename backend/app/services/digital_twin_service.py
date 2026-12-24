"""Service layer for Module M8 Campus Digital Twin & Security Resilience Simulator.

SAFETY & ARCHITECTURAL GUARANTEES:
- Strictly enforces institution isolation (`require_institution_record`) and admin role checks.
- Returns synthetic scenario descriptors and read-only authorized cross-links ONLY; never probes
  real devices, networks, infrastructure hosts, or external URLs.
- Only populates sample incident/investigation cross-link previews inside isolated Judge Demo
  workspaces (`institution.is_demo == True` and `actor.is_demo == True`). Real institutional
  administrators receive strict tenant aggregate counts with zero real PII exposure.
- Simulation playback, rewinding, and decision outcomes execute deterministically without
  creating synthetic incidents or mutating M6 analytics / M7 monitoring data.
"""

from __future__ import annotations

from fastapi import HTTPException, status
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.core.privacy import redact_log_message
from app.core.rate_limit import rate_limiter
from app.models import (
    Incident,
    IncidentSeverity,
    Institution,
    Investigation,
    MonitoringEvent,
    MonitoringEventStatus,
    MonitoringScenarioKey,
    MonitoringWorkspace,
    User,
)
from app.schemas.digital_twin import (
    DigitalTwinAuditRequest,
    DigitalTwinAuditResponse,
    DigitalTwinContextResponse,
    DigitalTwinCrossLinkIncident,
    DigitalTwinCrossLinkInvestigation,
    DigitalTwinScenarioKey,
    DigitalTwinScenarioPreset,
)
from app.services.common import write_audit_log

DIGITAL_TWIN_SYNTHETIC_SCOPE_NOTE = (
    "Campus Digital Twin — Simulated Environment. All 9 campus facilities, service statuses, "
    "recovery timers, and continuity outcomes are deterministic educational models over a "
    "fictional university layout. No live network scanning or production infrastructure control occurs."
)

TWIN_SCENARIO_PRESETS: tuple[DigitalTwinScenarioPreset, ...] = (
    DigitalTwinScenarioPreset(
        key="phishing_awareness",
        title="Campus Phishing Wave Awareness",
        category="Communications & Identity Resilience",
        severity=IncidentSeverity.HIGH,
        summary=(
            "Simulated scholarship-themed phishing notices reach fictional student and staff inboxes, "
            "testing notification speed and credential-safety coordination."
        ),
        linked_m7_scenario=MonitoringScenarioKey.AUTH_BURST,
        duration_seconds_estimate=28,
        safety_note="Educational organizational awareness drill using fictional domains only.",
    ),
    DigitalTwinScenarioPreset(
        key="portal_unavailability",
        title="Student Portal Unavailability",
        category="Service Continuity & Triage",
        severity=IncidentSeverity.HIGH,
        summary=(
            "Primary fictional registration portal experiences slow or unavailable service during peak "
            "advising hours, testing fallback student notices and helpdesk capacity."
        ),
        linked_m7_scenario=MonitoringScenarioKey.TRAFFIC_SPIKE,
        duration_seconds_estimate=26,
        safety_note="Synthetic service continuity exercise; zero infrastructure telemetry used.",
    ),
    DigitalTwinScenarioPreset(
        key="unusual_auth_activity",
        title="Unusual Sign-in Activity",
        category="Account & Departmental Coordination",
        severity=IncidentSeverity.MEDIUM,
        summary=(
            "Fictional repeated sign-in lockouts appear in overnight lab hours, contrasting early "
            "IT verification with delayed escalation."
        ),
        linked_m7_scenario=MonitoringScenarioKey.AFTER_HOURS,
        duration_seconds_estimate=24,
        safety_note="Synthetic sign-in anomaly tabletop drill; no real accounts involved.",
    ),
    DigitalTwinScenarioPreset(
        key="exam_disruption",
        title="Examination System Disruption",
        category="Academic Continuity Preparedness",
        severity=IncidentSeverity.CRITICAL,
        summary=(
            "Digital assessment check-in stalls shortly before morning exams, evaluating offline "
            "proctoring contingency and clear hall-by-hall communication."
        ),
        linked_m7_scenario=MonitoringScenarioKey.TRAFFIC_SPIKE,
        duration_seconds_estimate=30,
        safety_note="Fictional academic continuity drill only.",
    ),
    DigitalTwinScenarioPreset(
        key="comms_interruption",
        title="Department Communication Interruption",
        category="Campus Notice & Dispatch Resilience",
        severity=IncidentSeverity.MEDIUM,
        summary=(
            "Temporary campus advisory channel delay coincides with hostel Wi-Fi helpdesk spikes, "
            "comparing coordinated alternative channels against fragmented updates."
        ),
        linked_m7_scenario=MonitoringScenarioKey.AFTER_HOURS,
        duration_seconds_estimate=24,
        safety_note="Fictional communications tabletop scenario.",
    ),
    DigitalTwinScenarioPreset(
        key="normal_baseline",
        title="Normal Campus Baseline",
        category="Steady-State Reference",
        severity=IncidentSeverity.LOW,
        summary=(
            "All nine fictional campus facilities operating normally for inspection, reference "
            "comparison, and baseline service familiarization."
        ),
        linked_m7_scenario=MonitoringScenarioKey.NORMAL,
        duration_seconds_estimate=16,
        safety_note="Reference steady-state baseline across synthetic campus facilities.",
    ),
)

_M7_TO_TWIN_MAP: dict[MonitoringScenarioKey, DigitalTwinScenarioKey] = {
    MonitoringScenarioKey.NORMAL: "normal_baseline",
    MonitoringScenarioKey.AFTER_HOURS: "unusual_auth_activity",
    MonitoringScenarioKey.AUTH_BURST: "phishing_awareness",
    MonitoringScenarioKey.TRAFFIC_SPIKE: "portal_unavailability",
}


def _get_active_institution(db: Session, institution_id: str) -> Institution:
    institution = db.get(Institution, institution_id)
    if institution is None or not institution.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Institution not found.",
        )
    return institution


def get_digital_twin_context(
    db: Session,
    *,
    actor: User,
    institution_id: str,
    m7_scenario: MonitoringScenarioKey | None = None,
) -> DigitalTwinContextResponse:
    """Return strictly tenant-scoped context and safe M2/M5/M7 links for Digital Twin."""
    institution = _get_active_institution(db, institution_id)

    workspace_scenario = db.scalar(
        select(MonitoringWorkspace.active_scenario).where(
            MonitoringWorkspace.institution_id == institution.id
        )
    )
    effective_m7 = m7_scenario or workspace_scenario
    recommended = (
        _M7_TO_TWIN_MAP.get(effective_m7, "phishing_awareness")
        if effective_m7 is not None
        else "phishing_awareness"
    )

    incident_count = int(
        db.scalar(
            select(func.count())
            .select_from(Incident)
            .where(Incident.institution_id == institution.id)
        )
        or 0
    )
    investigation_count = int(
        db.scalar(
            select(func.count())
            .select_from(Investigation)
            .where(Investigation.institution_id == institution.id)
        )
        or 0
    )
    m7_open_events_count = int(
        db.scalar(
            select(func.count())
            .select_from(MonitoringEvent)
            .where(
                MonitoringEvent.institution_id == institution.id,
                MonitoringEvent.review_status == MonitoringEventStatus.OPEN,
            )
        )
        or 0
    )

    linked_incidents: list[DigitalTwinCrossLinkIncident] = []
    linked_investigations: list[DigitalTwinCrossLinkInvestigation] = []

    if institution.is_demo and actor.is_demo:
        demo_incidents = db.scalars(
            select(Incident)
            .where(Incident.institution_id == institution.id)
            .order_by(desc(Incident.created_at))
            .limit(4)
        ).all()
        for inc in demo_incidents:
            clean_preview = redact_log_message((inc.description or "").strip())
            if len(clean_preview) > 96:
                clean_preview = clean_preview[:93].rstrip() + "..."
            linked_incidents.append(
                DigitalTwinCrossLinkIncident(
                    id=inc.id,
                    reference=inc.reference,
                    type=inc.type.value,
                    severity=inc.severity.value,
                    status=inc.status.value,
                    preview=clean_preview,
                )
            )

        demo_invs = db.scalars(
            select(Investigation)
            .where(Investigation.institution_id == institution.id)
            .order_by(desc(Investigation.created_at))
            .limit(3)
        ).all()
        for inv in demo_invs:
            linked_investigations.append(
                DigitalTwinCrossLinkInvestigation(
                    id=inv.id,
                    reference=inv.reference,
                    title=redact_log_message(inv.title),
                    priority=inv.priority.value,
                    review_status=inv.review_status.value,
                )
            )

    return DigitalTwinContextResponse(
        environment_label="Campus Digital Twin — Simulated Environment",
        simulated_environment=True,
        synthetic_scope_note=DIGITAL_TWIN_SYNTHETIC_SCOPE_NOTE,
        institution_id=institution.id,
        institution_name=institution.name,
        is_demo=bool(institution.is_demo),
        recommended_scenario=recommended,
        active_m7_scenario=effective_m7,
        available_scenarios=list(TWIN_SCENARIO_PRESETS),
        incident_count=incident_count,
        investigation_count=investigation_count,
        m7_open_events_count=m7_open_events_count,
        linked_demo_incidents=linked_incidents,
        linked_demo_investigations=linked_investigations,
    )


def record_digital_twin_audit_event(
    db: Session,
    *,
    actor: User,
    institution_id: str,
    payload: DigitalTwinAuditRequest,
    ip_address: str | None,
) -> DigitalTwinAuditResponse:
    """Persist an auditable non-PII marker for a Digital Twin simulation action."""
    institution = _get_active_institution(db, institution_id)
    rate_limiter.check(
        bucket="digital_twin_audit",
        identifier=f"{institution.id}:{actor.id}",
        max_requests=60,
        window_seconds=3600,
        detail="Simulation audit rate limit reached. Continue exploring locally and try logging again shortly.",
    )

    action_name = f"digital_twin.{payload.event_type}"
    metadata: dict[str, object] = {
        "scenario_key": payload.scenario_key,
        "simulated": True,
        "authoritative": False,
        "telemetry_classification": "educational_synthetic_simulation",
    }
    if payload.decision_id:
        metadata["decision_id"] = payload.decision_id
    if payload.decision_label:
        metadata["decision_label"] = redact_log_message(payload.decision_label)[:120]
    if payload.recovery_score is not None:
        metadata["client_reported_score"] = payload.recovery_score

    write_audit_log(
        db,
        institution_id=institution.id,
        actor_user_id=actor.id,
        action=action_name,
        entity_type="digital_twin_simulation",
        entity_id=f"{institution.code}:{payload.scenario_key}",
        metadata=metadata,
        ip_address=ip_address,
    )
    db.commit()

    return DigitalTwinAuditResponse(
        recorded=True,
        action=action_name,
        scenario_key=payload.scenario_key,
    )
