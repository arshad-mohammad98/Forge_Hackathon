"""Shared domain enums for users, accounts, and incident workflows."""

from enum import Enum


class InstitutionType(str, Enum):
    """Classification controlling institution visibility and registration policy."""

    STANDARD = "standard"
    DEMO = "demo"
    EVALUATION = "evaluation"


class UserRole(str, Enum):
    """Platform authorization roles."""

    STUDENT = "student"
    FACULTY = "faculty"
    ADMIN = "admin"
    SUPER_ADMIN = "super_admin"


class AccountStatus(str, Enum):
    """User account onboarding and access statuses."""

    PENDING_VERIFICATION = "pending_verification"
    PENDING_APPROVAL = "pending_approval"
    ACTIVE = "active"
    SUSPENDED = "suspended"


class IncidentType(str, Enum):
    """Categories of user-reported cybersecurity incidents."""

    PHISHING = "phishing"
    SUSPICIOUS_LOGIN = "suspicious_login"
    MALWARE = "malware"
    DATA_EXPOSURE = "data_exposure"
    OTHER = "other"


class IncidentSeverity(str, Enum):
    """Severity levels assigned to incidents."""

    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class IncidentStatus(str, Enum):
    """Lifecycle states of an incident."""

    NEW = "new"
    UNDER_REVIEW = "under_review"
    INVESTIGATING = "investigating"
    RESOLVED = "resolved"
    CLOSED = "closed"


class ResolutionOutcome(str, Enum):
    """Categorized outcome choices when closing or resolving an incident."""

    CONFIRMED_THREAT = "confirmed_threat"
    FALSE_ALARM = "false_alarm"
    RESOLVED_WITH_ACTION = "resolved_with_action"
    DUPLICATE = "duplicate"
    OTHER = "other"


class NoteVisibility(str, Enum):
    """Visibility levels for incident investigation notes."""

    INTERNAL = "internal"
    REPORTER_VISIBLE = "reporter_visible"


class IncidentEventType(str, Enum):
    """Timeline event types recorded per incident."""

    CREATED = "created"
    STATUS_CHANGED = "status_changed"
    ASSIGNED = "assigned"
    SEVERITY_CHANGED = "severity_changed"
    NOTE_ADDED = "note_added"
    RESOLVED = "resolved"
    REOPENED = "reopened"
    AI_REANALYZED = "ai_reanalyzed"


class NotificationType(str, Enum):
    """In-app notification categories."""

    INCIDENT_SUBMITTED = "incident_submitted"
    INCIDENT_STATUS = "incident_status"
    INCIDENT_ASSIGNED = "incident_assigned"
    INCIDENT_NOTE = "incident_note"
    CRITICAL_ALERT = "critical_alert"
    ANNOUNCEMENT = "announcement"
    ACCOUNT = "account"


class ScanInputType(str, Enum):
    """Input channels supported by the standalone threat scanner."""

    URL = "url"
    MESSAGE = "message"
    COMBINED = "combined"


class AnomalyStatus(str, Enum):
    """Review lifecycle statuses for detected login anomalies."""

    OPEN = "open"
    REVIEWED = "reviewed"
    DISMISSED = "dismissed"


class PrivacyRequestCategory(str, Enum):
    """DPDP privacy rights and grievance request categories."""

    ACCESS = "access"
    CORRECTION = "correction"
    ERASURE = "erasure"
    CONSENT_WITHDRAWAL = "consent_withdrawal"
    MINOR_PROTECTION = "minor_protection"
    GRIEVANCE = "grievance"
    OTHER = "other"


class GrievanceStatus(str, Enum):
    """Review workflow statuses for submitted privacy grievances."""

    OPEN = "open"
    IN_REVIEW = "in_review"
    RESOLVED = "resolved"
