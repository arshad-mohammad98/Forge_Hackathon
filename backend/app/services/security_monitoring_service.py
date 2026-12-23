"""Educational M7 Security Monitoring simulation service (Synthetic Campus Telemetry).

SAFETY, PRIVACY & ISOLATION GUARANTEES:
- Strictly scoped by verified `institution_id` (404 across tenants, 403 for non-admins).
- Uses ONLY deterministic fictional `@demo-campus.example.test` identities, `.example.test`
  hostnames, and RFC 5737 documentation IP blocks (`192.0.2.x`, `198.51.100.x`, `203.0.113.x`).
- Zero live packet capture, port scanning, device discovery, external breach DB calls, or
  real user credential/password collection.
- Clearly marks statistical anomaly scoring (`z`-score over synthetic baselines) as educational
  telemetry (`ml_claim=False`) rather than trained ML or live sensor monitoring.
- Restricts `create_demo_incident_from_monitoring_event` strictly to isolated Judge Demo
  workspaces (`institution.is_demo == True`) so live institutional M6 analytics and exports
  can never be contaminated by simulated demonstration incidents.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from statistics import mean, pstdev
from typing import Any, Sequence

from fastapi import HTTPException, status
from sqlalchemy import delete, or_, select, update
from sqlalchemy.orm import Session

from app.api.deps import require_institution_record
from app.models import (
    AccountStatus,
    AuditLog,
    DemoWorkspace,
    Department,
    ExposureReviewStatus,
    ExposureStatus,
    Incident,
    IncidentEvent,
    IncidentEventType,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    Institution,
    Investigation,
    MonitoringEvent,
    MonitoringEventStatus,
    MonitoringEventType,
    MonitoringExposure,
    MonitoringScenarioKey,
    MonitoringWorkspace,
    User,
    UserRole,
)
from app.schemas.security_monitoring import (
    AnomalyIndicatorItem,
    EventCreateIncidentResponse,
    MonitoringDepartmentBreakdown,
    MonitoringEventItem,
    MonitoringExposureItem,
    MonitoringOverviewMetrics,
    MonitoringOverviewResponse,
    MonitoringSeverityBucket,
    NetworkAnomalyPanelData,
    ScenarioOption,
    SimulatedActivityPoint,
)
from app.services import analysis_service, notification_service
from app.services.ai_analyst_service import mark_investigations_outdated_for_incident_change
from app.services.analytics_service import invalidate_institution_analytics_cache
from app.services.common import ensure_utc, utc_now, write_audit_log
from app.services.incident_service import _next_incident_reference
from app.services.severity_rules import determine_initial_severity
from app.services.threat_graph_service import invalidate_institution_threat_graph_cache

TELEMETRY_DISCLAIMER = (
    "Simulated Campus Telemetry — All events, network baseline curves, and fictional account "
    "exposures are synthetic educational fixtures with statistical z-score rules. No live packet "
    "capture, external breach lookup, or real user monitoring occurs."
)

SCENARIO_OPTIONS: tuple[ScenarioOption, ...] = (
    ScenarioOption(
        key=MonitoringScenarioKey.NORMAL,
        label="Normal campus activity",
        short_description="Typical daytime campus portal rhythm within statistical baseline bounds (|z| < 1.5).",
        expected_baseline_note="Mean 18 auth events/hr, standard workday peak 09:00–17:00 IST.",
        highlight_badge="Baseline healthy",
    ),
    ScenarioOption(
        key=MonitoringScenarioKey.AFTER_HOURS,
        label="Unusual after-hours activity",
        short_description="Simulated overnight lab & portal surge (01:00–04:00) exceeding quiet-hours baseline.",
        expected_baseline_note="Quiet-hours expected mean 6 req/hr vs observed peak 29 req/hr (+4.6 sigma).",
        highlight_badge="Off-hours spike",
    ),
    ScenarioOption(
        key=MonitoringScenarioKey.AUTH_BURST,
        label="Authentication failure burst",
        short_description="Simulated credential-stuffing wave from RFC 5737 test IP following scholarship lure.",
        expected_baseline_note="Expected 18 +/- 6 failures/hr vs observed 148 failures/hr (+21.7 sigma).",
        highlight_badge="Critical velocity",
    ),
    ScenarioOption(
        key=MonitoringScenarioKey.TRAFFIC_SPIKE,
        label="Abnormal aggregate traffic volume",
        short_description="Simulated aggregate outbound transfer spike paired with suspicious portal mirror.",
        expected_baseline_note="Expected 115 +/- 22 MB/hr aggregate vs observed 420 MB/hr (+13.9 sigma).",
        highlight_badge="Volume anomaly",
    ),
)

_SCENARIO_SHORT_CODE: dict[MonitoringScenarioKey, str] = {
    MonitoringScenarioKey.NORMAL: "NRM",
    MonitoringScenarioKey.AFTER_HOURS: "AFT",
    MonitoringScenarioKey.AUTH_BURST: "AUT",
    MonitoringScenarioKey.TRAFFIC_SPIKE: "TRF",
}

_DEFAULT_DEPT_NAMES: tuple[str, ...] = (
    "Computer Science",
    "Information Technology",
    "Electronics and Communication",
    "Mechanical Engineering",
    "Business Administration",
)


@dataclass(frozen=True)
class _EventSeedSpec:
    offset_hours: int
    title: str
    event_type: MonitoringEventType
    severity: IncidentSeverity
    dept_slot: int
    explanation: str
    statistical_basis: str
    evidence: tuple[str, ...]
    recommended_action: str
    observed_value: float
    baseline_value: float
    z_score: float


@dataclass(frozen=True)
class _ExposureSeedSpec:
    account_label: str
    fictional_email: str
    dept_slot: int
    exposure_status: ExposureStatus
    simulated_date: str | None
    category: str
    severity: str
    affected: tuple[str, ...]
    explanation: str
    actions: tuple[str, ...]


# Predefined 24-hour baseline curve (00:00..23:00 synthetic portal activity)
_NORMAL_BASELINE_24H: tuple[float, ...] = (
    5.0, 4.0, 4.0, 5.0, 6.0, 8.0, 12.0, 18.0,
    26.0, 34.0, 38.0, 36.0, 31.0, 35.0, 37.0, 34.0,
    29.0, 24.0, 18.0, 14.0, 11.0, 9.0, 7.0, 6.0,
)

_SCENARIO_CONFIGS: dict[MonitoringScenarioKey, dict[str, Any]] = {
    MonitoringScenarioKey.NORMAL: {
        "title": "Normal campus activity baseline",
        "unit": "auth events/hr",
        "series": [
            5.2, 3.8, 4.2, 4.9, 6.1, 8.4, 12.5, 17.6,
            27.2, 35.0, 39.1, 34.8, 32.0, 36.1, 35.9, 34.5,
            28.4, 24.6, 17.8, 13.7, 11.4, 8.8, 7.1, 5.8,
        ],
        "dept_ratios": (1.04, 0.96, 1.02, 0.94, 1.01),
        "review_steps": [
            "Confirm routine automated log archival and baseline variance remain within +/-1.5 sigma.",
            "Remind fictional onboarding cohorts to enable MFA during semester registration.",
        ],
        "events": (
            _EventSeedSpec(
                offset_hours=2,
                title="Routine MFA adoption policy check",
                event_type=MonitoringEventType.AUTH_VELOCITY,
                severity=IncidentSeverity.LOW,
                dept_slot=0,
                explanation="Simulated daytime login cadence matches historical weekday equilibrium.",
                statistical_basis="Observed 35.0 events/hr vs expected 34.0 (+/- 6.0) -> z = +0.17 (normal range).",
                evidence=("Sample subnet 198.51.100.12 (RFC 5737)", "SSO gateway normal ratio 99.1%"),
                recommended_action="No escalation required; record review confirmation if desired.",
                observed_value=35.0,
                baseline_value=34.0,
                z_score=0.17,
            ),
            _EventSeedSpec(
                offset_hours=6,
                title="Single minor simulated alumni-list reuse check",
                event_type=MonitoringEventType.EXPOSURE,
                severity=IncidentSeverity.LOW,
                dept_slot=2,
                explanation="Fictional club newsletter credential fixture matched simulated historic test list.",
                statistical_basis="Deterministic fixture match on non-production test persona aarav.club@demo-campus.example.test.",
                evidence=("Fictional feed tag: CLUB-NEWS-SYNTH-2024", "Password verification NOT performed"),
                recommended_action="Advise password hygiene check in educational awareness walkthrough.",
                observed_value=1.0,
                baseline_value=1.0,
                z_score=0.0,
            ),
            _EventSeedSpec(
                offset_hours=11,
                title="After-hours maintenance window telemetry",
                event_type=MonitoringEventType.AFTER_HOURS,
                severity=IncidentSeverity.LOW,
                dept_slot=1,
                explanation="Brief scheduled synthetic backup window observed within expected baseline margin.",
                statistical_basis="Observed 8.4 vs baseline 8.0 (+/- 3.0) -> z = +0.13 (below 1.5 sigma threshold).",
                evidence=("Window 05:00 local", "Planned maintenance tag"),
                recommended_action="Mark reviewed once verified against synthetic maintenance schedule.",
                observed_value=8.4,
                baseline_value=8.0,
                z_score=0.13,
            ),
            _EventSeedSpec(
                offset_hours=18,
                title="Baseline campus portal aggregate bandwidth",
                event_type=MonitoringEventType.NETWORK_ANOMALY,
                severity=IncidentSeverity.MEDIUM,
                dept_slot=4,
                explanation="Minor afternoon lecture-capture upload bump during peak exam prep period.",
                statistical_basis="Observed 39.1 vs expected 38.0 (+/- 5.5) -> z = +0.20 (normal peak bandwidth).",
                evidence=("Synthetic aggregate counter", "Domain: portal.demo-campus.example.test"),
                recommended_action="Monitor normally; no anomaly escalation needed.",
                observed_value=39.1,
                baseline_value=38.0,
                z_score=0.20,
            ),
        ),
        "exposures": (
            _ExposureSeedSpec(
                account_label="Meera Verma (Electronics Club Lead)",
                fictional_email="meera.verma@demo-campus.example.test",
                dept_slot=2,
                exposure_status=ExposureStatus.EXPOSED,
                simulated_date="2025-11-12",
                category="Simulated Student Forum Digest",
                severity="low",
                affected=("Fictional campus email", "Club display name"),
                explanation="Fictional profile appears in a simulated inactive external hobby forum dataset with zero password fields.",
                actions=("Keep separate passwords across university portals and external forums.", "Verify MFA remains enabled."),
            ),
            _ExposureSeedSpec(
                account_label="Aarav Mehta (Computer Science Student)",
                fictional_email="aarav.mehta@demo-campus.example.test",
                dept_slot=0,
                exposure_status=ExposureStatus.NO_EXPOSURE,
                simulated_date=None,
                category="No Simulated Finding",
                severity="none",
                affected=(),
                explanation="Fictional persona shows zero matches across synthetic exposure awareness samples.",
                actions=("Continue normal phishing awareness vigilance.",),
            ),
            _ExposureSeedSpec(
                account_label="Dr. Priya Krishnan (CS Faculty)",
                fictional_email="priya.krishnan@demo-campus.example.test",
                dept_slot=0,
                exposure_status=ExposureStatus.NO_EXPOSURE,
                simulated_date=None,
                category="No Simulated Finding",
                severity="none",
                affected=(),
                explanation="No fictional exposure records matched this faculty test persona.",
                actions=("Keep hardware/app MFA active.",),
            ),
            _ExposureSeedSpec(
                account_label="Tanvi Rao (Business Admin MBA)",
                fictional_email="tanvi.rao@demo-campus.example.test",
                dept_slot=4,
                exposure_status=ExposureStatus.NO_EXPOSURE,
                simulated_date=None,
                category="No Simulated Finding",
                severity="none",
                affected=(),
                explanation="Clean synthetic baseline persona with no simulated leakage findings.",
                actions=("Maintain routine account security checks.",),
            ),
        ),
    },
    MonitoringScenarioKey.AFTER_HOURS: {
        "title": "Unusual after-hours campus activity surge",
        "unit": "requests/hr",
        "series": [
            6.0, 22.0, 29.0, 26.0, 19.0, 9.0, 13.0, 18.0,
            27.0, 34.0, 38.0, 35.0, 31.0, 36.0, 37.0, 33.0,
            28.0, 24.0, 18.0, 15.0, 12.0, 9.5, 8.0, 6.5,
        ],
        "dept_ratios": (3.85, 1.45, 2.75, 1.05, 1.12),
        "review_steps": [
            "Audit after-hours remote sign-in sessions (01:00–04:00) against Computer Science and ECE lab authorizations.",
            "Inspect synthetic tuition-pay portal lure evidence for potential linkage to M2 phishing reports.",
            "Review any exposed fictional lab accounts and escalate reviewed findings into M5 investigation workflow.",
        ],
        "events": (
            _EventSeedSpec(
                offset_hours=1,
                title="Overnight SSO surge targeting bursar & CS accounts",
                event_type=MonitoringEventType.AFTER_HOURS,
                severity=IncidentSeverity.CRITICAL,
                dept_slot=0,
                explanation="Repeated overnight login probes referenced external lure host tuition-pay-desk.example.test during quiet campus hours (02:00 local).",
                statistical_basis="Observed 29.0 req/hr at 02:00 vs expected quiet-hours mean 4.0 (+/- 5.4) -> z = +4.63 (>4.0 sigma critical anomaly).",
                evidence=(
                    "Lure URL reference: https://tuition-pay-desk.example.test/urgent-fee",
                    "Test source block: 198.51.100.24 (RFC 5737)",
                    "Quiet-hours spike window: 01:00-04:00 local time",
                ),
                recommended_action="Mark reviewed, inspect linked phishing overlap in Threat Graph, and create an investigation brief.",
                observed_value=29.0,
                baseline_value=4.0,
                z_score=4.63,
            ),
            _EventSeedSpec(
                offset_hours=3,
                title="Simulated lab terminal token replay after midnight",
                event_type=MonitoringEventType.AFTER_HOURS,
                severity=IncidentSeverity.HIGH,
                dept_slot=2,
                explanation="Off-hours script activity detected from simulated ECE instrumentation host outside scheduled lab access hours.",
                statistical_basis="Observed 22.0 req/hr vs expected 4.0 (+/- 5.4) -> z = +3.33 (high statistical deviation).",
                evidence=("Synthetic IP: 198.51.100.41", "Simulated user agent mismatch"),
                recommended_action="Confirm with fictional department lab lead whether remote jobs were scheduled.",
                observed_value=22.0,
                baseline_value=4.0,
                z_score=3.33,
            ),
            _EventSeedSpec(
                offset_hours=5,
                title="Fictional lab portal credential exposure alert",
                event_type=MonitoringEventType.EXPOSURE,
                severity=IncidentSeverity.HIGH,
                dept_slot=0,
                explanation="Simulated external dataset check matched fictional CS researcher email with legacy lab wiki password reuse risk.",
                statistical_basis="Synthetic match in simulated legacy wiki dump tag SIM-LAB-WIKI-2026 (no real secrets inspected).",
                evidence=("Account: devansh.malhotra@demo-campus.example.test", "Affected: synthetic password hash placeholder + username"),
                recommended_action="Mark reviewed and advise fictional credential reset walkthrough.",
                observed_value=1.0,
                baseline_value=0.0,
                z_score=2.8,
            ),
            _EventSeedSpec(
                offset_hours=9,
                title="Early-morning directory enumeration velocity",
                event_type=MonitoringEventType.AUTH_VELOCITY,
                severity=IncidentSeverity.MEDIUM,
                dept_slot=1,
                explanation="Moderate burst of department lookup calls preceded daytime portal traffic.",
                statistical_basis="Observed 19.0 vs expected 6.0 (+/- 5.2) -> z = +2.50.",
                evidence=("Synthetic source: 192.0.2.77", "Department lookup endpoint telemetry"),
                recommended_action="Verify read-only directory throttling and rate limits.",
                observed_value=19.0,
                baseline_value=6.0,
                z_score=2.50,
            ),
            _EventSeedSpec(
                offset_hours=14,
                title="Simulated student portal off-hours file sync",
                event_type=MonitoringEventType.NETWORK_ANOMALY,
                severity=IncidentSeverity.MEDIUM,
                dept_slot=3,
                explanation="Slightly elevated aggregate transfer count from synthetic dormitory subnet at 03:30.",
                statistical_basis="Observed 14.0 vs expected 6.0 (+/- 4.0) -> z = +2.00.",
                evidence=("RFC 5737 subnet 192.0.2.0/24", "Aggregate statistical model only"),
                recommended_action="Review anomaly trend before escalating.",
                observed_value=14.0,
                baseline_value=6.0,
                z_score=2.00,
            ),
        ),
        "exposures": (
            _ExposureSeedSpec(
                account_label="Devansh Malhotra (M.Tech Embedded Lab)",
                fictional_email="devansh.malhotra@demo-campus.example.test",
                dept_slot=0,
                exposure_status=ExposureStatus.EXPOSED,
                simulated_date="2026-12-08",
                category="Simulated Legacy Wiki Exposure",
                severity="high",
                affected=("Fictional campus email", "Synthetic legacy salted hash label", "Department role"),
                explanation="Simulated scenario links fictional lab researcher to an outdated conference wiki export.",
                actions=("Rotate synthetic demo credentials.", "Terminate stale off-hours sessions.", "Enable hardware token MFA."),
            ),
            _ExposureSeedSpec(
                account_label="Rohan Deshmukh (ECE Senior)",
                fictional_email="rohan.deshmukh@demo-campus.example.test",
                dept_slot=2,
                exposure_status=ExposureStatus.EXPOSED,
                simulated_date="2026-11-29",
                category="Simulated External Tool Combo",
                severity="medium",
                affected=("Fictional campus email", "Display name"),
                explanation="Fictional senior account listed in a synthetic third-party CAD forum metadata export.",
                actions=("Avoid reusing institutional email passwords on vendor portals.",),
            ),
            _ExposureSeedSpec(
                account_label="Ananya Iyer (Mechanical Student)",
                fictional_email="ananya.iyer@demo-campus.example.test",
                dept_slot=3,
                exposure_status=ExposureStatus.NO_EXPOSURE,
                simulated_date=None,
                category="No Simulated Finding",
                severity="none",
                affected=(),
                explanation="Fictional account has zero matches across all synthetic exposure scenarios.",
                actions=("No action needed.",),
            ),
            _ExposureSeedSpec(
                account_label="Dr. Sunita Gokhale (ECE HOD)",
                fictional_email="sunita.gokhale@demo-campus.example.test",
                dept_slot=2,
                exposure_status=ExposureStatus.NO_EXPOSURE,
                simulated_date=None,
                category="No Simulated Finding",
                severity="none",
                affected=(),
                explanation="No synthetic credential exposures found for this fictional leadership profile.",
                actions=("Continue normal account protection.",),
            ),
        ),
    },
    MonitoringScenarioKey.AUTH_BURST: {
        "title": "Unexpected increase in authentication failures",
        "unit": "failed logins/hr",
        "series": [
            5.0, 4.0, 4.5, 5.0, 7.0, 9.0, 14.0, 21.0,
            32.0, 96.0, 148.0, 112.0, 64.0, 38.0, 36.0, 33.0,
            28.0, 25.0, 18.0, 14.0, 11.0, 9.0, 7.0, 6.0,
        ],
        "dept_ratios": (4.40, 3.65, 1.55, 1.15, 1.25),
        "review_steps": [
            "Review repeated authentication failures targeting CS & IT student personas from RFC 5737 test IP 203.0.113.45.",
            "Correlate credential-stuffing burst with scholarship phishing lures (sso-verify-scholarship.example.test) via M4 Threat Graph.",
            "Mark high-severity burst reviewed, create a demonstration incident, and route proposals through M5 human approval.",
        ],
        "events": (
            _EventSeedSpec(
                offset_hours=1,
                title="Credential-stuffing failure spike targeting scholarship lure victims",
                event_type=MonitoringEventType.AUTH_VELOCITY,
                severity=IncidentSeverity.CRITICAL,
                dept_slot=0,
                explanation="Simulated login telemetry shows 148 rapid authentication failures targeting accounts linked to recent sso-verify-scholarship.example.test phishing clicks.",
                statistical_basis="Observed 148.0 failures/hr vs expected 18.0 (+/- 6.0) -> z = +21.67 (extreme anomaly above 4.0 sigma threshold).",
                evidence=(
                    "Lure domain correlation: sso-verify-scholarship.example.test",
                    "Test IP source: 203.0.113.45 (RFC 5737 documentation block)",
                    "14 distinct fictional institutional accounts attempted inside 15 minutes",
                ),
                recommended_action="Mark reviewed, generate a linked demonstration incident, and initiate M5 AI Security Analyst investigation.",
                observed_value=148.0,
                baseline_value=18.0,
                z_score=21.67,
            ),
            _EventSeedSpec(
                offset_hours=2,
                title="Synthetic password-spraying sweep on IT & CS portals",
                event_type=MonitoringEventType.AUTH_VELOCITY,
                severity=IncidentSeverity.HIGH,
                dept_slot=1,
                explanation="Secondary burst attempted common seasonal passphrases across IT student test directory without triggering single-account lockouts immediately.",
                statistical_basis="Observed 112.0 failures/hr vs expected 18.0 (+/- 6.0) -> z = +15.67.",
                evidence=("Test IP: 203.0.113.46", "Uniform 2.4s synthetic inter-attempt spacing"),
                recommended_action="Inspect Login Anomaly alerts in Security Signals and review rate-limit coverage.",
                observed_value=112.0,
                baseline_value=18.0,
                z_score=15.67,
            ),
            _EventSeedSpec(
                offset_hours=4,
                title="Simulated student exposure match linked to password spraying",
                event_type=MonitoringEventType.EXPOSURE,
                severity=IncidentSeverity.HIGH,
                dept_slot=0,
                explanation="Fictional student profile shows simulated exposure in external study-app list overlapping the credential spray targets.",
                statistical_basis="Deterministic match against synthetic list SIM-STUDYAPP-EXPOSURE-2026.",
                evidence=("Fictional email: nisha.kulkarni@demo-campus.example.test", "Categories: Email, Synthetic plain digest marker"),
                recommended_action="Review fictional exposure item and initiate advisory remediation draft.",
                observed_value=3.0,
                baseline_value=0.4,
                z_score=4.33,
            ),
            _EventSeedSpec(
                offset_hours=7,
                title="Unusual gateway retry traffic around authentication proxy",
                event_type=MonitoringEventType.NETWORK_ANOMALY,
                severity=IncidentSeverity.MEDIUM,
                dept_slot=2,
                explanation="Moderate retry pressure on simulated SSO proxy endpoint concurrent with authentication failure wave.",
                statistical_basis="Observed 64.0 vs expected 31.0 (+/- 9.0) -> z = +3.67.",
                evidence=("Synthetic proxy group: sso-edge-sim", "Non-production test metrics"),
                recommended_action="Verify automated lockout policies did not disrupt genuine daytime students.",
                observed_value=64.0,
                baseline_value=31.0,
                z_score=3.67,
            ),
        ),
        "exposures": (
            _ExposureSeedSpec(
                account_label="Nisha Kulkarni (IT Department Student)",
                fictional_email="nisha.kulkarni@demo-campus.example.test",
                dept_slot=1,
                exposure_status=ExposureStatus.EXPOSED,
                simulated_date="2026-12-12",
                category="Simulated Third-Party Study App Exposure",
                severity="high",
                affected=("Fictional campus email", "Username", "Simulated password hash category"),
                explanation="Fictional study-app simulation overlaps accounts targeted during the synthetic credential-stuffing burst.",
                actions=("Issue password rotation guidance.", "Revoke simulated refresh sessions.", "Review MFA enrollment."),
            ),
            _ExposureSeedSpec(
                account_label="Divya Menon (M.Sc. Computer Science)",
                fictional_email="divya.menon@demo-campus.example.test",
                dept_slot=0,
                exposure_status=ExposureStatus.EXPOSED,
                simulated_date="2026-11-30",
                category="Simulated Coding Contest Mirror",
                severity="medium",
                affected=("Fictional campus email", "Handle"),
                explanation="Simulated contest platform exposure containing fictional academic email addresses without plaintext passwords.",
                actions=("Ensure unique password vs university SSO.", "Watch for targeted scholarship phishing lures."),
            ),
            _ExposureSeedSpec(
                account_label="Prof. Arvind Subramanian (IT Faculty)",
                fictional_email="arvind.subramanian@demo-campus.example.test",
                dept_slot=1,
                exposure_status=ExposureStatus.NO_EXPOSURE,
                simulated_date=None,
                category="No Simulated Finding",
                severity="none",
                affected=(),
                explanation="No fictional exposure findings recorded for this faculty persona.",
                actions=("No remediation action required.",),
            ),
            _ExposureSeedSpec(
                account_label="Kabir Nair (BBA Analytics)",
                fictional_email="kabir.nair@demo-campus.example.test",
                dept_slot=4,
                exposure_status=ExposureStatus.NO_EXPOSURE,
                simulated_date=None,
                category="No Simulated Finding",
                severity="none",
                affected=(),
                explanation="Clean fictional student profile in current scenario.",
                actions=("Continue routine MFA usage.",),
            ),
        ),
    },
    MonitoringScenarioKey.TRAFFIC_SPIKE: {
        "title": "Abnormal aggregate outbound traffic volume",
        "unit": "MB/hr (synthetic)",
        "series": [
            48.0, 42.0, 45.0, 50.0, 62.0, 74.0, 88.0, 102.0,
            116.0, 128.0, 134.0, 125.0, 118.0, 260.0, 420.0, 385.0,
            195.0, 122.0, 98.0, 82.0, 70.0, 60.0, 54.0, 49.0,
        ],
        "dept_ratios": (3.20, 3.45, 1.35, 1.10, 1.25),
        "review_steps": [
            "Investigate aggregate simulated transfer spike peaking at 420 MB/hr vs 115 MB/hr historical daytime average.",
            "Review repeated staging destination portal-mirror-docs.example.test (no live packet inspection performed).",
            "Convert reviewed critical egress anomaly to a demonstration incident in Demo mode for M5 review.",
        ],
        "events": (
            _EventSeedSpec(
                offset_hours=1,
                title="Synthetic bulk archive transfer toward unverified mirror host",
                event_type=MonitoringEventType.NETWORK_ANOMALY,
                severity=IncidentSeverity.CRITICAL,
                dept_slot=1,
                explanation="Aggregate synthetic transfer telemetry spiked 3.65x above expected afternoon departmental baseline toward portal-mirror-docs.example.test.",
                statistical_basis="Observed 420.0 MB/hr vs expected 115.0 (+/- 22.0) -> z = +13.86 (>4.0 sigma aggregate anomaly).",
                evidence=(
                    "Synthetic destination: https://portal-mirror-docs.example.test/export-sync",
                    "Test egress relay: 192.0.2.155 (RFC 5737)",
                    "Aggregate statistical simulation only — zero packet capture",
                ),
                recommended_action="Mark reviewed, inspect linked department records, and escalate to AI Security Analyst.",
                observed_value=420.0,
                baseline_value=115.0,
                z_score=13.86,
            ),
            _EventSeedSpec(
                offset_hours=2,
                title="Elevated automated scraper-style requests in CS research block",
                event_type=MonitoringEventType.NETWORK_ANOMALY,
                severity=IncidentSeverity.HIGH,
                dept_slot=0,
                explanation="Simulated sustained afternoon surge in repository sync requests exceeding normal mean + 3 sigma.",
                statistical_basis="Observed 385.0 MB/hr vs expected 115.0 (+/- 22.0) -> z = +12.27.",
                evidence=("Synthetic subnet tag: CS-RESEARCH-SIM", "Zero real host discovery conducted"),
                recommended_action="Confirm legitimate thesis synchronization jobs before closing.",
                observed_value=385.0,
                baseline_value=115.0,
                z_score=12.27,
            ),
            _EventSeedSpec(
                offset_hours=4,
                title="Fictional repository token exposure simulation",
                event_type=MonitoringEventType.EXPOSURE,
                severity=IncidentSeverity.HIGH,
                dept_slot=1,
                explanation="Synthetic static scanner check flagged a fictional sample API token string in a demo public repo template.",
                statistical_basis="Deterministic simulation record SIM-TOKEN-SAMPLE-2026 (no live GitHub scraping).",
                evidence=("Fictional user: siddharth.joshi@demo-campus.example.test", "Sample tag: DEMO_PLACEHOLDER_TOKEN"),
                recommended_action="Revoke placeholder token and review departmental secret scanning checklist.",
                observed_value=1.0,
                baseline_value=0.0,
                z_score=3.1,
            ),
            _EventSeedSpec(
                offset_hours=8,
                title="Minor API burst during student registration window",
                event_type=MonitoringEventType.AUTH_VELOCITY,
                severity=IncidentSeverity.LOW,
                dept_slot=4,
                explanation="Slightly elevated login token refreshes attributable to synthetic course enrollment timing.",
                statistical_basis="Observed 134.0 vs expected 118.0 (+/- 22.0) -> z = +0.73 (within normal bounds).",
                evidence=("Registration period simulation",),
                recommended_action="No intervention needed; normal seasonal variance.",
                observed_value=134.0,
                baseline_value=118.0,
                z_score=0.73,
            ),
        ),
        "exposures": (
            _ExposureSeedSpec(
                account_label="Siddharth Joshi (IT Research Assistant)",
                fictional_email="siddharth.joshi@demo-campus.example.test",
                dept_slot=1,
                exposure_status=ExposureStatus.EXPOSED,
                simulated_date="2026-12-15",
                category="Simulated Public Template Secret",
                severity="high",
                affected=("Fictional campus email", "Simulated read-only token placeholder"),
                explanation="Educational simulation depicting accidental commit of a placeholder token alongside a fictional institutional email.",
                actions=("Rotate affected simulated credentials immediately.", "Adopt pre-commit secret scanning."),
            ),
            _ExposureSeedSpec(
                account_label="Ishaan Banerjee (Mechanical Lab)",
                fictional_email="ishaan.banerjee@demo-campus.example.test",
                dept_slot=3,
                exposure_status=ExposureStatus.EXPOSED,
                simulated_date="2026-10-19",
                category="Simulated Conference Newsletter",
                severity="low",
                affected=("Fictional campus email",),
                explanation="Minor metadata exposure in fictional engineering symposium attendee brochure.",
                actions=("Stay alert for unsolicited conference fee phishing emails.",),
            ),
            _ExposureSeedSpec(
                account_label="Dr. Nandini Chatterjee (BA Faculty)",
                fictional_email="nandini.chatterjee@demo-campus.example.test",
                dept_slot=4,
                exposure_status=ExposureStatus.NO_EXPOSURE,
                simulated_date=None,
                category="No Simulated Finding",
                severity="none",
                affected=(),
                explanation="Clean fictional profile in synthetic exposure check.",
                actions=("No action needed.",),
            ),
            _ExposureSeedSpec(
                account_label="Kavya Hegde (Mechanical Student)",
                fictional_email="kavya.hegde@demo-campus.example.test",
                dept_slot=3,
                exposure_status=ExposureStatus.NO_EXPOSURE,
                simulated_date=None,
                category="No Simulated Finding",
                severity="none",
                affected=(),
                explanation="Zero simulated findings matched this fictional student persona.",
                actions=("Keep MFA enabled.",),
            ),
        ),
    },
}


def _resolve_departments(db: Session, institution_id: str) -> list[Department]:
    return list(
        db.scalars(
            select(Department)
            .where(Department.institution_id == institution_id)
            .order_by(Department.name.asc())
        ).all()
    )


def _seed_scenario_rows(
    db: Session,
    *,
    institution_id: str,
    scenario_key: MonitoringScenarioKey,
    now: datetime,
) -> None:
    """Idempotently populate events and fictional exposures for (institution_id, scenario_key)."""
    existing_evt = db.scalar(
        select(MonitoringEvent.id)
        .where(
            MonitoringEvent.institution_id == institution_id,
            MonitoringEvent.scenario_key == scenario_key,
        )
        .limit(1)
    )
    existing_exp = db.scalar(
        select(MonitoringExposure.id)
        .where(
            MonitoringExposure.institution_id == institution_id,
            MonitoringExposure.scenario_key == scenario_key,
        )
        .limit(1)
    )
    if existing_evt is not None and existing_exp is not None:
        return

    cfg = _SCENARIO_CONFIGS[scenario_key]
    code = _SCENARIO_SHORT_CODE[scenario_key]
    depts = _resolve_departments(db, institution_id)

    def _pick_dept(slot: int) -> tuple[str | None, str]:
        if depts:
            chosen = depts[slot % len(depts)]
            return chosen.id, chosen.name
        return None, _DEFAULT_DEPT_NAMES[slot % len(_DEFAULT_DEPT_NAMES)]

    if existing_evt is None:
        evt_specs: tuple[_EventSeedSpec, ...] = cfg["events"]
        for idx, spec in enumerate(evt_specs, start=1):
            dept_id, dept_name = _pick_dept(spec.dept_slot)
            ev_ts = now - timedelta(hours=spec.offset_hours, minutes=idx * 7)
            db.add(
                MonitoringEvent(
                    institution_id=institution_id,
                    scenario_key=scenario_key,
                    reference=f"MON-{code}-{idx:03d}",
                    title=spec.title,
                    event_type=spec.event_type,
                    severity=spec.severity,
                    department_name=dept_name,
                    department_id=dept_id,
                    explanation=spec.explanation,
                    statistical_basis=spec.statistical_basis,
                    evidence_json=list(spec.evidence),
                    recommended_action=spec.recommended_action,
                    observed_value=spec.observed_value,
                    baseline_value=spec.baseline_value,
                    z_score=spec.z_score,
                    review_status=MonitoringEventStatus.OPEN,
                    event_timestamp=ev_ts,
                )
            )

    if existing_exp is None:
        exp_specs: tuple[_ExposureSeedSpec, ...] = cfg["exposures"]
        for idx, exp in enumerate(exp_specs, start=1):
            _d_id, dept_name = _pick_dept(exp.dept_slot)
            db.add(
                MonitoringExposure(
                    institution_id=institution_id,
                    scenario_key=scenario_key,
                    reference=f"EXP-{code}-{idx:03d}",
                    account_label=exp.account_label,
                    fictional_email=exp.fictional_email,
                    department_name=dept_name,
                    exposure_status=exp.exposure_status,
                    simulated_exposure_date=exp.simulated_date,
                    exposure_category=exp.category,
                    severity=exp.severity,
                    affected_data_categories=list(exp.affected),
                    explanation=exp.explanation,
                    recommended_actions=list(exp.actions),
                    review_status=ExposureReviewStatus.UNRESOLVED,
                )
            )


def seed_demo_security_monitoring(
    db: Session,
    *,
    institution_id: str,
    now: datetime | None = None,
) -> None:
    """Seed deterministic initial M7 workspace state inside an isolated demo workspace."""
    current_now = now or utc_now()
    ws = db.get(MonitoringWorkspace, institution_id)
    if ws is None:
        ws = MonitoringWorkspace(
            institution_id=institution_id,
            active_scenario=MonitoringScenarioKey.NORMAL,
            last_generated_at=current_now,
        )
        db.add(ws)
    else:
        ws.active_scenario = MonitoringScenarioKey.NORMAL
        ws.last_generated_at = current_now

    _seed_scenario_rows(
        db,
        institution_id=institution_id,
        scenario_key=MonitoringScenarioKey.NORMAL,
        now=current_now,
    )


def _ensure_monitoring_ready(
    db: Session,
    *,
    institution_id: str,
    requested_scenario: MonitoringScenarioKey | None = None,
) -> MonitoringWorkspace:
    """Ensure workspace row and requested scenario fixtures exist idempotently."""
    now = utc_now()
    ws = db.get(MonitoringWorkspace, institution_id)
    created_ws = False
    if ws is None:
        ws = MonitoringWorkspace(
            institution_id=institution_id,
            active_scenario=requested_scenario or MonitoringScenarioKey.NORMAL,
            last_generated_at=now,
        )
        db.add(ws)
        created_ws = True

    target_scenario = requested_scenario or ws.active_scenario
    before_evt = db.scalar(
        select(MonitoringEvent.id)
        .where(
            MonitoringEvent.institution_id == institution_id,
            MonitoringEvent.scenario_key == target_scenario,
        )
        .limit(1)
    )
    _seed_scenario_rows(
        db,
        institution_id=institution_id,
        scenario_key=target_scenario,
        now=now,
    )
    if created_ws or before_evt is None:
        db.commit()
        db.refresh(ws)
    return ws


def _sync_linked_investigations(
    db: Session,
    *,
    institution_id: str,
    events: Sequence[MonitoringEvent],
) -> None:
    """Attach linked M5 investigation references whenever a converted demo incident has a brief."""
    inc_ids = {ev.linked_incident_id for ev in events if ev.linked_incident_id}
    if not inc_ids:
        return
    invs = list(
        db.scalars(
            select(Investigation)
            .where(Investigation.institution_id == institution_id)
            .order_by(Investigation.created_at.desc())
        ).all()
    )
    inc_to_inv: dict[str, tuple[str, str]] = {}
    for inv in invs:
        for src_id in inv.source_incident_ids or []:
            if src_id in inc_ids and src_id not in inc_to_inv:
                inc_to_inv[src_id] = (inv.id, inv.reference)

    dirty = False
    for ev in events:
        if ev.linked_incident_id and ev.linked_incident_id in inc_to_inv:
            inv_id, inv_ref = inc_to_inv[ev.linked_incident_id]
            if ev.linked_investigation_id != inv_id or ev.linked_investigation_reference != inv_ref:
                ev.linked_investigation_id = inv_id
                ev.linked_investigation_reference = inv_ref
                dirty = True
    if dirty:
        db.commit()


def _to_event_item(ev: MonitoringEvent) -> MonitoringEventItem:
    return MonitoringEventItem(
        id=ev.id,
        reference=ev.reference,
        scenario_key=ev.scenario_key,
        title=ev.title,
        event_type=ev.event_type,
        severity=ev.severity,
        department_name=ev.department_name,
        department_id=ev.department_id,
        explanation=ev.explanation,
        statistical_basis=ev.statistical_basis,
        evidence=list(ev.evidence_json or []),
        recommended_action=ev.recommended_action,
        observed_value=ev.observed_value,
        baseline_value=ev.baseline_value,
        z_score=ev.z_score,
        review_status=ev.review_status,
        review_note=ev.review_note,
        dismiss_reason=ev.dismiss_reason,
        reviewed_at=ensure_utc(ev.reviewed_at) if ev.reviewed_at else None,
        linked_incident_id=ev.linked_incident_id,
        linked_incident_reference=ev.linked_incident_reference,
        linked_investigation_id=ev.linked_investigation_id,
        linked_investigation_reference=ev.linked_investigation_reference,
        event_timestamp=ensure_utc(ev.event_timestamp),
        created_at=ensure_utc(ev.created_at),
    )


def _to_exposure_item(exp: MonitoringExposure) -> MonitoringExposureItem:
    return MonitoringExposureItem(
        id=exp.id,
        reference=exp.reference,
        scenario_key=exp.scenario_key,
        account_label=exp.account_label,
        fictional_email=exp.fictional_email,
        department_name=exp.department_name,
        exposure_status=exp.exposure_status,
        simulated_exposure_date=exp.simulated_exposure_date,
        exposure_category=exp.exposure_category,
        severity=exp.severity,
        affected_data_categories=list(exp.affected_data_categories or []),
        explanation=exp.explanation,
        recommended_actions=list(exp.recommended_actions or []),
        review_status=exp.review_status,
        review_note=exp.review_note,
        reviewed_at=ensure_utc(exp.reviewed_at) if exp.reviewed_at else None,
    )


def _build_network_panel(
    *,
    scenario_key: MonitoringScenarioKey,
    dept_breakdown: list[MonitoringDepartmentBreakdown],
    events: Sequence[MonitoringEvent],
) -> NetworkAnomalyPanelData:
    cfg = _SCENARIO_CONFIGS[scenario_key]
    observed_series: list[float] = list(cfg["series"])
    if scenario_key == MonitoringScenarioKey.TRAFFIC_SPIKE:
        baseline_series = [b * 3.05 for b in _NORMAL_BASELINE_24H]
    else:
        baseline_series = list(_NORMAL_BASELINE_24H)

    base_mean = round(mean(baseline_series), 2)
    base_std = round(max(pstdev(baseline_series), 1.0), 2)

    points: list[SimulatedActivityPoint] = []
    peak_obs = 0.0
    peak_z = 0.0
    unit = cfg["unit"]

    for hr, (exp_v, obs_v) in enumerate(zip(baseline_series, observed_series)):
        local_std = max(base_std * 0.45, 4.0)
        z_val = round((obs_v - exp_v) / local_std, 2)
        if abs(z_val) > abs(peak_z):
            peak_z = z_val
        if obs_v > peak_obs:
            peak_obs = obs_v
        points.append(
            SimulatedActivityPoint(
                slot_label=f"{hr:02d}:00",
                hour_index=hr,
                expected_baseline=round(exp_v, 1),
                observed_value=round(obs_v, 1),
                z_score=z_val,
                is_anomalous=z_val >= 2.0,
                unit_label=unit,
            )
        )

    event_max_z = max((ev.z_score or 0.0 for ev in events), default=peak_z)
    effective_peak_z = round(max(peak_z, event_max_z), 2)
    if effective_peak_z >= 4.0:
        overall_sev = IncidentSeverity.CRITICAL
    elif effective_peak_z >= 2.5:
        overall_sev = IncidentSeverity.HIGH
    elif effective_peak_z >= 1.5:
        overall_sev = IncidentSeverity.MEDIUM
    else:
        overall_sev = IncidentSeverity.LOW

    indicators: list[AnomalyIndicatorItem] = []
    for ev in events:
        if (ev.z_score or 0.0) >= 1.5 or ev.event_type in (
            MonitoringEventType.AFTER_HOURS,
            MonitoringEventType.AUTH_VELOCITY,
            MonitoringEventType.NETWORK_ANOMALY,
        ):
            indicators.append(
                AnomalyIndicatorItem(
                    code=ev.reference,
                    title=ev.title,
                    metric_name=unit,
                    expected_baseline=f"{ev.baseline_value:.1f} {unit}" if ev.baseline_value is not None else "N/A",
                    observed_value=f"{ev.observed_value:.1f} {unit}" if ev.observed_value is not None else "N/A",
                    z_score=round(ev.z_score or 0.0, 2),
                    severity=ev.severity,
                    explanation=ev.statistical_basis,
                    recommended_steps=[ev.recommended_action],
                )
            )

    summary_msg = (
        f"Scenario '{cfg['title']}' compares 24 hourly synthetic intervals against baseline mean {base_mean} {unit}. "
        f"Maximum observed deviation reaches z = {effective_peak_z:+.2f} ({overall_sev.value} severity tier)."
    )
    basis_msg = (
        "Classification uses transparent z-score thresholds over synthetic hourly baselines: "
        "|z| < 1.5 = normal/low, 1.5..2.49 = medium, 2.5..3.99 = high, >= 4.0 = critical."
    )

    return NetworkAnomalyPanelData(
        scenario_key=scenario_key,
        scenario_title=cfg["title"],
        telemetry_unit=unit,
        baseline_mean=base_mean,
        baseline_stddev=base_std,
        observed_peak=round(peak_obs, 1),
        peak_z_score=effective_peak_z,
        overall_severity=overall_sev,
        statistical_summary=summary_msg,
        classification_basis=basis_msg,
        activity_series=points,
        indicators=indicators[:6],
        department_comparison=dept_breakdown,
        recommended_review_steps=list(cfg["review_steps"]),
    )


def get_monitoring_overview(
    db: Session,
    *,
    actor: User,
    institution_id: str,
    scenario: MonitoringScenarioKey | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    department: str | None = None,
    event_type: MonitoringEventType | None = None,
    severity: IncidentSeverity | None = None,
    review_status: MonitoringEventStatus | None = None,
    search: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> MonitoringOverviewResponse:
    """Return institution-scoped synthetic monitoring dashboard, derived strictly from DB fixtures."""
    institution = db.get(Institution, institution_id)
    if institution is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institution not found.")

    if date_from is not None and date_to is not None and date_from > date_to:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="'date_from' cannot be after 'date_to'.",
        )

    ws = _ensure_monitoring_ready(
        db,
        institution_id=institution_id,
        requested_scenario=scenario,
    )
    active_scenario = scenario or ws.active_scenario

    all_scenario_events = list(
        db.scalars(
            select(MonitoringEvent)
            .where(
                MonitoringEvent.institution_id == institution_id,
                MonitoringEvent.scenario_key == active_scenario,
            )
            .order_by(MonitoringEvent.event_timestamp.desc())
        ).all()
    )
    _sync_linked_investigations(db, institution_id=institution_id, events=all_scenario_events)

    exposures = list(
        db.scalars(
            select(MonitoringExposure)
            .where(
                MonitoringExposure.institution_id == institution_id,
                MonitoringExposure.scenario_key == active_scenario,
            )
            .order_by(MonitoringExposure.exposure_status.asc(), MonitoringExposure.reference.asc())
        ).all()
    )

    # Apply filters in Python cleanly over the bounded institution scenario events so KPIs & lists match 1:1
    dept_filter = (department or "").strip().lower()
    search_q = (search or "").strip().lower()

    filtered_events: list[MonitoringEvent] = []
    for ev in all_scenario_events:
        ev_date = ensure_utc(ev.event_timestamp).date()
        if date_from is not None and ev_date < date_from:
            continue
        if date_to is not None and ev_date > date_to:
            continue
        if dept_filter and dept_filter != "all" and ev.department_name.lower() != dept_filter:
            continue
        if event_type is not None and ev.event_type != event_type:
            continue
        if severity is not None and ev.severity != severity:
            continue
        if review_status is not None and ev.review_status != review_status:
            continue
        if search_q:
            haystack = f"{ev.reference} {ev.title} {ev.department_name} {ev.explanation} {' '.join(ev.evidence_json or [])}".lower()
            if search_q not in haystack:
                continue
        filtered_events.append(ev)

    total_matching = len(filtered_events)
    page_events = filtered_events[offset : offset + limit]

    # Severity distribution derived from filtered events
    sev_counts: Counter[IncidentSeverity] = Counter(ev.severity for ev in filtered_events)
    sev_labels = {
        IncidentSeverity.CRITICAL: "Critical",
        IncidentSeverity.HIGH: "High",
        IncidentSeverity.MEDIUM: "Medium",
        IncidentSeverity.LOW: "Low",
    }
    sev_dist = [
        MonitoringSeverityBucket(
            severity=s,
            label=sev_labels[s],
            count=sev_counts.get(s, 0),
            percentage=round((sev_counts.get(s, 0) / total_matching) * 100.0, 1)
            if total_matching > 0
            else 0.0,
        )
        for s in (
            IncidentSeverity.CRITICAL,
            IncidentSeverity.HIGH,
            IncidentSeverity.MEDIUM,
            IncidentSeverity.LOW,
        )
    ]

    # Department breakdown combining filtered events + scenario synthetic department load
    depts_available = sorted({ev.department_name for ev in all_scenario_events} | {d.name for d in _resolve_departments(db, institution_id)})
    cfg = _SCENARIO_CONFIGS[active_scenario]
    ratios: tuple[float, ...] = cfg["dept_ratios"]
    dept_breakdown: list[MonitoringDepartmentBreakdown] = []
    for idx, d_name in enumerate(depts_available):
        d_evts = [ev for ev in filtered_events if ev.department_name == d_name]
        ratio = ratios[idx % len(ratios)]
        base_dept = 18.0
        obs_dept = round(base_dept * ratio, 1)
        dev_pct = round(((obs_dept - base_dept) / base_dept) * 100.0, 1)
        z_dept = round((obs_dept - base_dept) / 4.5, 2)
        dept_breakdown.append(
            MonitoringDepartmentBreakdown(
                department_name=d_name,
                event_count=len(d_evts),
                open_review_count=sum(1 for e in d_evts if e.review_status == MonitoringEventStatus.OPEN),
                high_critical_count=sum(
                    1
                    for e in d_evts
                    if e.severity in (IncidentSeverity.HIGH, IncidentSeverity.CRITICAL)
                ),
                observed_activity=obs_dept,
                expected_baseline=base_dept,
                deviation_pct=dev_pct,
                z_score=z_dept,
            )
        )
    dept_breakdown.sort(key=lambda d: (-d.z_score, -d.event_count, d.department_name))

    exposure_findings = [e for e in exposures if e.exposure_status == ExposureStatus.EXPOSED]
    anomaly_events_cnt = sum(
        1
        for e in filtered_events
        if e.event_type != MonitoringEventType.EXPOSURE and (e.z_score or 0.0) >= 1.5
    )

    metrics = MonitoringOverviewMetrics(
        simulated_event_count=total_matching,
        total_scenario_events=len(all_scenario_events),
        exposure_findings_count=len(exposure_findings),
        total_exposure_accounts=len(exposures),
        unresolved_exposures_count=sum(
            1 for e in exposure_findings if e.review_status == ExposureReviewStatus.UNRESOLVED
        ),
        anomaly_count=anomaly_events_cnt,
        events_requiring_review=sum(
            1 for e in filtered_events if e.review_status == MonitoringEventStatus.OPEN
        ),
        linked_incidents_count=sum(
            1 for e in all_scenario_events if e.linked_incident_id is not None
        ),
    )

    network_panel = _build_network_panel(
        scenario_key=active_scenario,
        dept_breakdown=dept_breakdown,
        events=all_scenario_events,
    )

    is_demo = bool(institution.is_demo)
    demo_notice = (
        None
        if is_demo
        else (
            "Synthetic educational telemetry only. Converting simulated events into demonstration "
            "incidents is disabled inside live institutional portals so real analytics and exports stay isolated."
        )
    )

    return MonitoringOverviewResponse(
        telemetry_disclaimer=TELEMETRY_DISCLAIMER,
        is_demo_workspace=is_demo,
        can_create_demo_incident=is_demo,
        demo_restriction_notice=demo_notice,
        active_scenario=active_scenario,
        last_updated_at=ensure_utc(ws.last_generated_at),
        available_scenarios=list(SCENARIO_OPTIONS),
        available_departments=depts_available,
        metrics=metrics,
        severity_distribution=sev_dist,
        department_breakdown=dept_breakdown,
        network_anomalies=network_panel,
        exposures=[_to_exposure_item(e) for e in exposures],
        events=[_to_event_item(e) for e in page_events],
        total_matching_events=total_matching,
        limit=limit,
        offset=offset,
    )


def select_monitoring_scenario(
    db: Session,
    *,
    actor: User,
    institution_id: str,
    scenario_key: MonitoringScenarioKey,
    ip_address: str | None,
) -> MonitoringOverviewResponse:
    """Switch active M7 telemetry scenario cleanly and persist selection."""
    now = utc_now()
    ws = _ensure_monitoring_ready(
        db,
        institution_id=institution_id,
        requested_scenario=scenario_key,
    )
    ws.active_scenario = scenario_key
    ws.last_generated_at = now
    ws.updated_by = actor.id

    write_audit_log(
        db,
        institution_id=institution_id,
        actor_user_id=actor.id,
        action="security_monitoring.scenario_selected",
        entity_type="monitoring_workspace",
        entity_id=institution_id,
        metadata={"scenario_key": scenario_key.value},
        ip_address=ip_address,
    )
    db.commit()
    return get_monitoring_overview(
        db,
        actor=actor,
        institution_id=institution_id,
        scenario=scenario_key,
    )


def reset_monitoring_workspace(
    db: Session,
    *,
    actor: User,
    institution_id: str,
    confirm: bool,
    ip_address: str | None,
) -> MonitoringOverviewResponse:
    """Reset institution M7 synthetic events & exposures back to initial deterministic state."""
    if not confirm:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Explicit confirmation is required to reset simulated monitoring telemetry.",
        )

    now = utc_now()
    ws = db.get(MonitoringWorkspace, institution_id)
    active_scen = ws.active_scenario if ws else MonitoringScenarioKey.NORMAL

    db.execute(
        delete(MonitoringEvent).where(MonitoringEvent.institution_id == institution_id)
    )
    db.execute(
        delete(MonitoringExposure).where(MonitoringExposure.institution_id == institution_id)
    )
    if ws is None:
        ws = MonitoringWorkspace(
            institution_id=institution_id,
            active_scenario=active_scen,
            last_generated_at=now,
            updated_by=actor.id,
        )
        db.add(ws)
    else:
        ws.last_generated_at = now
        ws.updated_by = actor.id

    _seed_scenario_rows(
        db,
        institution_id=institution_id,
        scenario_key=active_scen,
        now=now,
    )
    write_audit_log(
        db,
        institution_id=institution_id,
        actor_user_id=actor.id,
        action="security_monitoring.reset",
        entity_type="monitoring_workspace",
        entity_id=institution_id,
        metadata={"scenario_key": active_scen.value},
        ip_address=ip_address,
    )
    db.commit()
    return get_monitoring_overview(
        db,
        actor=actor,
        institution_id=institution_id,
        scenario=active_scen,
    )


def review_monitoring_exposure(
    db: Session,
    *,
    actor: User,
    institution_scope: str | None,
    exposure_id: str,
    review_status: ExposureReviewStatus,
    review_note: str | None,
    ip_address: str | None,
) -> MonitoringExposureItem:
    """Update fictional account exposure review state with institution isolation & audit logging."""
    exp = require_institution_record(
        db.get(MonitoringExposure, exposure_id),
        institution_scope,
        detail="Simulated exposure finding not found.",
    )
    exp.review_status = review_status
    exp.review_note = (review_note or "").strip() or None
    exp.reviewed_by = actor.id
    exp.reviewed_at = utc_now()

    write_audit_log(
        db,
        institution_id=exp.institution_id,
        actor_user_id=actor.id,
        action="security_monitoring.exposure_reviewed",
        entity_type="monitoring_exposure",
        entity_id=exp.id,
        metadata={
            "reference": exp.reference,
            "review_status": review_status.value,
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(exp)
    return _to_exposure_item(exp)


def review_monitoring_event(
    db: Session,
    *,
    actor: User,
    institution_scope: str | None,
    event_id: str,
    action: str,
    note: str | None,
    dismiss_reason: str | None,
    ip_address: str | None,
) -> MonitoringEventItem:
    """Review or dismiss a simulated monitoring event and log the decision."""
    ev = require_institution_record(
        db.get(MonitoringEvent, event_id),
        institution_scope,
        detail="Simulated monitoring event not found.",
    )
    now = utc_now()
    clean_note = (note or "").strip() or None
    clean_reason = (dismiss_reason or "").strip() or None

    if action == "dismiss":
        if ev.linked_incident_id is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Monitoring events linked to a demonstration incident cannot be dismissed.",
            )
        if not clean_reason or len(clean_reason) < 5:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Please provide a brief reason (at least 5 characters) when dismissing an event.",
            )
        ev.review_status = MonitoringEventStatus.DISMISSED
        ev.dismiss_reason = clean_reason
        if clean_note:
            ev.review_note = clean_note
        audit_action = "security_monitoring.event_dismissed"
    else:
        ev.review_status = MonitoringEventStatus.REVIEWED
        ev.dismiss_reason = None
        if clean_note is not None:
            ev.review_note = clean_note
        audit_action = "security_monitoring.event_reviewed"

    ev.reviewed_by = actor.id
    ev.reviewed_at = now

    write_audit_log(
        db,
        institution_id=ev.institution_id,
        actor_user_id=actor.id,
        action=audit_action,
        entity_type="monitoring_event",
        entity_id=ev.id,
        metadata={
            "reference": ev.reference,
            "scenario_key": ev.scenario_key.value,
            "review_status": ev.review_status.value,
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(ev)
    return _to_event_item(ev)


def _derive_incident_payload_from_event(ev: MonitoringEvent) -> tuple[IncidentType, str, str | None]:
    """Build synthetic incident fields from an M7 event while preserving genuine M4 graph links."""
    ev_urls = [
        line.split(": ", 1)[1].strip()
        for line in (ev.evidence_json or [])
        if "https://" in line
    ]
    extracted_url = ev_urls[0] if ev_urls else None
    if extracted_url is None:
        for line in ev.evidence_json or []:
            if "example.test" in line:
                for token in line.replace(",", " ").split():
                    if "example.test" in token and not "@" in token:
                        extracted_url = f"https://{token.strip(' .')}/alert-source"
                        break
            if extracted_url:
                break

    if ev.event_type in (MonitoringEventType.AUTH_VELOCITY, MonitoringEventType.AFTER_HOURS):
        inc_type = (
            IncidentType.PHISHING
            if extracted_url and ("scholarship" in extracted_url or "tuition" in extracted_url)
            else IncidentType.SUSPICIOUS_LOGIN
        )
    elif ev.event_type == MonitoringEventType.NETWORK_ANOMALY:
        inc_type = IncidentType.DATA_EXPOSURE
    else:
        inc_type = IncidentType.OTHER

    evidence_text = "; ".join(ev.evidence_json or [])
    desc = (
        f"[Simulated M7 Monitoring Follow-up: {ev.reference}] {ev.title}. "
        f"{ev.explanation} Statistical basis: {ev.statistical_basis}"
        + (f" Supporting indicators: {evidence_text}" if evidence_text else "")
    )
    return inc_type, desc[:4900], extracted_url


def create_demo_incident_from_monitoring_event(
    db: Session,
    *,
    actor: User,
    institution_scope: str | None,
    event_id: str,
    confirm: bool,
    ip_address: str | None,
) -> EventCreateIncidentResponse:
    """Convert a reviewed synthetic M7 event into a demo incident strictly inside isolated Demo workspaces."""
    if not confirm:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Explicit confirmation is required before creating a demonstration incident.",
        )

    ev = require_institution_record(
        db.get(MonitoringEvent, event_id),
        institution_scope,
        detail="Simulated monitoring event not found.",
    )
    institution = db.get(Institution, ev.institution_id)
    if institution is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institution not found.")

    if not institution.is_demo or not actor.is_demo:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Creating demonstration incidents from simulated M7 events is permitted only inside "
                "isolated Judge Demo workspaces to prevent contaminating live institutional analytics or reports."
            ),
        )

    if ev.review_status == MonitoringEventStatus.DISMISSED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Dismissed monitoring events cannot be escalated into a demonstration incident.",
        )
    if ev.review_status != MonitoringEventStatus.REVIEWED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Mark the event as reviewed before creating a linked demonstration incident.",
        )
    if ev.linked_incident_id is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A demonstration incident ({ev.linked_incident_reference or ev.linked_incident_id}) has already been created for this event.",
        )

    now = utc_now()
    demo_ws = db.scalar(
        select(DemoWorkspace).where(DemoWorkspace.institution_id == institution.id)
    )
    reporter_id = (
        demo_ws.student_user_id
        if demo_ws is not None
        else actor.id
    )

    inc_type, desc, susp_url = _derive_incident_payload_from_event(ev)
    rule_sev = determine_initial_severity(inc_type, susp_url)
    sev_order = {
        IncidentSeverity.LOW: 1,
        IncidentSeverity.MEDIUM: 2,
        IncidentSeverity.HIGH: 3,
        IncidentSeverity.CRITICAL: 4,
    }
    final_sev = ev.severity if sev_order[ev.severity] >= sev_order[rule_sev] else rule_sev

    try:
        analysis = analysis_service.analyze_content(
            text=desc,
            url=susp_url,
            allow_llm=False,  # Zero external Gemini calls inside demo incident creation
        )
        ai_category = analysis.category
        ai_risk_score = analysis.risk_score
        ai_threat_score = analysis.threat_score
        ai_classification = analysis.classification
        ai_signals = [s.model_dump() for s in analysis.signals]
        ai_model_version = analysis.model_version
        ai_summary = analysis.explanation
    except Exception:
        ai_category = "scam_phishing" if inc_type == IncidentType.PHISHING else "none"
        ai_risk_score = 72 if final_sev in (IncidentSeverity.HIGH, IncidentSeverity.CRITICAL) else 45
        ai_threat_score = 0
        ai_classification = "suspicious"
        ai_signals = []
        ai_model_version = "rules-only"
        ai_summary = ev.explanation

    reference = _next_incident_reference(db, institution.id, now.year)
    try:
        incident = Incident(
            institution_id=institution.id,
            reference=reference,
            reporter_id=reporter_id,
            department_id=ev.department_id,
            type=inc_type,
            description=desc,
            suspicious_url=susp_url,
            severity=final_sev,
            status=IncidentStatus.UNDER_REVIEW,
            assignee_id=actor.id,
            category=ai_category,
            ai_risk_score=ai_risk_score,
            threat_score=ai_threat_score,
            ai_classification=ai_classification,
            ai_signals=ai_signals,
            ai_summary=ai_summary,
            ai_model_version=ai_model_version,
        )
        db.add(incident)
        db.flush()

        # Conditional CAS lock prevents concurrent duplicate incident generation cleanly.
        claim = db.execute(
            update(MonitoringEvent)
            .where(
                MonitoringEvent.id == ev.id,
                MonitoringEvent.institution_id == institution.id,
                MonitoringEvent.linked_incident_id.is_(None),
            )
            .values(
                linked_incident_id=incident.id,
                linked_incident_reference=incident.reference,
                updated_at=now,
            )
        )
        if claim.rowcount != 1:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A linked demonstration incident already exists for this monitoring event.",
            )

        db.add(
            IncidentEvent(
                incident_id=incident.id,
                institution_id=institution.id,
                actor_id=actor.id,
                event_type=IncidentEventType.CREATED,
                from_value=None,
                to_value=IncidentStatus.UNDER_REVIEW.value,
            )
        )
        write_audit_log(
            db,
            institution_id=institution.id,
            actor_user_id=actor.id,
            action="security_monitoring.incident_created",
            entity_type="monitoring_event",
            entity_id=ev.id,
            metadata={
                "monitoring_reference": ev.reference,
                "incident_id": incident.id,
                "incident_reference": incident.reference,
                "scenario_key": ev.scenario_key.value,
            },
            ip_address=ip_address,
        )
        notification_service.notify_incident_submitted(db, incident=incident)
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise
    db.refresh(ev)

    invalidate_institution_threat_graph_cache(institution.id)
    invalidate_institution_analytics_cache(institution.id)
    mark_investigations_outdated_for_incident_change(
        db,
        institution_id=institution.id,
        incident=incident,
        reason=f"Linked demonstration incident {incident.reference} escalated from {ev.reference}",
        actor_user_id=actor.id,
        is_new_incident=True,
    )

    return EventCreateIncidentResponse(
        message=f"Created demonstration incident {incident.reference} from {ev.reference}.",
        event=_to_event_item(ev),
        incident_id=incident.id,
        incident_reference=incident.reference,
    )
