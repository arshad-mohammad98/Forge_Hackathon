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


class InvestigationSourceType(str, Enum):
    """Origin scopes supported when generating an M5 investigation brief."""

    INCIDENT = "incident"
    CAMPAIGN = "campaign"
    INCIDENT_SET = "incident_set"


class InvestigationPriority(str, Enum):
    """Explainable investigation and recommendation priority tiers."""

    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class InvestigationReviewStatus(str, Enum):
    """Lifecycle states tracking whether an investigation brief is current or reviewed."""

    ACTIVE = "active"
    OUTDATED = "outdated"
    REVIEWED = "reviewed"
    ARCHIVED = "archived"


class EvidenceCategory(str, Enum):
    """Strict epistemological categories separating facts, ML outputs, and inferences."""

    OBSERVED_FACT = "observed_fact"
    ML_CLASSIFICATION = "ml_classification"
    INFERRED_RELATIONSHIP = "inferred_relationship"
    CORRELATION_INDICATOR = "correlation_indicator"


class RecommendationStatus(str, Enum):
    """Human-in-the-loop review states for proposed defensive response actions."""

    DRAFT = "draft"
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
    REVISION_REQUESTED = "revision_requested"


class ApprovalDecisionAction(str, Enum):
    """Explicit administrator review actions recorded in the decision ledger."""

    APPROVE = "approve"
    REJECT = "reject"
    REQUEST_REVISION = "request_revision"


class MonitoringScenarioKey(str, Enum):
    """Predefined educational telemetry simulation scenarios (Module M7)."""

    NORMAL = "normal"
    AFTER_HOURS = "after_hours"
    AUTH_BURST = "auth_burst"
    TRAFFIC_SPIKE = "traffic_spike"


class MonitoringEventType(str, Enum):
    """Simulated security event categories (Module M7)."""

    EXPOSURE = "exposure"
    AFTER_HOURS = "after_hours"
    AUTH_VELOCITY = "auth_velocity"
    NETWORK_ANOMALY = "network_anomaly"


class MonitoringEventStatus(str, Enum):
    """Review states for simulated M7 monitoring timeline events."""

    OPEN = "open"
    REVIEWED = "reviewed"
    DISMISSED = "dismissed"


class ExposureStatus(str, Enum):
    """Simulated account exposure status values."""

    EXPOSED = "exposed"
    NO_EXPOSURE = "no_exposure"


class ExposureReviewStatus(str, Enum):
    """Review workflow states for fictional account exposure simulations."""

    UNRESOLVED = "unresolved"
    REVIEWED = "reviewed"
