"""Incident lifecycle state-transition map (reserved for admin workflow endpoints)."""

from app.models.enums import IncidentStatus

# Valid incident status transitions; P2/P3 admin workflow endpoints enforce this map.
INCIDENT_STATUS_TRANSITIONS: dict[IncidentStatus, frozenset[IncidentStatus]] = {
    IncidentStatus.NEW: frozenset(
        {
            IncidentStatus.UNDER_REVIEW,
            IncidentStatus.INVESTIGATING,
            IncidentStatus.RESOLVED,
            IncidentStatus.CLOSED,
        }
    ),
    IncidentStatus.UNDER_REVIEW: frozenset(
        {
            IncidentStatus.INVESTIGATING,
            IncidentStatus.RESOLVED,
            IncidentStatus.CLOSED,
        }
    ),
    IncidentStatus.INVESTIGATING: frozenset(
        {
            IncidentStatus.UNDER_REVIEW,
            IncidentStatus.RESOLVED,
            IncidentStatus.CLOSED,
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
    if current_status == target_status:
        return True
    allowed = INCIDENT_STATUS_TRANSITIONS.get(current_status, frozenset())
    return target_status in allowed
