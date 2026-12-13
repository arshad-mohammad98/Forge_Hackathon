"""Deterministic initial severity classification rules for submitted incidents."""

from app.models.enums import IncidentSeverity, IncidentType


def determine_initial_severity(
    incident_type: IncidentType,
    suspicious_url: str | None = None,
) -> IncidentSeverity:
    """Compute initial baseline severity from incident attributes.

    Note: P3 will replace this deterministic heuristic with the AI threat classifier.
    """
    if incident_type in (IncidentType.MALWARE, IncidentType.DATA_EXPOSURE):
        return IncidentSeverity.HIGH
    if incident_type == IncidentType.SUSPICIOUS_LOGIN:
        return IncidentSeverity.MEDIUM
    if incident_type == IncidentType.PHISHING:
        return IncidentSeverity.MEDIUM if suspicious_url else IncidentSeverity.LOW
    return IncidentSeverity.LOW
