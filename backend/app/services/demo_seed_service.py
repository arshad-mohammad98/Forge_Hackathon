"""Lightweight deterministic synthetic seeder for isolated Judge Demo workspaces.

SAFETY & DATA HYGIENE:
- Uses strictly fictional student/faculty/admin personas and `.example.test` domains.
- Uses RFC 5737 test IP blocks (`192.0.2.x`, `198.51.100.x`, `203.0.113.x`) only.
- Assigns `is_demo=True` to the institution and all seeded users.
- Sets unusable high-entropy password hashes and rejects demo password login globally.
- Marks historical pre-seeded incidents with `ai_model_version="demo-synthetic-fixture"` so
  historical sample records remain visually distinguishable from newly run AI analysis.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
import secrets

from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import (
    AccountStatus,
    AnomalyStatus,
    AwarenessModuleProgress,
    AwarenessQuizAttempt,
    Department,
    Incident,
    IncidentCounter,
    IncidentEvent,
    IncidentEventType,
    IncidentNote,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    Institution,
    InstitutionType,
    LoginAnomaly,
    LoginHistory,
    NoteVisibility,
    Notification,
    NotificationType,
    ResolutionOutcome,
    StaffProfile,
    StudentProfile,
    User,
    UserRole,
)
from app.models.mixins import new_uuid
from app.services.ai_analyst_service import seed_demo_initial_investigation
from app.services.common import utc_now, write_audit_log
from app.services.security_monitoring_service import seed_demo_security_monitoring

DEMO_INSTITUTION_NAME = "CampusGuard Demo University"
DEMO_EMAIL_DOMAIN = "demo-campus.example.test"
DEMO_HISTORICAL_MODEL_VERSION = "demo-synthetic-fixture"

DEMO_DEPARTMENTS: tuple[str, ...] = (
    "Computer Science",
    "Information Technology",
    "Electronics and Communication",
    "Mechanical Engineering",
    "Business Administration",
)

# 15 fictional student identities distributed to maintain PRIVACY_SMALL_GROUP_THRESHOLD=5 realism:
# - Computer Science (dept 0): 5 students + 1 faculty = 6 eligible (>=5 threshold -> aggregate analytics visible)
# - Information Technology (dept 1): 5 students + 1 faculty = 6 eligible (>=5 threshold -> aggregate analytics visible)
# - Electronics (dept 2): 2 students + 1 faculty = 3 eligible (<5 privacy threshold -> suppressed)
# - Mechanical (dept 3): 2 students + 1 faculty = 3 eligible (<5 privacy threshold -> suppressed)
# - Business Administration (dept 4): 1 student + 1 faculty = 2 eligible (<5 privacy threshold -> suppressed)
_STUDENT_FIXTURES: tuple[tuple[str, int, str, str, str], ...] = (
    ("Aarav Mehta", 0, "CGDEMO-CS-101", "B.Tech Computer Science", "3rd Year"),
    ("Nisha Kulkarni", 1, "CGDEMO-IT-102", "B.Tech Information Technology", "2nd Year"),
    ("Rohan Deshmukh", 2, "CGDEMO-EC-103", "B.E. Electronics", "4th Year"),
    ("Ananya Iyer", 3, "CGDEMO-ME-104", "B.Tech Mechanical Engineering", "2nd Year"),
    ("Kabir Nair", 4, "CGDEMO-BA-105", "BBA Analytics", "1st Year"),
    ("Divya Menon", 0, "CGDEMO-CS-106", "M.Sc. Computer Science", "1st Year"),
    ("Siddharth Joshi", 1, "CGDEMO-IT-107", "B.Tech Information Technology", "3rd Year"),
    ("Meera Verma", 0, "CGDEMO-CS-108", "B.Tech Computer Science", "3rd Year"),
    ("Ishaan Banerjee", 1, "CGDEMO-IT-109", "B.Tech Information Technology", "4th Year"),
    ("Tanvi Rao", 3, "CGDEMO-ME-110", "B.Tech Mechanical Engineering", "2nd Year"),
    ("Pranav Chatterjee", 0, "CGDEMO-CS-111", "B.Tech Computer Science", "2nd Year"),
    ("Shreya Sinha", 1, "CGDEMO-IT-112", "B.Tech Information Technology", "4th Year"),
    ("Devansh Malhotra", 2, "CGDEMO-EC-113", "M.Tech Embedded Systems", "1st Year"),
    ("Kavya Hegde", 0, "CGDEMO-CS-114", "B.Sc. Computer Science", "1st Year"),
    ("Nikhil Bose", 1, "CGDEMO-IT-115", "B.Tech Information Technology", "3rd Year"),
)

# 5 fictional faculty identities (index 0 is the interactive Faculty persona)
_FACULTY_FIXTURES: tuple[tuple[str, int, str, str], ...] = (
    ("Dr. Priya Krishnan", 0, "CGDEMO-FAC-201", "Professor"),
    ("Prof. Arvind Subramanian", 1, "CGDEMO-FAC-202", "Associate Professor"),
    ("Dr. Sunita Gokhale", 2, "CGDEMO-FAC-203", "HOD"),
    ("Prof. Harish Nambiar", 3, "CGDEMO-FAC-204", "Assistant Professor"),
    ("Dr. Nandini Chatterjee", 4, "CGDEMO-FAC-205", "Lecturer"),
)


@dataclass(frozen=True)
class SeededDemoActors:
    """Primary synthetic actors bound to a single isolated DemoWorkspace."""

    institution: Institution
    student_user: User
    faculty_user: User
    admin_user: User


@dataclass(frozen=True)
class _IncidentSpec:
    type: IncidentType
    severity: IncidentSeverity
    status: IncidentStatus
    dept_idx: int
    reporter_kind: str  # "primary_student" | "primary_faculty" | "other_student" | "other_faculty"
    reporter_slot: int
    days_ago: int
    description: str
    suspicious_url: str | None
    category: str
    ai_risk_score: int
    threat_score: int
    ai_classification: str
    assigned: bool = False
    outcome: ResolutionOutcome | None = None
    resolution_summary: str | None = None
    reporter_note: str | None = None
    internal_note: str | None = None
    summary_text: str = ""
    signals: tuple[dict[str, object], ...] = ()
    ist_hour: int = 10
    first_review_hours: int = 2
    resolve_hours: int = 14
    reopened: bool = False


_INCIDENT_SPECS: tuple[_IncidentSpec, ...] = (
    # 1. Primary Student open active investigation (shows in Student dashboard & reports)
    _IncidentSpec(
        type=IncidentType.PHISHING,
        severity=IncidentSeverity.CRITICAL,
        status=IncidentStatus.INVESTIGATING,
        dept_idx=0,
        reporter_kind="primary_student",
        reporter_slot=0,
        days_ago=5,
        ist_hour=10,
        first_review_hours=1,
        description=(
            "[Sample Data] Received an urgent tuition fee payment request claiming semester "
            "registration will be cancelled within 2 hours unless paid at the link below."
        ),
        suspicious_url="https://tuition-pay-desk.example.test/urgent-fee",
        category="scam_phishing",
        ai_risk_score=91,
        threat_score=0,
        ai_classification="phishing",
        assigned=True,
        reporter_note=(
            "Security review confirmed this payment portal is not affiliated with the campus "
            "bursar office. Do not submit card or banking credentials."
        ),
        internal_note=(
            "Demo triage note: Domain matches recurring synthetic fee-scam lure pattern. "
            "Prepared campus advisory draft for review."
        ),
        summary_text=(
            "Pre-seeded synthetic fixture illustrating a high-risk fee payment lure using urgent "
            "deadline pressure and an unverified external checkout domain."
        ),
        signals=(
            {
                "code": "URGENCY_PRESSURE",
                "label": "Urgent deadline language",
                "weight": 26,
                "evidence": "Claims registration cancellation within 2 hours.",
                "source": "message",
            },
            {
                "code": "PAYMENT_REQUEST",
                "label": "Fee payment solicitation",
                "weight": 34,
                "evidence": "Requests urgent tuition fee settlement externally.",
                "source": "message",
            },
        ),
    ),
    # 2. Primary Student resolved report (benign campus announcement verified safe)
    _IncidentSpec(
        type=IncidentType.OTHER,
        severity=IncidentSeverity.LOW,
        status=IncidentStatus.RESOLVED,
        dept_idx=0,
        reporter_kind="primary_student",
        reporter_slot=0,
        days_ago=6,
        ist_hour=11,
        first_review_hours=1,
        resolve_hours=4,
        description=(
            "[Sample Data] Received a benign campus announcement about scheduled library "
            "maintenance on Sunday from 02:00 to 04:00 AM and double-checked legitimacy."
        ),
        suspicious_url="https://library.demo-campus.example.test/maintenance-notice",
        category="none",
        ai_risk_score=9,
        threat_score=0,
        ai_classification="safe",
        assigned=True,
        outcome=ResolutionOutcome.FALSE_ALARM,
        resolution_summary=(
            "Verified with Campus IT Operations that the weekend library maintenance bulletin "
            "was an authorized informational notice."
        ),
        reporter_note="Confirmed legitimate campus announcement. No further action required.",
        summary_text=(
            "Pre-seeded synthetic fixture illustrating a harmless informational campus notice "
            "with low risk indicators."
        ),
        signals=(),
    ),
    # 3. Primary Faculty active review report
    _IncidentSpec(
        type=IncidentType.PHISHING,
        severity=IncidentSeverity.HIGH,
        status=IncidentStatus.UNDER_REVIEW,
        dept_idx=0,
        reporter_kind="primary_faculty",
        reporter_slot=0,
        days_ago=1,
        ist_hour=14,
        first_review_hours=3,
        description=(
            "[Sample Data] Impersonation report: Someone claiming to be the Dean of Research "
            "emailed faculty advisors asking for urgent conference voucher codes."
        ),
        suspicious_url="https://faculty-research-desk.example.test/voucher-claim",
        category="scam_phishing",
        ai_risk_score=82,
        threat_score=0,
        ai_classification="phishing",
        assigned=True,
        internal_note=(
            "Checked sender headers against department directory; display-name spoofing detected."
        ),
        summary_text=(
            "Pre-seeded synthetic fixture illustrating executive/faculty impersonation soliciting "
            "prepaid vouchers via an external form."
        ),
        signals=(
            {
                "code": "IMPERSONATION_PATTERN",
                "label": "Authority impersonation pattern",
                "weight": 38,
                "evidence": "Solicits prepaid vouchers under leadership persona.",
                "source": "message",
            },
        ),
    ),
    # 4. Suspicious scholarship notification (NEW) — Cluster A anchor matching scanner sample host/path
    _IncidentSpec(
        type=IncidentType.PHISHING,
        severity=IncidentSeverity.HIGH,
        status=IncidentStatus.NEW,
        dept_idx=1,
        reporter_kind="other_student",
        reporter_slot=1,
        days_ago=0,
        ist_hour=9,
        description=(
            "[Sample Data] Suspicious scholarship notification promising a guaranteed 50,000 "
            "merit grant if students confirm SSO login credentials before midnight."
        ),
        suspicious_url="https://sso-verify-scholarship.example.test/auth/confirm",
        category="scam_phishing",
        ai_risk_score=88,
        threat_score=0,
        ai_classification="phishing",
        summary_text=(
            "Pre-seeded synthetic fixture showing a scholarship award lure asking for SSO "
            "verification on a third-party domain."
        ),
        signals=(
            {
                "code": "CREDENTIAL_HARVEST_LURE",
                "label": "Portal credential request",
                "weight": 42,
                "evidence": "Asks students to verify SSO login on external host.",
                "source": "url",
            },
        ),
    ),
    # 5. Unusual login notification (INVESTIGATING) — Cluster C anchor
    _IncidentSpec(
        type=IncidentType.SUSPICIOUS_LOGIN,
        severity=IncidentSeverity.HIGH,
        status=IncidentStatus.INVESTIGATING,
        dept_idx=2,
        reporter_kind="other_student",
        reporter_slot=2,
        days_ago=2,
        ist_hour=3,
        first_review_hours=4,
        description=(
            "[Sample Data] Unusual login notification: Multi-factor approval alert triggered at "
            "03:15 AM from an unrecognized desktop browser asking to confirm mailbox session credentials."
        ),
        suspicious_url="https://webmail-sso-alert.example.test/verify-session",
        category="scam_phishing",
        ai_risk_score=76,
        threat_score=0,
        ai_classification="suspicious",
        assigned=True,
        reporter_note="Please deny unexpected prompts and monitor your profile login history.",
        internal_note="Correlated with synthetic off-hours login anomaly flag in Electronics dept.",
        summary_text=(
            "Pre-seeded synthetic fixture representing an unexpected overnight authentication attempt."
        ),
        signals=(),
    ),
    # 6. Suspicious internship advertisement (NEW)
    _IncidentSpec(
        type=IncidentType.PHISHING,
        severity=IncidentSeverity.MEDIUM,
        status=IncidentStatus.NEW,
        dept_idx=4,
        reporter_kind="other_student",
        reporter_slot=4,
        days_ago=1,
        description=(
            "[Sample Data] Suspicious internship advertisement circulated in class chat asking "
            "applicants for a refundable registration deposit and bank routing details."
        ),
        suspicious_url="https://global-intern-fasttrack.example.test/onboarding",
        category="scam_phishing",
        ai_risk_score=79,
        threat_score=0,
        ai_classification="phishing",
        summary_text=(
            "Pre-seeded synthetic fixture reflecting an internship fee-advance scam targeting Business students."
        ),
        signals=(
            {
                "code": "PAYMENT_REQUEST",
                "label": "Upfront deposit solicitation",
                "weight": 35,
                "evidence": "Requests registration deposit prior to internship onboarding.",
                "source": "message",
            },
        ),
    ),
    # 7. Harassment report (UNDER_REVIEW, threatening classification)
    _IncidentSpec(
        type=IncidentType.OTHER,
        severity=IncidentSeverity.CRITICAL,
        status=IncidentStatus.UNDER_REVIEW,
        dept_idx=3,
        reporter_kind="other_student",
        reporter_slot=3,
        days_ago=2,
        description=(
            "[Sample Data] Harassment report: Repeated intimidating and threatening messages "
            "received on a student lab messaging group targeting project team members."
        ),
        suspicious_url=None,
        category="threat_harassment",
        ai_risk_score=86,
        threat_score=86,
        ai_classification="threatening",
        assigned=True,
        internal_note=(
            "Escalated in demo queue for coordinated campus student affairs and safety review."
        ),
        summary_text=(
            "Pre-seeded synthetic fixture illustrating a high-priority student safety and "
            "harassment escalation handled through the same incident pipeline."
        ),
        signals=(
            {
                "code": "HARASSMENT_THREAT_PHRASE",
                "label": "Harassment or intimidation report",
                "weight": 80,
                "evidence": "Reports repeated intimidating messages targeting students.",
                "source": "threat",
            },
        ),
    ),
    # 8. Data exposure alert (RESOLVED)
    _IncidentSpec(
        type=IncidentType.DATA_EXPOSURE,
        severity=IncidentSeverity.HIGH,
        status=IncidentStatus.RESOLVED,
        dept_idx=1,
        reporter_kind="other_faculty",
        reporter_slot=1,
        days_ago=5,
        ist_hour=15,
        first_review_hours=2,
        resolve_hours=28,
        description=(
            "[Sample Data] Shared lab drive folder temporarily inherited overly broad view "
            "permissions during midterm grading setup; permissions tightened."
        ),
        suspicious_url=None,
        category="none",
        ai_risk_score=28,
        threat_score=0,
        ai_classification="safe",
        assigned=True,
        outcome=ResolutionOutcome.RESOLVED_WITH_ACTION,
        resolution_summary="Folder sharing restricted back to authorized course instructors.",
        reporter_note="Permission settings audited and restricted to course staff only.",
        summary_text="Pre-seeded synthetic fixture showing resolved departmental access remediation.",
        signals=(),
    ),
    # 9. Malware USB / download warning (CLOSED)
    _IncidentSpec(
        type=IncidentType.MALWARE,
        severity=IncidentSeverity.HIGH,
        status=IncidentStatus.CLOSED,
        dept_idx=2,
        reporter_kind="other_faculty",
        reporter_slot=2,
        days_ago=9,
        ist_hour=16,
        first_review_hours=1,
        resolve_hours=18,
        description=(
            "[Sample Data] Workstation in Electronics Lab 3 flagged an unknown zip archive named "
            "circuit_crack_tool on a shared kiosk machine."
        ),
        suspicious_url="https://lab-software-mirror.example.test/archive.zip",
        category="scam_phishing",
        ai_risk_score=64,
        threat_score=0,
        ai_classification="suspicious",
        assigned=True,
        outcome=ResolutionOutcome.CONFIRMED_THREAT,
        resolution_summary="Kiosk workstation re-imaged from clean lab image and USB policy reinforced.",
        summary_text="Pre-seeded synthetic fixture showing closed malware triage in a teaching lab.",
        signals=(),
    ),
    # 10. Password reset / mailbox quota phishing lure (RESOLVED) — Cluster C peer
    _IncidentSpec(
        type=IncidentType.PHISHING,
        severity=IncidentSeverity.MEDIUM,
        status=IncidentStatus.RESOLVED,
        dept_idx=0,
        reporter_kind="other_student",
        reporter_slot=5,
        days_ago=4,
        ist_hour=11,
        first_review_hours=2,
        resolve_hours=9,
        description=(
            "[Sample Data] Email warning mailbox session expired and directing students "
            "to confirm SSO credentials via an unrecognized external webmail alert page."
        ),
        suspicious_url="https://webmail-sso-alert.example.test/login",
        category="scam_phishing",
        ai_risk_score=81,
        threat_score=0,
        ai_classification="phishing",
        assigned=True,
        outcome=ResolutionOutcome.CONFIRMED_THREAT,
        resolution_summary="Added synthetic domain example to campus awareness bulletin.",
        summary_text="Pre-seeded synthetic fixture depicting classic mailbox-quota phishing.",
        signals=(),
    ),
    # 11. Mechanical Engineering vendor invoice spoof (CLOSED, prior period baseline)
    _IncidentSpec(
        type=IncidentType.PHISHING,
        severity=IncidentSeverity.MEDIUM,
        status=IncidentStatus.CLOSED,
        dept_idx=3,
        reporter_kind="other_faculty",
        reporter_slot=3,
        days_ago=36,
        ist_hour=12,
        first_review_hours=3,
        resolve_hours=42,
        description=(
            "[Sample Data] Impersonation of lab equipment vendor requesting updated wire routing "
            "details ahead of workshop procurement."
        ),
        suspicious_url=None,
        category="scam_phishing",
        ai_risk_score=72,
        threat_score=0,
        ai_classification="suspicious",
        assigned=True,
        outcome=ResolutionOutcome.RESOLVED_WITH_ACTION,
        resolution_summary="Procurement verified callback directly with official vendor representative.",
        summary_text="Pre-seeded synthetic fixture illustrating procurement verification workflow.",
        signals=(),
    ),
    # 12. Business Admin payroll update SMS (INVESTIGATING after reopen)
    _IncidentSpec(
        type=IncidentType.PHISHING,
        severity=IncidentSeverity.HIGH,
        status=IncidentStatus.INVESTIGATING,
        dept_idx=4,
        reporter_kind="other_faculty",
        reporter_slot=4,
        days_ago=8,
        ist_hour=17,
        first_review_hours=2,
        reopened=True,
        description=(
            "[Sample Data] SMS claiming teaching assistant stipend disbursement requires bank "
            "PIN verification on an unknown mobile portal."
        ),
        suspicious_url="https://stipend-confirm-mobile.example.test/bank",
        category="scam_phishing",
        ai_risk_score=85,
        threat_score=0,
        ai_classification="phishing",
        assigned=True,
        internal_note="Documented sample stipend phishing SMS for student orientation quiz.",
        summary_text="Pre-seeded synthetic fixture showing mobile SMS stipend scam.",
        signals=(),
    ),
    # 13. IT Dept duplicate suspicious login report (CLOSED, prior period baseline)
    _IncidentSpec(
        type=IncidentType.SUSPICIOUS_LOGIN,
        severity=IncidentSeverity.LOW,
        status=IncidentStatus.CLOSED,
        dept_idx=1,
        reporter_kind="other_student",
        reporter_slot=6,
        days_ago=44,
        ist_hour=10,
        first_review_hours=5,
        resolve_hours=64,
        description=(
            "[Sample Data] Student noted a second login alert triggered after switching between "
            "campus Wi-Fi and mobile hotspot while signed into LMS."
        ),
        suspicious_url=None,
        category="none",
        ai_risk_score=18,
        threat_score=0,
        ai_classification="safe",
        assigned=True,
        outcome=ResolutionOutcome.DUPLICATE,
        resolution_summary="Expected mobile carrier IP handoff confirmed with student.",
        summary_text="Pre-seeded synthetic fixture for benign mobile-IP session handoff.",
        signals=(),
    ),
    # 14. Electronics Dept software license check (RESOLVED, prior period baseline)
    _IncidentSpec(
        type=IncidentType.OTHER,
        severity=IncidentSeverity.LOW,
        status=IncidentStatus.RESOLVED,
        dept_idx=2,
        reporter_kind="other_student",
        reporter_slot=7,
        days_ago=51,
        ist_hour=14,
        first_review_hours=6,
        resolve_hours=22,
        description=(
            "[Sample Data] Checked whether a campus MATLAB renewal email came from official "
            "academic licensing portal."
        ),
        suspicious_url="https://licensing.demo-campus.example.test/renew",
        category="none",
        ai_risk_score=12,
        threat_score=0,
        ai_classification="safe",
        assigned=True,
        outcome=ResolutionOutcome.FALSE_ALARM,
        resolution_summary="Confirmed genuine internal licensing notice.",
        summary_text="Pre-seeded synthetic fixture verifying legitimate campus notice.",
        signals=(),
    ),
    # 15. Computer Science exam schedule rumor / data inquiry (NEW)
    _IncidentSpec(
        type=IncidentType.DATA_EXPOSURE,
        severity=IncidentSeverity.MEDIUM,
        status=IncidentStatus.NEW,
        dept_idx=0,
        reporter_kind="other_student",
        reporter_slot=10,
        days_ago=1,
        description=(
            "[Sample Data] Reported a publicly indexed draft timetable sheet that included student "
            "roll numbers instead of anonymized room assignments."
        ),
        suspicious_url=None,
        category="none",
        ai_risk_score=44,
        threat_score=0,
        ai_classification="suspicious",
        summary_text="Pre-seeded synthetic fixture highlighting internal data minimization review.",
        signals=(),
    ),
    # 16. Faculty secondary malware email attachment alert (RESOLVED)
    _IncidentSpec(
        type=IncidentType.MALWARE,
        severity=IncidentSeverity.HIGH,
        status=IncidentStatus.RESOLVED,
        dept_idx=1,
        reporter_kind="other_student",
        reporter_slot=11,
        days_ago=12,
        ist_hour=13,
        first_review_hours=2,
        resolve_hours=36,
        description=(
            "[Sample Data] Received unsolicited invoice attachment claiming parcel delivery holds "
            "with password-protected script link."
        ),
        suspicious_url="https://parcel-hold-notice.example.test/doc",
        category="scam_phishing",
        ai_risk_score=76,
        threat_score=0,
        ai_classification="phishing",
        assigned=True,
        outcome=ResolutionOutcome.RESOLVED_WITH_ACTION,
        resolution_summary="Quarantined message sample and reminded lab staff not to unpack unsolicited archives.",
        summary_text="Pre-seeded synthetic fixture depicting malicious attachment delivery.",
        signals=(),
    ),
    # 17. Scholarship credential lure peer in Business dept (UNDER_REVIEW) — Cluster A
    _IncidentSpec(
        type=IncidentType.PHISHING,
        severity=IncidentSeverity.HIGH,
        status=IncidentStatus.UNDER_REVIEW,
        dept_idx=4,
        reporter_kind="other_student",
        reporter_slot=9,
        days_ago=1,
        description=(
            "[Sample Data] Merit scholarship award email promising an expedited tuition grant "
            "after students verify single sign-on credentials on the scholarship desk form."
        ),
        suspicious_url="https://sso-verify-scholarship.example.test/claim-grant",
        category="scam_phishing",
        ai_risk_score=84,
        threat_score=0,
        ai_classification="phishing",
        assigned=True,
        internal_note="Matches scholarship credential portal hostname reported in IT department.",
        summary_text="Pre-seeded synthetic scholarship phishing report linked to the same host.",
        signals=(),
    ),
    # 18. Fee payment impersonation peer in IT dept (INVESTIGATING) — Cluster B
    _IncidentSpec(
        type=IncidentType.PHISHING,
        severity=IncidentSeverity.CRITICAL,
        status=IncidentStatus.INVESTIGATING,
        dept_idx=1,
        reporter_kind="other_student",
        reporter_slot=6,
        days_ago=1,
        description=(
            "[Sample Data] Urgent bursar notice: tuition fee settlement overdue and semester "
            "registration will be cancelled unless paid at the external tuition desk link."
        ),
        suspicious_url="https://tuition-pay-desk.example.test/semester-settlement",
        category="scam_phishing",
        ai_risk_score=90,
        threat_score=0,
        ai_classification="phishing",
        assigned=True,
        internal_note="Appears linked with recurring fee-settlement impersonation across departments.",
        summary_text="Pre-seeded synthetic tuition fee impersonation report in IT department.",
        signals=(),
    ),
    # 19. Fee payment impersonation peer in Electronics dept (NEW) — Cluster B
    _IncidentSpec(
        type=IncidentType.PHISHING,
        severity=IncidentSeverity.HIGH,
        status=IncidentStatus.NEW,
        dept_idx=2,
        reporter_kind="other_faculty",
        reporter_slot=2,
        days_ago=3,
        description=(
            "[Sample Data] Repeated urgent tuition fee payment demand warning of registration hold "
            "unless semester fee settlement completes via external payment desk."
        ),
        suspicious_url="https://tuition-pay-desk.example.test/fee-portal",
        category="scam_phishing",
        ai_risk_score=87,
        threat_score=0,
        ai_classification="phishing",
        summary_text="Pre-seeded synthetic tuition fee pressure lure in Electronics department.",
        signals=(),
    ),
    # 20. Suspicious account notification peer in Mechanical dept (UNDER_REVIEW) — Cluster C
    _IncidentSpec(
        type=IncidentType.SUSPICIOUS_LOGIN,
        severity=IncidentSeverity.MEDIUM,
        status=IncidentStatus.UNDER_REVIEW,
        dept_idx=3,
        reporter_kind="other_student",
        reporter_slot=13,
        days_ago=1,
        description=(
            "[Sample Data] Unusual login notification claiming multi-factor mailbox session verification "
            "is required after an unrecognized browser login alert."
        ),
        suspicious_url="https://webmail-sso-alert.example.test/mfa-check",
        category="scam_phishing",
        ai_risk_score=73,
        threat_score=0,
        ai_classification="suspicious",
        assigned=True,
        summary_text="Pre-seeded synthetic MFA/webmail session alert peer in Mechanical Engineering.",
        signals=(),
    ),
)


def _demo_email(prefix: str, workspace_tag: str) -> str:
    return f"{prefix}.{workspace_tag}@{DEMO_EMAIL_DOMAIN}".lower()


def _unusable_demo_password_hash() -> str:
    return hash_password(secrets.token_urlsafe(48))


def create_demo_institution_and_identities(
    db: Session,
    *,
    workspace_tag: str,
    now: datetime | None = None,
) -> tuple[SeededDemoActors, list[Department], list[User], list[User]]:
    """Create the isolated demo institution, 5 departments, and 21 synthetic identities."""
    current_now = now or utc_now()
    unusable_hash = _unusable_demo_password_hash()

    inst = Institution(
        id=new_uuid(),
        name=DEMO_INSTITUTION_NAME,
        code=f"CGDEMO-{workspace_tag.upper()}",
        email_domain=DEMO_EMAIL_DOMAIN,
        institution_type=InstitutionType.DEMO,
        is_active=True,
        is_demo=True,
        is_evaluation=False,
    )
    db.add(inst)
    db.flush()

    departments: list[Department] = [
        Department(id=new_uuid(), institution_id=inst.id, name=name)
        for name in DEMO_DEPARTMENTS
    ]
    db.add_all(departments)
    db.flush()

    students: list[User] = []
    student_profiles: list[StudentProfile] = []
    for idx, (full_name, dept_idx, enroll_base, course, year_label) in enumerate(
        _STUDENT_FIXTURES,
        start=1,
    ):
        user_id = new_uuid()
        user = User(
            id=user_id,
            institution_id=inst.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            is_demo=True,
            full_name=full_name,
            email=_demo_email(f"student{idx:02d}", workspace_tag),
            password_hash=unusable_hash,
            email_verified=True,
            department_id=departments[dept_idx].id,
            consented_at=current_now - timedelta(days=30),
            last_login_at=current_now - timedelta(hours=idx),
        )
        students.append(user)
        student_profiles.append(
            StudentProfile(
                user_id=user_id,
                enrollment_number=f"{enroll_base}-{workspace_tag.upper()}",
                course=course,
                current_year=year_label,
                semester="Semester 5",
            )
        )

    faculty_users: list[User] = []
    staff_profiles: list[StaffProfile] = []
    for idx, (full_name, dept_idx, emp_base, designation) in enumerate(
        _FACULTY_FIXTURES,
        start=1,
    ):
        user_id = new_uuid()
        user = User(
            id=user_id,
            institution_id=inst.id,
            role=UserRole.FACULTY,
            status=AccountStatus.ACTIVE,
            is_demo=True,
            full_name=full_name,
            email=_demo_email(f"faculty{idx:02d}", workspace_tag),
            password_hash=unusable_hash,
            email_verified=True,
            department_id=departments[dept_idx].id,
            last_login_at=current_now - timedelta(hours=idx + 2),
        )
        faculty_users.append(user)
        staff_profiles.append(
            StaffProfile(
                user_id=user_id,
                employee_id=f"{emp_base}-{workspace_tag.upper()}",
                designation=designation,
            )
        )

    admin_id = new_uuid()
    admin_user = User(
        id=admin_id,
        institution_id=inst.id,
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        is_demo=True,
        full_name="Vikram Kulkarni (Security Admin)",
        email=_demo_email("secadmin", workspace_tag),
        password_hash=unusable_hash,
        email_verified=True,
        department_id=departments[0].id,
        last_login_at=current_now - timedelta(minutes=25),
    )
    staff_profiles.append(
        StaffProfile(
            user_id=admin_id,
            employee_id=f"CGDEMO-ADM-001-{workspace_tag.upper()}",
            designation="Campus Security Administrator",
        )
    )
    # Flush all 21 synthetic users first, then all 21 profile rows in two batched round-trips.
    db.add_all(students)
    db.add_all(faculty_users)
    db.add(admin_user)
    db.flush()

    db.add_all(student_profiles)
    db.add_all(staff_profiles)
    db.flush()

    actors = SeededDemoActors(
        institution=inst,
        student_user=students[0],
        faculty_user=faculty_users[0],
        admin_user=admin_user,
    )
    return actors, departments, students, faculty_users


def seed_workspace_activity_data(
    db: Session,
    *,
    inst: Institution,
    departments: list[Department],
    students: list[User],
    faculty_users: list[User],
    admin_user: User,
    workspace_id: str,
    now: datetime | None = None,
) -> None:
    """Seed synthetic incidents, notes, events, notifications, anomalies, and audit entries."""
    current_now = now or utc_now()
    year = current_now.year
    primary_student = students[0]
    primary_faculty = faculty_users[0]

    created_incidents: list[Incident] = []
    event_rows: list[IncidentEvent] = []
    note_rows: list[IncidentNote] = []

    for seq, spec in enumerate(_INCIDENT_SPECS, start=1):
        # Compute deterministic timestamp shifted to approximate IST daytime reporting pattern (still UTC stored).
        if spec.days_ago == 0:
            created_at = current_now - timedelta(minutes=45)
        else:
            utc_hour = (spec.ist_hour - 5) % 24
            base_day = (current_now - timedelta(days=spec.days_ago)).replace(
                hour=utc_hour,
                minute=(seq * 7) % 60,
                second=0,
                microsecond=0,
            )
            created_at = min(base_day, current_now - timedelta(hours=1))

        if spec.reporter_kind == "primary_student":
            reporter = primary_student
        elif spec.reporter_kind == "primary_faculty":
            reporter = primary_faculty
        elif spec.reporter_kind == "other_faculty":
            reporter = faculty_users[spec.reporter_slot % len(faculty_users)]
        else:
            reporter = students[spec.reporter_slot % len(students)]

        resolved_at = (
            min(created_at + timedelta(hours=spec.resolve_hours), current_now - timedelta(minutes=20))
            if spec.status in {IncidentStatus.RESOLVED, IncidentStatus.CLOSED}
            else None
        )
        closed_at = (
            min(created_at + timedelta(hours=spec.resolve_hours + 12), current_now - timedelta(minutes=10))
            if spec.status == IncidentStatus.CLOSED
            else None
        )

        inc_id = new_uuid()
        incident = Incident(
            id=inc_id,
            institution_id=inst.id,
            reference=f"INC-{year}-{seq:04d}",
            reporter_id=reporter.id,
            department_id=departments[spec.dept_idx].id,
            type=spec.type,
            description=spec.description,
            suspicious_url=spec.suspicious_url,
            severity=spec.severity,
            status=spec.status,
            assignee_id=admin_user.id if spec.assigned else None,
            resolution_summary=spec.resolution_summary,
            resolution_outcome=spec.outcome,
            resolved_at=resolved_at,
            closed_at=closed_at,
            category=spec.category,
            ai_risk_score=spec.ai_risk_score,
            threat_score=spec.threat_score,
            ai_classification=spec.ai_classification,
            ai_signals=list(spec.signals),
            ai_summary=spec.summary_text,
            ai_model_version=DEMO_HISTORICAL_MODEL_VERSION,
            created_at=created_at,
            updated_at=closed_at or resolved_at or created_at,
        )
        created_incidents.append(incident)

        event_rows.append(
            IncidentEvent(
                incident_id=inc_id,
                institution_id=inst.id,
                actor_id=reporter.id,
                event_type=IncidentEventType.CREATED,
                from_value=None,
                to_value="new",
                created_at=created_at,
            )
        )
        if spec.assigned:
            review_at = min(
                created_at + timedelta(hours=spec.first_review_hours),
                current_now - timedelta(minutes=15),
            )
            event_rows.append(
                IncidentEvent(
                    incident_id=inc_id,
                    institution_id=inst.id,
                    actor_id=admin_user.id,
                    event_type=IncidentEventType.ASSIGNED,
                    from_value=None,
                    to_value=admin_user.full_name,
                    created_at=review_at,
                )
            )
        if spec.status != IncidentStatus.NEW:
            inv_start_at = min(
                created_at + timedelta(hours=spec.first_review_hours + 1),
                resolved_at or current_now - timedelta(minutes=10),
            )
            if spec.status == IncidentStatus.INVESTIGATING:
                event_rows.append(
                    IncidentEvent(
                        incident_id=inc_id,
                        institution_id=inst.id,
                        actor_id=admin_user.id,
                        event_type=IncidentEventType.STATUS_CHANGED,
                        from_value="new",
                        to_value=IncidentStatus.INVESTIGATING.value,
                        created_at=inv_start_at,
                    )
                )
                if spec.reopened:
                    event_rows.append(
                        IncidentEvent(
                            incident_id=inc_id,
                            institution_id=inst.id,
                            actor_id=admin_user.id,
                            event_type=IncidentEventType.RESOLVED,
                            from_value=IncidentStatus.INVESTIGATING.value,
                            to_value=IncidentStatus.RESOLVED.value,
                            created_at=min(inv_start_at + timedelta(hours=4), current_now - timedelta(minutes=8)),
                        )
                    )
                    event_rows.append(
                        IncidentEvent(
                            incident_id=inc_id,
                            institution_id=inst.id,
                            actor_id=admin_user.id,
                            event_type=IncidentEventType.REOPENED,
                            from_value=IncidentStatus.RESOLVED.value,
                            to_value=IncidentStatus.INVESTIGATING.value,
                            created_at=min(inv_start_at + timedelta(hours=7), current_now - timedelta(minutes=5)),
                        )
                    )
            elif spec.status in {IncidentStatus.RESOLVED, IncidentStatus.CLOSED}:
                event_rows.append(
                    IncidentEvent(
                        incident_id=inc_id,
                        institution_id=inst.id,
                        actor_id=admin_user.id,
                        event_type=IncidentEventType.STATUS_CHANGED,
                        from_value="under_review",
                        to_value=IncidentStatus.INVESTIGATING.value,
                        created_at=inv_start_at,
                    )
                )
                event_rows.append(
                    IncidentEvent(
                        incident_id=inc_id,
                        institution_id=inst.id,
                        actor_id=admin_user.id,
                        event_type=IncidentEventType.RESOLVED,
                        from_value=IncidentStatus.INVESTIGATING.value,
                        to_value=spec.status.value,
                        created_at=resolved_at or min(inv_start_at + timedelta(hours=6), current_now - timedelta(minutes=5)),
                    )
                )
            else:
                event_rows.append(
                    IncidentEvent(
                        incident_id=inc_id,
                        institution_id=inst.id,
                        actor_id=admin_user.id,
                        event_type=IncidentEventType.STATUS_CHANGED,
                        from_value="new",
                        to_value=spec.status.value,
                        created_at=inv_start_at,
                    )
                )

        if spec.internal_note:
            note_rows.append(
                IncidentNote(
                    incident_id=inc_id,
                    institution_id=inst.id,
                    author_id=admin_user.id,
                    body=spec.internal_note,
                    visibility=NoteVisibility.INTERNAL,
                    created_at=created_at + timedelta(hours=3),
                )
            )
        if spec.reporter_note:
            note_rows.append(
                IncidentNote(
                    incident_id=inc_id,
                    institution_id=inst.id,
                    author_id=admin_user.id,
                    body=spec.reporter_note,
                    visibility=NoteVisibility.REPORTER_VISIBLE,
                    created_at=created_at + timedelta(hours=4),
                )
            )

    db.add_all(created_incidents)
    db.flush()
    db.add_all(event_rows)
    db.add_all(note_rows)

    # Synchronize per-year incident sequence counter so newly submitted judge incidents get INC-YYYY-0017+
    db.add(
        IncidentCounter(
            institution_id=inst.id,
            year=year,
            last_number=len(created_incidents),
        )
    )

    # Synthetic notifications for primary student, faculty, and admin
    db.add_all(
        [
            Notification(
                institution_id=inst.id,
                user_id=primary_student.id,
                type=NotificationType.INCIDENT_NOTE,
                title=f"Security team update on {created_incidents[0].reference}",
                body="Demo Security Admin posted an update on your fee payment report.",
                link=f"/app/reports/{created_incidents[0].id}",
                created_at=current_now - timedelta(hours=4),
            ),
            Notification(
                institution_id=inst.id,
                user_id=primary_student.id,
                type=NotificationType.INCIDENT_STATUS,
                title=f"Report {created_incidents[1].reference} resolved",
                body="Your campus notice verification was closed as an authorized bulletin.",
                link=f"/app/reports/{created_incidents[1].id}",
                read_at=current_now - timedelta(days=1),
                created_at=current_now - timedelta(days=5),
            ),
            Notification(
                institution_id=inst.id,
                user_id=primary_student.id,
                type=NotificationType.ANNOUNCEMENT,
                title="[Sample Advisory] Watch for urgent scholarship and fee links",
                body="Use the AI scanner before signing in through unsolicited fee portals.",
                link="/app/scan",
                created_at=current_now - timedelta(hours=12),
            ),
            Notification(
                institution_id=inst.id,
                user_id=primary_faculty.id,
                type=NotificationType.INCIDENT_STATUS,
                title=f"Impersonation report {created_incidents[2].reference} under review",
                body="Campus Security acknowledged your report and began investigation.",
                link=f"/app/reports/{created_incidents[2].id}",
                created_at=current_now - timedelta(hours=8),
            ),
            Notification(
                institution_id=inst.id,
                user_id=primary_faculty.id,
                type=NotificationType.ANNOUNCEMENT,
                title="[Sample Advisory] Departmental voucher verification protocol",
                body="Always confirm unexpected voucher or gift card requests by phone.",
                link="/app",
                created_at=current_now - timedelta(days=1),
            ),
            Notification(
                institution_id=inst.id,
                user_id=admin_user.id,
                type=NotificationType.CRITICAL_ALERT,
                title=f"High-priority report {created_incidents[0].reference}",
                body="Synthetic fee-payment phishing alert assigned to security triage.",
                link=f"/app/incidents/{created_incidents[0].id}",
                created_at=current_now - timedelta(hours=3),
            ),
            Notification(
                institution_id=inst.id,
                user_id=admin_user.id,
                type=NotificationType.CRITICAL_ALERT,
                title=f"New alert {created_incidents[3].reference} awaiting review",
                body="Suspicious scholarship award phishing submission in Information Technology.",
                link=f"/app/incidents/{created_incidents[3].id}",
                created_at=current_now - timedelta(minutes=50),
            ),
        ]
    )

    # Synthetic login_history entries using RFC 5737 TEST-NET addresses only
    login_rows: list[LoginHistory] = []
    for day_offset in range(1, 13):
        target_student = students[day_offset % 5]
        login_rows.append(
            LoginHistory(
                user_id=target_student.id,
                email_attempted=target_student.email,
                success=True,
                ip_address=f"192.0.2.{10 + (day_offset % 8)}",
                user_agent="CampusGuard Demo Browser/1.0",
                created_at=current_now - timedelta(days=day_offset, hours=2),
            )
        )
    # Synthetic failed burst + success from unusual IP on RFC 5737 test network
    for attempt_i in range(6):
        login_rows.append(
            LoginHistory(
                user_id=students[2].id,
                email_attempted=students[2].email,
                success=attempt_i == 5,
                ip_address="198.51.100.44",
                user_agent="Unknown Automated Client/0.9",
                created_at=current_now - timedelta(hours=9, minutes=12 - attempt_i),
            )
        )
    for spray_i in range(4):
        target = students[3 + spray_i]
        login_rows.append(
            LoginHistory(
                user_id=target.id,
                email_attempted=target.email,
                success=False,
                ip_address="203.0.113.77",
                user_agent="Demo Security Telemetry Probe/1.0",
                created_at=current_now - timedelta(hours=18, minutes=5 - spray_i),
            )
        )
    db.add_all(login_rows)

    # Pre-seeded synthetic LoginAnomaly records matching app/schemas/security.py exactly
    db.add_all(
        [
            LoginAnomaly(
                institution_id=inst.id,
                user_id=students[2].id,
                email_attempted=students[2].email,
                anomaly_score=86,
                signals=[
                    {
                        "code": "BRUTE_FORCE_BURST",
                        "label": "Rapid failed login burst",
                        "severity_weight": 75,
                        "evidence": "5 failed sign-ins in 10 minutes from test host 198.51.100.44.",
                    },
                    {
                        "code": "SUCCESS_AFTER_FAILURES",
                        "label": "Sign-in succeeded after repeated failures",
                        "severity_weight": 65,
                        "evidence": "Account signed in 6 minutes after consecutive invalid password attempts.",
                    },
                ],
                status=AnomalyStatus.OPEN,
                detected_at=current_now - timedelta(hours=8, minutes=40),
            ),
            LoginAnomaly(
                institution_id=inst.id,
                user_id=None,
                email_attempted=f"directory.probe.{inst.code.lower()}@{DEMO_EMAIL_DOMAIN}",
                anomaly_score=80,
                signals=[
                    {
                        "code": "PASSWORD_SPRAY_IP",
                        "label": "Multi-account password spray from single IP",
                        "severity_weight": 80,
                        "evidence": "4 distinct student addresses targeted within 15 minutes from 203.0.113.77.",
                    }
                ],
                status=AnomalyStatus.OPEN,
                detected_at=current_now - timedelta(hours=17, minutes=30),
            ),
            LoginAnomaly(
                institution_id=inst.id,
                user_id=faculty_users[1].id,
                email_attempted=faculty_users[1].email,
                anomaly_score=48,
                signals=[
                    {
                        "code": "UNUSUAL_LOGIN_HOUR",
                        "label": "Unusual login hour",
                        "severity_weight": 35,
                        "evidence": "Sign-in at 03:00 UTC differed from regular weekday teaching hours.",
                    }
                ],
                status=AnomalyStatus.REVIEWED,
                detected_at=current_now - timedelta(days=3),
                reviewed_by=admin_user.id,
                reviewed_at=current_now - timedelta(days=2, hours=20),
                review_note="Verified travel conference schedule with faculty member.",
            ),
            LoginAnomaly(
                institution_id=inst.id,
                user_id=students[5].id,
                email_attempted=students[5].email,
                anomaly_score=35,
                signals=[
                    {
                        "code": "NEW_CLIENT_IP",
                        "label": "Sign-in from unrecognized IP",
                        "severity_weight": 35,
                        "evidence": "First sign-in observed from subnet 192.0.2.99.",
                    }
                ],
                status=AnomalyStatus.DISMISSED,
                detected_at=current_now - timedelta(days=6),
                reviewed_by=admin_user.id,
                reviewed_at=current_now - timedelta(days=5, hours=22),
                review_note="Confirmed campus computer lab network rotation.",
            ),
        ]
    )

    # Pre-seeded demo audit trail entries
    write_audit_log(
        db,
        institution_id=inst.id,
        actor_user_id=admin_user.id,
        action="demo.workspace_seeded",
        entity_type="demo_workspace",
        entity_id=workspace_id,
        metadata={
            "institution_name": inst.name,
            "departments": len(departments),
            "incidents_seeded": len(created_incidents),
            "synthetic_data": True,
        },
        ip_address=None,
    )
    write_audit_log(
        db,
        institution_id=inst.id,
        actor_user_id=admin_user.id,
        action="incident.status_changed",
        entity_type="incident",
        entity_id=created_incidents[0].id,
        metadata={
            "reference": created_incidents[0].reference,
            "from_status": "under_review",
            "to_status": "investigating",
            "synthetic_data": True,
        },
        ip_address="192.0.2.5",
    )
    write_audit_log(
        db,
        institution_id=inst.id,
        actor_user_id=admin_user.id,
        action="incident.resolved",
        entity_type="incident",
        entity_id=created_incidents[1].id,
        metadata={
            "reference": created_incidents[1].reference,
            "outcome": ResolutionOutcome.FALSE_ALARM.value,
            "synthetic_data": True,
        },
        ip_address="192.0.2.5",
    )
    if len(created_incidents) >= 19:
        seeded_inv = seed_demo_initial_investigation(
            db,
            institution=inst,
            admin_user=admin_user,
            cluster_incidents=[
                created_incidents[0],
                created_incidents[17],
                created_incidents[18],
            ],
            now=current_now,
        )
        if seeded_inv is not None:
            write_audit_log(
                db,
                institution_id=inst.id,
                actor_user_id=admin_user.id,
                action="investigation.created",
                entity_type="investigation",
                entity_id=seeded_inv.id,
                metadata={
                    "reference": seeded_inv.reference,
                    "source_type": seeded_inv.source_type.value,
                    "incident_count": len(seeded_inv.source_incident_ids),
                    "priority": seeded_inv.priority.value,
                    "synthetic_data": True,
                },
                ip_address="192.0.2.5",
            )
    seed_demo_security_monitoring(db, institution_id=inst.id, now=current_now)

    # Synthetic sample awareness progress & quiz history for isolated demo demonstrations (M9)
    # - Primary student (`students[0]`, Aarav Mehta, CS) starts with `qr_safety` passed (4/6, missing 2 topics)
    #   so personalized explanations highlight why QR safety is surfaced, keeping `phishing` ready for live Judge test.
    # - Computer Science (6/6 participating) and Information Technology (5/6 participating) meet the >=5 group
    #   privacy threshold cleanly while Electronics (1/3 participating) remains suppressed (<5 threshold).
    if len(students) >= 15 and len(faculty_users) >= 2:
        db.add(
            AwarenessModuleProgress(
                institution_id=inst.id,
                user_id=students[0].id,
                module_slug="qr_safety",
                lesson_completed=True,
                lesson_completed_at=current_now - timedelta(days=3),
                best_score=4,
                latest_score=4,
                total_questions=6,
                attempt_count=1,
                passed=True,
                missed_topics_json=["QR link preview", "Fake Wi-Fi QR poster"],
            )
        )
        db.add(
            AwarenessQuizAttempt(
                institution_id=inst.id,
                user_id=students[0].id,
                module_slug="qr_safety",
                submission_idempotency_key="demo-seed-s0-qr",
                score=4,
                total_questions=6,
                score_pct=66.7,
                passed=True,
                answers_json=[
                    {"question_id": "qr_q1", "selected_option_id": "false", "is_correct": True, "topic_tag": "Receive vs pay QR"},
                    {"question_id": "qr_q2", "selected_option_id": "b", "is_correct": True, "topic_tag": "Poster sticker tampering"},
                    {"question_id": "qr_q3", "selected_option_id": "a", "is_correct": False, "topic_tag": "QR link preview"},
                    {"question_id": "qr_q4", "selected_option_id": "a", "is_correct": True, "topic_tag": "Merchant name check"},
                    {"question_id": "qr_q5", "selected_option_id": "false", "is_correct": True, "topic_tag": "QR login scams"},
                    {"question_id": "qr_q6", "selected_option_id": "a", "is_correct": False, "topic_tag": "Fake Wi-Fi QR poster"},
                ],
                submitted_at=current_now - timedelta(days=3),
            )
        )

        # CS remaining 5 learners (students[5, 7, 10, 13], faculty_users[0]) +
        # IT 5 learners (students[1, 6, 8, 11], faculty_users[1]; students[14] unstarted for realism) +
        # EC 1 learner (students[2] -> proves <5 department stays privacy-suppressed even with activity)
        peer_learners = [
            students[5],
            students[7],
            students[10],
            students[13],
            faculty_users[0],
            students[1],
            students[6],
            students[8],
            students[11],
            faculty_users[1],
            students[2],
        ]
        for idx_u, learner in enumerate(peer_learners, start=1):
            tracks: list[tuple[str, int, list[str]]] = [
                ("phishing", 6 if idx_u % 3 == 0 else (5 if idx_u % 2 == 0 else 4), [] if idx_u % 3 == 0 else ["Lookalike domains"]),
                ("passwords", 6 if idx_u % 2 == 1 else 5, [] if idx_u % 2 == 1 else ["Password managers"]),
                ("upi_payments", 5 if idx_u % 4 == 0 else (4 if idx_u % 3 != 0 else 3), [] if idx_u % 4 == 0 else ["UPI collect request trap"]),
            ]
            for slug, score_val, missed_list in tracks:
                pct_val = round((score_val / 6.0) * 100.0, 1)
                db.add(
                    AwarenessModuleProgress(
                        institution_id=inst.id,
                        user_id=learner.id,
                        module_slug=slug,
                        lesson_completed=True,
                        lesson_completed_at=current_now - timedelta(days=idx_u + 1),
                        best_score=score_val,
                        latest_score=score_val,
                        total_questions=6,
                        attempt_count=1,
                        passed=score_val >= 4,
                        missed_topics_json=missed_list,
                    )
                )
                sample_answers = [
                    {
                        "question_id": f"{slug}_s{q_i}",
                        "is_correct": q_i < score_val,
                        "topic_tag": missed_list[0] if (missed_list and q_i >= score_val) else "Verified safety",
                    }
                    for q_i in range(6)
                ]
                db.add(
                    AwarenessQuizAttempt(
                        institution_id=inst.id,
                        user_id=learner.id,
                        module_slug=slug,
                        submission_idempotency_key=f"demo-seed-{idx_u}-{slug}",
                        score=score_val,
                        total_questions=6,
                        score_pct=pct_val,
                        passed=score_val >= 4,
                        answers_json=sample_answers,
                        submitted_at=current_now - timedelta(days=idx_u + 1),
                    )
                )
            # Varied incomplete modules (lesson read without quiz attempt yet) for half the cohort
            if idx_u % 2 == 0:
                db.add(
                    AwarenessModuleProgress(
                        institution_id=inst.id,
                        user_id=learner.id,
                        module_slug="mfa" if idx_u % 4 == 0 else "social_engineering",
                        lesson_completed=True,
                        lesson_completed_at=current_now - timedelta(days=idx_u),
                        best_score=None,
                        latest_score=None,
                        total_questions=6,
                        attempt_count=0,
                        passed=False,
                        missed_topics_json=[],
                    )
                )

    db.flush()
