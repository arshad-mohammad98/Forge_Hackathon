"""Incident lifecycle state-transition rules enforced by admin workflow endpoints."""

from app.models.enums import IncidentStatus

# Valid incident lifecycle transitions:
# new -> under_review -> investigating -> resolved -> closed
# plus investigating -> under_review and resolved -> investigating (reopen).
INCIDENT_STATUS_TRANSITIONS: dict[IncidentStatus, frozenset[IncidentStatus]] = {
    IncidentStatus.NEW: frozenset({IncidentStatus.UNDER_REVIEW}),
    IncidentStatus.UNDER_REVIEW: frozenset({IncidentStatus.INVESTIGATING}),
    IncidentStatus.INVESTIGATING: frozenset(
        {
            IncidentStatus.UNDER_REVIEW,
            IncidentStatus.RESOLVED,
        }
    ),
    IncidentStatus.RESOLVED: frozenset(
        {
            IncidentStatus.INVESTIGATING,
            IncidentStatus.CLOSED,
        }
    ),
    IncidentStatus.CLOSED: frozenset(),
}


def can_transition_incident_status(
    current_status: IncidentStatus,
    target_status: IncidentStatus,
) -> bool:
    """Return True if transitioning from current_status to target_status is allowed."""
    allowed = INCIDENT_STATUS_TRANSITIONS.get(current_status, frozenset())
    return target_status in allowed
