"""Module M5 AI Security Analyst investigation intelligence engine.

GUARANTEES:
- Strictly institution-scoped (`Institution.id` resolved from verified DB user).
- Never trusts client-submitted scores, indicators, departments, or evidence counts.
- Computes every numeric count, ML summary, correlation indicator, and priority score
  deterministically on the backend from authorized `Incident` and M4 `threat_graph_service` data.
- Strictly separates Observed Facts, ML Classifications, Inferred Relationships, and Advisory Actions.
- Automatically preserves prior investigation versions when regenerated or when evidence changes.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timedelta
import hashlib
import logging
from typing import Any, Sequence

from fastapi import HTTPException, status
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.ai.analyst_llm import (
    ANALYSIS_METHOD_GEMINI,
    ANALYSIS_METHOD_LOCAL,
    RECOMMENDATION_CATALOG,
    evaluate_external_ai_eligibility,
    synthesize_gemini_investigation,
)
from app.ai.explainer import LLMTextClient
from app.api.deps import require_institution_record
from app.core.privacy import redact_pii
from app.core.rate_limit import check_user_rate_limit
from app.models import (
    ApprovalDecision,
    EvidenceCategory,
    Incident,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    Institution,
    Investigation,
    InvestigationCounter,
    InvestigationEvidence,
    InvestigationPriority,
    InvestigationReviewStatus,
    InvestigationSourceType,
    RecommendationStatus,
    ResponseRecommendation,
    User,
)
from app.schemas.investigation import (
    ApprovalDecisionItem,
    EvidenceEntryPublic,
    ExternalAiEligibilityStatus,
    InvestigationCreateRequest,
    InvestigationDetailResponse,
    InvestigationListItem,
    InvestigationRegenerateRequest,
    InvestigationSummaryMetrics,
    InvestigationVersionSnapshot,
    MlRiskScoreOverview,
    PaginatedInvestigationsResponse,
    RecommendationItem,
    RelatedIncidentSummaryItem,
)
from app.schemas.threat_graph import CampaignDetail, EvidenceItem, TimeRangeOption
from app.services.common import ensure_utc, utc_now, write_audit_log
from app.services.threat_graph_service import (
    extract_urls_from_text,
    get_campaign_correlation,
    get_incident_correlation,
    invalidate_institution_threat_graph_cache,
    normalize_url_safely,
)
from app.services.analytics_service import invalidate_institution_analytics_cache

logger = logging.getLogger(__name__)

ADVISORY_NOTICE = (
    "Advisory intelligence only. Priorities and summaries do not represent verified probability of "
    "compromise or confirm attacker identity. All defensive actions require explicit human review "
    "and authorization."
)

OPEN_INCIDENT_STATUSES: tuple[IncidentStatus, ...] = (
    IncidentStatus.NEW,
    IncidentStatus.UNDER_REVIEW,
    IncidentStatus.INVESTIGATING,
)

PRIORITY_RANK: dict[InvestigationPriority, int] = {
    InvestigationPriority.CRITICAL: 4,
    InvestigationPriority.HIGH: 3,
    InvestigationPriority.MEDIUM: 2,
    InvestigationPriority.LOW: 1,
}

SEVERITY_TO_PRIORITY_PTS: dict[IncidentSeverity, int] = {
    IncidentSeverity.CRITICAL: 24,
    IncidentSeverity.HIGH: 16,
    IncidentSeverity.MEDIUM: 8,
    IncidentSeverity.LOW: 2,
}


@dataclass
class _ResolvedSources:
    source_type: InvestigationSourceType
    source_campaign_id: str | None
    campaign_detail: CampaignDetail | None
    incidents: list[Incident]
    primary_incident_id: str | None
    correlation_map: dict[str, tuple[str, list[EvidenceItem]]]
    shared_indicators: list[str]
    campaign_uncertainty: str | None


@dataclass
class _DraftEvidenceRow:
    incident_id: str | None
    incident_reference: str | None
    category: EvidenceCategory
    source_channel: str
    indicator_code: str
    label: str
    summary: str
    confidence: str | None
    weight: int | None
    sanitized_indicator: str | None
    department_name: str | None
    observed_at: datetime | None


def _next_investigation_reference(
    db: Session,
    *,
    institution_id: str,
    year: int,
) -> tuple[str, int]:
    """Atomically allocate the next INV-YYYY-NNNN reference inside the active transaction."""
    dialect_name = db.get_bind().dialect.name
    if dialect_name == "postgresql":
        from sqlalchemy.dialects.postgresql import insert as pg_insert

        stmt = (
            pg_insert(InvestigationCounter)
            .values(institution_id=institution_id, year=year, last_number=1)
            .on_conflict_do_update(
                index_elements=[
                    InvestigationCounter.institution_id,
                    InvestigationCounter.year,
                ],
                set_={"last_number": InvestigationCounter.last_number + 1},
            )
            .returning(InvestigationCounter.last_number)
        )
        seq = int(db.execute(stmt).scalar_one())
    else:
        from sqlalchemy.dialects.sqlite import insert as sqlite_insert

        stmt = (
            sqlite_insert(InvestigationCounter)
            .values(institution_id=institution_id, year=year, last_number=1)
            .on_conflict_do_update(
                index_elements=["institution_id", "year"],
                set_={"last_number": InvestigationCounter.last_number + 1},
            )
        )
        db.execute(stmt)
        seq = int(
            db.scalar(
                select(InvestigationCounter.last_number).where(
                    InvestigationCounter.institution_id == institution_id,
                    InvestigationCounter.year == year,
                )
            )
            or 1
        )
    return f"INV-{year}-{seq:04d}", seq


def _extract_safe_urls_and_hosts(inc: Incident) -> tuple[list[str], list[str]]:
    urls: list[str] = []
    hosts: list[str] = []
    candidates: list[str] = []
    if inc.suspicious_url:
        candidates.append(inc.suspicious_url)
    inline_urls, _ = extract_urls_from_text(inc.description or "")
    for inline in inline_urls:
        if inline not in candidates:
            candidates.append(inline)
    for raw in candidates:
        parsed = normalize_url_safely(raw)
        if parsed is None:
            continue
        if parsed.display_url not in urls:
            urls.append(parsed.display_url)
        if parsed.hostname_display not in hosts:
            hosts.append(parsed.hostname_display)
    return urls, hosts


def _load_authorized_incidents(
    db: Session,
    *,
    institution_id: str,
    incident_ids: Sequence[str],
) -> list[Incident]:
    cleaned_ids = list(dict.fromkeys(incident_ids))
    rows = list(
        db.scalars(
            select(Incident)
            .options(joinedload(Incident.department))
            .where(
                Incident.institution_id == institution_id,
                Incident.id.in_(cleaned_ids),
            )
            .order_by(Incident.created_at.desc())
        ).all()
    )
    by_id = {row.id: row for row in rows}
    if len(by_id) != len(cleaned_ids):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="One or more requested incidents were not found in this institution.",
        )
    return [by_id[iid] for iid in cleaned_ids]


def _resolve_sources_for_create(
    db: Session,
    *,
    institution_id: str,
    source_type: InvestigationSourceType,
    incident_id: str | None,
    campaign_id: str | None,
    incident_ids: Sequence[str] | None,
    time_range: TimeRangeOption,
) -> _ResolvedSources:
    correlation_map: dict[str, tuple[str, list[EvidenceItem]]] = {}
    shared_indicators: list[str] = []
    campaign_detail: CampaignDetail | None = None
    resolved_campaign_id: str | None = None
    primary_incident_id: str | None = None
    campaign_uncertainty: str | None = None

    if source_type == InvestigationSourceType.CAMPAIGN:
        assert campaign_id is not None
        camp_res = get_campaign_correlation(
            db,
            campaign_id=campaign_id,
            institution_scope=institution_id,
            time_range=time_range,
        )
        campaign_detail = camp_res.campaign
        resolved_campaign_id = campaign_detail.id
        campaign_uncertainty = campaign_detail.uncertainty_explanation
        shared_indicators = list(campaign_detail.shared_indicators)
        member_ids = [item.id for item in campaign_detail.related_incidents][:25]
        incidents = _load_authorized_incidents(
            db,
            institution_id=institution_id,
            incident_ids=member_ids,
        )
        for inc in incidents:
            matching_ev = [
                ev
                for ev in campaign_detail.relationship_evidence
                if ev.related_incident_id == inc.id or ev.related_incident_reference == inc.reference
            ]
            correlation_map[inc.id] = (
                f"Member of {campaign_detail.title} ({campaign_detail.incident_count} correlated reports).",
                matching_ev or list(campaign_detail.relationship_evidence[:3]),
            )
    elif source_type == InvestigationSourceType.INCIDENT:
        assert incident_id is not None
        primary_incident_id = incident_id
        inc_corr = get_incident_correlation(
            db,
            incident_id=incident_id,
            institution_scope=institution_id,
            time_range="90d",
        )
        detail = inc_corr.incident
        peer_ids = [peer.incident_id for peer in detail.related_incidents[:20]]
        all_ids = [detail.id, *peer_ids]
        incidents = _load_authorized_incidents(
            db,
            institution_id=institution_id,
            incident_ids=all_ids,
        )
        if detail.associated_campaign_ids:
            resolved_campaign_id = detail.associated_campaign_ids[0]
        for host in detail.sanitized_domains:
            shared_indicators.append(f"Domain: {host}")
        for u in detail.sanitized_urls:
            shared_indicators.append(f"URL: {u}")
        if detail.pattern_terms:
            shared_indicators.append(f"Pattern terms: {', '.join(detail.pattern_terms[:4])}")
        correlation_map[detail.id] = (
            "Primary anchor incident selected by administrator for investigation.",
            list(detail.evidence),
        )
        for peer in detail.related_incidents:
            correlation_map[peer.incident_id] = (
                peer.explanation,
                list(peer.evidence),
            )
    else:
        assert incident_ids is not None
        incidents = _load_authorized_incidents(
            db,
            institution_id=institution_id,
            incident_ids=list(incident_ids),
        )
        primary_incident_id = incidents[0].id
        anchor_corr = get_incident_correlation(
            db,
            incident_id=incidents[0].id,
            institution_scope=institution_id,
            time_range="90d",
        )
        peer_lookup = {p.incident_id: p for p in anchor_corr.incident.related_incidents}
        host_counter: Counter[str] = Counter()
        for inc in incidents:
            urls, hosts = _extract_safe_urls_and_hosts(inc)
            host_counter.update(hosts)
            if inc.id in peer_lookup:
                peer = peer_lookup[inc.id]
                correlation_map[inc.id] = (peer.explanation, list(peer.evidence))
            else:
                correlation_map[inc.id] = (
                    "Included in administrator-selected incident investigation set.",
                    [],
                )
        for host, cnt in host_counter.most_common(5):
            label = f"Domain: {host}" if cnt > 1 else f"Reported host: {host}"
            if label not in shared_indicators:
                shared_indicators.append(label)

    # Sort deterministically newest-first for consistent display & hashing.
    incidents.sort(key=lambda r: ensure_utc(r.created_at), reverse=True)
    return _ResolvedSources(
        source_type=source_type,
        source_campaign_id=resolved_campaign_id,
        campaign_detail=campaign_detail,
        incidents=incidents,
        primary_incident_id=primary_incident_id,
        correlation_map=correlation_map,
        shared_indicators=list(dict.fromkeys(shared_indicators))[:8],
        campaign_uncertainty=campaign_uncertainty,
    )


def compute_evidence_fingerprint(
    incidents: Sequence[Incident],
    *,
    source_campaign_id: str | None = None,
) -> str:
    """Compute a stable SHA-256 digest of material source incident attributes for stale detection."""
    canonical_rows: list[str] = []
    for inc in sorted(incidents, key=lambda x: x.id):
        urls, _ = _extract_safe_urls_and_hosts(inc)
        sig_count = len(inc.ai_signals or [])
        canonical_rows.append(
            "|".join(
                [
                    inc.id,
                    inc.status.value,
                    inc.severity.value,
                    str(inc.category or ""),
                    str(inc.ai_classification or ""),
                    str(inc.ai_risk_score if inc.ai_risk_score is not None else ""),
                    str(inc.threat_score if inc.threat_score is not None else ""),
                    str(inc.ai_model_version or ""),
                    str(sig_count),
                    ",".join(sorted(urls)),
                    ensure_utc(inc.updated_at).isoformat(),
                ]
            )
        )
    digest_payload = f"camp={source_campaign_id or ''};rows={'||'.join(canonical_rows)}"
    return hashlib.sha256(digest_payload.encode("utf-8")).hexdigest()


def _compute_priority_and_reason(
    sources: _ResolvedSources,
    *,
    now: datetime,
) -> tuple[InvestigationPriority, int, str]:
    """Compute explainable non-double-counted triage priority strictly from backend data."""
    incidents = sources.incidents
    incident_count = len(incidents)
    departments = sorted(
        {inc.department.name for inc in incidents if inc.department and inc.department.name}
    )
    dept_count = len(departments)

    highest_risk = max((inc.ai_risk_score or 0 for inc in incidents), default=0)
    highest_threat = max((inc.threat_score or 0 for inc in incidents), default=0)
    effective_ml = max(highest_risk, highest_threat)
    if effective_ml >= 80:
        ml_pts = 38
    elif effective_ml >= 65:
        ml_pts = 30
    elif effective_ml >= 35:
        ml_pts = 18
    elif effective_ml > 0:
        ml_pts = 8
    else:
        ml_pts = 0

    sev_pts = max(
        (SEVERITY_TO_PRIORITY_PTS.get(inc.severity, 2) for inc in incidents),
        default=2,
    )

    breadth_pts = min(14, max(0, incident_count - 1) * 4) + min(
        12, max(0, dept_count - 1) * 5
    )

    distinct_indicators = len(sources.shared_indicators)
    indicator_pts = min(10, distinct_indicators * 5)

    latest_dt = max((ensure_utc(inc.created_at) for inc in incidents), default=now)
    age_hours = max(0.0, (now - latest_dt).total_seconds() / 3600.0)
    has_open = any(inc.status in OPEN_INCIDENT_STATUSES for inc in incidents)
    if age_hours <= 24.0:
        recency_pts = 8
        recency_phrase = "with the latest report submitted in the last 24 hours"
    elif age_hours <= 72.0:
        recency_pts = 4
        recency_phrase = "with recent activity in the last 72 hours"
    else:
        recency_pts = 0
        recency_phrase = "from earlier reporting windows"

    open_pts = 4 if has_open else -12
    raw_score = ml_pts + sev_pts + breadth_pts + indicator_pts + recency_pts + open_pts
    score = max(5, min(100, raw_score))

    has_critical_threat = any(
        inc.category == "threat_harassment"
        and inc.severity == IncidentSeverity.CRITICAL
        and inc.status in OPEN_INCIDENT_STATUSES
        for inc in incidents
    )
    if has_critical_threat or score >= 78:
        priority = InvestigationPriority.CRITICAL
    elif score >= 52:
        priority = InvestigationPriority.HIGH
    elif score >= 26:
        priority = InvestigationPriority.MEDIUM
    else:
        priority = InvestigationPriority.LOW

    report_noun = "report" if incident_count == 1 else "related reports"
    dept_phrase = (
        f"across {dept_count} departments"
        if dept_count > 1
        else (f"in {departments[0]}" if dept_count == 1 else "without a specific department")
    )
    ind_phrase = (
        f"sharing {distinct_indicators} reported indicator{'s' if distinct_indicators != 1 else ''}"
        if distinct_indicators > 0
        else "without repeated external domain indicators"
    )
    open_phrase = (
        ""
        if has_open
        else " (urgency moderated because all source reports are already resolved or closed)"
    )

    why = (
        f"{priority.value.capitalize()} priority because {incident_count} {report_noun} "
        f"{ind_phrase} {dept_phrase}, with a highest ML risk score of {effective_ml}/100, "
        f"{recency_phrase}{open_phrase}."
    )
    return priority, score, why


def _derive_dominant_classification_and_category(
    incidents: Sequence[Incident],
) -> tuple[str, str]:
    classes = [inc.ai_classification for inc in incidents if inc.ai_classification]
    cats = [inc.category for inc in incidents if inc.category]
    for candidate in ("threatening", "phishing", "concerning", "suspicious", "safe"):
        if candidate in classes:
            dominant_cls = candidate
            break
    else:
        dominant_cls = "unclassified"

    if "threat_harassment" in cats:
        dominant_cat = "threat_harassment"
    elif "scam_phishing" in cats:
        dominant_cat = "scam_phishing"
    elif cats:
        dominant_cat = cats[0]
    else:
        dominant_cat = "none"
    return dominant_cls, dominant_cat


def _build_separated_evidence_and_ml(
    sources: _ResolvedSources,
) -> tuple[list[_DraftEvidenceRow], dict[str, Any], list[dict[str, Any]]]:
    """Construct cleanly separated fact, ML, inferred relationship, and indicator records."""
    incidents = sources.incidents
    evidence_rows: list[_DraftEvidenceRow] = []
    seen_indicators: set[str] = set()
    scored_values: list[int] = []
    threat_values: list[int] = []
    per_incident_scores: list[dict[str, Any]] = []
    related_refs_payload: list[dict[str, Any]] = []

    for inc in incidents:
        dept_name = inc.department.name if inc.department else "Unassigned"
        urls, hosts = _extract_safe_urls_and_hosts(inc)
        safe_excerpt = redact_pii(inc.description).redacted_text[:180].strip()

        # 1. Observed Facts (strictly verifiable report metadata & sanitized artifacts)
        fact_summary = (
            f"{inc.reference} ({inc.type.value}, severity {inc.severity.value}, "
            f"status {inc.status.value}) reported in {dept_name}. "
            f"Sanitized summary excerpt: {safe_excerpt}"
        )
        evidence_rows.append(
            _DraftEvidenceRow(
                incident_id=inc.id,
                incident_reference=inc.reference,
                category=EvidenceCategory.OBSERVED_FACT,
                source_channel="incident_record",
                indicator_code=f"INCIDENT_{inc.type.value.upper()}",
                label=f"Incident report {inc.reference}",
                summary=fact_summary,
                confidence="observed",
                weight=None,
                sanitized_indicator=urls[0] if urls else (hosts[0] if hosts else None),
                department_name=dept_name,
                observed_at=ensure_utc(inc.created_at),
            )
        )

        # 2. Machine Learning Classifications
        if inc.ai_risk_score is not None:
            scored_values.append(int(inc.ai_risk_score))
        if inc.threat_score is not None:
            threat_values.append(int(inc.threat_score))
        per_incident_scores.append(
            {
                "incident_id": inc.id,
                "reference": inc.reference,
                "risk_score": inc.ai_risk_score,
                "threat_score": inc.threat_score,
                "classification": inc.ai_classification,
                "category": inc.category,
                "model_version": inc.ai_model_version,
            }
        )

        top_sigs = [
            str(s.get("label", ""))
            for s in (inc.ai_signals or [])[:3]
            if isinstance(s, dict) and s.get("label")
        ]
        ml_sig_note = f" Top signals: {', '.join(top_sigs)}." if top_sigs else ""
        evidence_rows.append(
            _DraftEvidenceRow(
                incident_id=inc.id,
                incident_reference=inc.reference,
                category=EvidenceCategory.ML_CLASSIFICATION,
                source_channel="ml_classifier",
                indicator_code=f"ML_{str(inc.ai_classification or 'pending').upper()}",
                label=f"ML & rule risk classification for {inc.reference}",
                summary=(
                    f"Existing automated assessment rated {inc.reference} as "
                    f"{inc.ai_classification or 'pending'} ({inc.ai_risk_score or 0}/100, "
                    f"model {inc.ai_model_version or 'not recorded'}).{ml_sig_note}"
                ),
                confidence="advisory_ml",
                weight=inc.ai_risk_score,
                sanitized_indicator=None,
                department_name=dept_name,
                observed_at=ensure_utc(inc.created_at),
            )
        )

        # 3. Correlation Indicators (deduplicated per host/URL across reports)
        for host in hosts:
            key = f"dom:{host}"
            if key not in seen_indicators:
                seen_indicators.add(key)
                evidence_rows.append(
                    _DraftEvidenceRow(
                        incident_id=inc.id,
                        incident_reference=inc.reference,
                        category=EvidenceCategory.CORRELATION_INDICATOR,
                        source_channel="url_normalizer",
                        indicator_code="SHARED_HOSTNAME",
                        label=f"Reported hostname {host}",
                        summary=(
                            f"Sanitized hostname '{host}' appeared in submitted incident artifacts "
                            "(credentials and query values removed)."
                        ),
                        confidence="observed",
                        weight=None,
                        sanitized_indicator=host,
                        department_name=dept_name,
                        observed_at=ensure_utc(inc.created_at),
                    )
                )

        # 4. Inferred Relationships (from M4 correlation engine)
        rel_summary, corr_items = sources.correlation_map.get(
            inc.id,
            ("Standalone authorized incident scope.", []),
        )
        related_refs_payload.append(
            {
                "id": inc.id,
                "reference": inc.reference,
                "type": inc.type.value,
                "severity": inc.severity.value,
                "status": inc.status.value,
                "ai_risk_score": inc.ai_risk_score,
                "threat_score": inc.threat_score,
                "ai_classification": inc.ai_classification,
                "category": inc.category,
                "department_name": dept_name,
                "created_at": ensure_utc(inc.created_at).isoformat(),
                "relationship_summary": rel_summary,
            }
        )
        for ev in corr_items[:3]:
            evidence_rows.append(
                _DraftEvidenceRow(
                    incident_id=inc.id,
                    incident_reference=inc.reference,
                    category=EvidenceCategory.INFERRED_RELATIONSHIP,
                    source_channel="m4_threat_graph",
                    indicator_code=ev.code,
                    label=f"Correlation link ({ev.strength})",
                    summary=ev.explanation,
                    confidence=ev.strength,
                    weight=ev.weight,
                    sanitized_indicator=ev.indicator_value,
                    department_name=dept_name,
                    observed_at=ensure_utc(inc.created_at),
                )
            )

    dom_cls, dom_cat = _derive_dominant_classification_and_category(incidents)
    avg_score = round(sum(scored_values) / len(scored_values), 1) if scored_values else None
    ml_overview: dict[str, Any] = {
        "highest_risk_score": max(scored_values) if scored_values else None,
        "average_risk_score": avg_score,
        "highest_threat_score": max(threat_values) if threat_values else None,
        "dominant_classification": dom_cls,
        "dominant_category": dom_cat,
        "scored_incident_count": len(scored_values),
        "total_incident_count": len(incidents),
        "per_incident_scores": per_incident_scores,
    }
    return evidence_rows, ml_overview, related_refs_payload


def _build_local_analysis_content(
    *,
    sources: _ResolvedSources,
    title: str,
    priority: InvestigationPriority,
    why_this_priority: str,
    ml_overview: dict[str, Any],
    departments: Sequence[str],
) -> tuple[str, str, list[str], str, list[str]]:
    """Build deterministic Mode A investigation brief and catalog recommendation selection."""
    incidents = sources.incidents
    count = len(incidents)
    dom_cls = str(ml_overview.get("dominant_classification", "unclassified"))
    dom_cat = str(ml_overview.get("dominant_category", "none"))
    highest_score = ml_overview.get("highest_risk_score")
    dept_count = len(departments)

    dept_word = "department" if max(1, dept_count) == 1 else "departments"
    if sources.campaign_detail is not None:
        lead = (
            f"Local evidence analysis reviewed {count} correlated incident reports grouped under "
            f"'{sources.campaign_detail.title}' across {max(1, dept_count)} {dept_word}."
        )
    elif count > 1:
        lead = (
            f"Local evidence analysis evaluated {count} related campus security reports across "
            f"{max(1, dept_count)} {dept_word}."
        )
    else:
        inc = incidents[0]
        lead = (
            f"Local evidence analysis reviewed incident {inc.reference} ({inc.type.value}) "
            f"reported in {inc.department.name if inc.department else 'the campus'}."
        )

    score_sentence = (
        f"Existing automated triage assigned a dominant classification of {dom_cls} "
        f"with a highest recorded risk score of {highest_score}/100."
        if highest_score is not None
        else "No automated risk score was recorded on these reports yet."
    )
    indicator_sentence = (
        f"Observed shared indicators include {', '.join(sources.shared_indicators[:3])}."
        if sources.shared_indicators
        else "No external phishing domains or shared URL paths were extracted across the reports."
    )
    executive_summary = f"{lead} {score_sentence} {indicator_sentence} {why_this_priority}"

    if dom_cat == "threat_harassment":
        potential_impact = (
            "Potential student and staff personal safety, emotional harm, or targeted intimidation risk "
            "if threatening messages continue unaddressed within campus channels."
        )
    elif any(inc.type == IncidentType.SUSPICIOUS_LOGIN for inc in incidents) or any(
        "sso" in ind.lower() or "webmail" in ind.lower() or "login" in ind.lower()
        for ind in sources.shared_indicators
    ):
        potential_impact = (
            "Potential institutional credential exposure, mailbox compromise, or follow-on phishing "
            "distribution if targeted users entered SSO credentials into external forms."
        )
    elif any(inc.type == IncidentType.DATA_EXPOSURE for inc in incidents):
        potential_impact = (
            "Potential unintended disclosure of academic or directory records if broad permission "
            "settings or unredacted documents remain accessible."
        )
    elif any(inc.type == IncidentType.MALWARE for inc in incidents):
        potential_impact = (
            "Potential endpoint compromise on shared teaching lab workstations or personal devices if "
            "untrusted archives or scripts were executed."
        )
    else:
        potential_impact = (
            "Potential financial loss or credential phishing exposure across campus recipients if "
            "impersonated fee, scholarship, or portal lures remain unchecked."
        )

    false_positives: list[str] = [
        "An official academic department, scholarship committee, or IT maintenance team may have issued an unannounced notice without registering the external link format.",
        "Forwarding or screenshot-checking reports submitted by vigilant students can increase duplicate incident counts without representing separate active infections.",
    ]
    if any(inc.ai_classification == "safe" for inc in incidents):
        false_positives.append(
            "One or more linked reports scored in the safe range and may reflect benign campus portals or normal login IP transitions."
        )

    uncertainty = (
        sources.campaign_uncertainty
        or "Heuristic correlation scores, rule weights, and ML probabilities are triage aids only. "
        "They do not verify attacker identity, prove unauthorized account access, or confirm intent without administrator verification."
    )

    # Deterministic, evidence-grounded recommendation catalog selection (3 to 6 items).
    selected_keys: list[str] = []
    if count > 1:
        selected_keys.append("review_related_incidents")
    if sources.shared_indicators or any(inc.suspicious_url for inc in incidents):
        selected_keys.append("verify_with_department")
        selected_keys.append("refer_indicators_it_review")
    if dom_cat == "threat_harassment" or priority in (
        InvestigationPriority.HIGH,
        InvestigationPriority.CRITICAL,
    ):
        selected_keys.append("escalate_security_review")
    if dom_cls in ("phishing", "suspicious", "threatening", "concerning"):
        selected_keys.append("notify_affected_reporters")
    if any(
        inc.type in (IncidentType.PHISHING, IncidentType.SUSPICIOUS_LOGIN)
        for inc in incidents
    ):
        selected_keys.append("recommend_account_safety")
    if count >= 2 and priority in (
        InvestigationPriority.HIGH,
        InvestigationPriority.CRITICAL,
    ):
        selected_keys.append("prepare_awareness_announcement")
    if len(selected_keys) < 4:
        selected_keys.append("request_additional_evidence")
    if priority in (InvestigationPriority.LOW, InvestigationPriority.MEDIUM) or any(
        inc.ai_classification == "safe" for inc in incidents
    ):
        selected_keys.append("review_false_positives")
    selected_keys.append("continue_monitoring")

    deduped = [k for k in dict.fromkeys(selected_keys) if k in RECOMMENDATION_CATALOG]
    return executive_summary, potential_impact, false_positives, uncertainty, deduped[:6]


def _serialize_version_snapshot(inv: Investigation) -> dict[str, Any]:
    return {
        "version": inv.version,
        "generated_at": ensure_utc(inv.updated_at).isoformat(),
        "generated_by_name": inv.creator.full_name if inv.creator else None,
        "title": inv.title,
        "priority": inv.priority.value,
        "priority_score": inv.priority_score,
        "why_this_priority": inv.why_this_priority,
        "threat_classification": inv.threat_classification,
        "analysis_method": inv.analysis_method,
        "model_version": inv.model_version,
        "executive_summary": inv.executive_summary,
        "potential_impact": inv.potential_impact,
        "ml_risk_scores": inv.ml_risk_scores,
        "shared_indicators": inv.shared_indicators,
        "affected_departments": inv.affected_departments,
        "false_positive_explanations": inv.false_positive_explanations,
        "uncertainty_limitations": inv.uncertainty_limitations,
    }


def _populate_investigation_version_artifacts(
    db: Session,
    *,
    inv: Investigation,
    inv_seq_num: int,
    version: int,
    actor: User,
    institution: Institution,
    sources: _ResolvedSources,
    allow_external_ai: bool,
    llm_client: LLMTextClient | None = None,
    now: datetime,
) -> list[ResponseRecommendation]:
    """Compute evidence, priority, brief text, and draft recommendations for one version."""
    evidence_drafts, ml_overview, related_refs_payload = _build_separated_evidence_and_ml(
        sources
    )
    priority, priority_score, why_this_priority = _compute_priority_and_reason(
        sources,
        now=now,
    )

    departments = sorted(
        {
            inc.department.name
            for inc in sources.incidents
            if inc.department and inc.department.name
        }
    )
    earliest = min((ensure_utc(inc.created_at) for inc in sources.incidents), default=None)
    latest = max((ensure_utc(inc.created_at) for inc in sources.incidents), default=None)
    source_refs = [inc.reference for inc in sources.incidents]

    if sources.campaign_detail is not None:
        title = f"{sources.campaign_detail.title} investigation"
    elif len(sources.incidents) > 1:
        title = (
            f"Correlated investigation: {sources.incidents[0].reference} "
            f"(+{len(sources.incidents) - 1} related)"
        )
    else:
        inc = sources.incidents[0]
        title = f"Investigation brief for {inc.reference} ({inc.type.value})"
    title = title[:240]

    (
        exec_summary,
        potential_impact,
        false_positives,
        uncertainty,
        selected_catalog_keys,
    ) = _build_local_analysis_content(
        sources=sources,
        title=title,
        priority=priority,
        why_this_priority=why_this_priority,
        ml_overview=ml_overview,
        departments=departments,
    )

    analysis_method = ANALYSIS_METHOD_LOCAL
    eligible, _ = evaluate_external_ai_eligibility(user=actor, institution=institution)
    if allow_external_ai and eligible:
        excerpts = [
            f"{inc.reference} ({inc.type.value}, {inc.severity.value}): {inc.description}"
            for inc in sources.incidents
        ]
        gemini_payload, actual_method = synthesize_gemini_investigation(
            title=title,
            source_incident_refs=source_refs,
            affected_departments=departments,
            priority=priority.value,
            threat_classification=str(ml_overview.get("dominant_classification", "unclassified")),
            ml_overview=ml_overview,
            shared_indicators=sources.shared_indicators,
            sanitized_excerpts=excerpts,
            llm_client=llm_client,
        )
        analysis_method = actual_method
        if gemini_payload is not None and actual_method == ANALYSIS_METHOD_GEMINI:
            exec_summary = gemini_payload.executive_summary
            potential_impact = gemini_payload.potential_impact
            false_positives = gemini_payload.possible_false_positives
            valid_gemini_keys = [
                k for k in gemini_payload.preferred_catalog_keys if k in RECOMMENDATION_CATALOG
            ]
            if valid_gemini_keys:
                selected_catalog_keys = list(
                    dict.fromkeys([*valid_gemini_keys, *selected_catalog_keys])
                )[:6]

    model_versions = sorted(
        {str(inc.ai_model_version) for inc in sources.incidents if inc.ai_model_version}
    )
    combined_model_version = ", ".join(model_versions)[:120] or "local-evidence-v1"
    year = now.year

    inv.title = title
    inv.source_incident_ids = [inc.id for inc in sources.incidents]
    inv.source_campaign_id = sources.source_campaign_id
    inv.version = version
    inv.priority = priority
    inv.priority_score = priority_score
    inv.why_this_priority = why_this_priority
    inv.review_status = InvestigationReviewStatus.ACTIVE
    inv.is_outdated = False
    inv.outdated_reason = None
    inv.outdated_at = None
    inv.evidence_fingerprint = compute_evidence_fingerprint(
        sources.incidents,
        source_campaign_id=sources.source_campaign_id,
    )
    inv.threat_classification = str(
        ml_overview.get("dominant_classification", "unclassified")
    )
    inv.executive_summary = exec_summary
    inv.ml_risk_scores = ml_overview
    inv.shared_indicators = sources.shared_indicators
    inv.related_incident_refs = related_refs_payload
    inv.affected_departments = departments
    inv.reporting_window_start = earliest
    inv.reporting_window_end = latest
    inv.potential_impact = potential_impact
    inv.false_positive_explanations = false_positives
    inv.uncertainty_limitations = uncertainty
    inv.analysis_method = analysis_method
    inv.model_version = combined_model_version
    inv.updated_at = now
    db.flush()

    ev_models = [
        InvestigationEvidence(
            institution_id=institution.id,
            investigation_id=inv.id,
            investigation_version=version,
            incident_id=row.incident_id,
            incident_reference=row.incident_reference,
            category=row.category,
            source_channel=row.source_channel,
            indicator_code=row.indicator_code,
            label=row.label,
            summary=row.summary,
            confidence=row.confidence,
            weight=row.weight,
            sanitized_indicator=row.sanitized_indicator,
            department_name=row.department_name,
            observed_at=row.observed_at,
        )
        for row in evidence_drafts
    ]
    db.add_all(ev_models)

    supporting_refs = list(
        dict.fromkeys([*source_refs[:4], *sources.shared_indicators[:3]])
    )
    rec_models: list[ResponseRecommendation] = []
    for idx, cat_key in enumerate(selected_catalog_keys, start=1):
        spec = RECOMMENDATION_CATALOG[cat_key]
        rec_ref = f"REC-{year}-{inv_seq_num:04d}-V{version}-{idx:02d}"
        rec_priority = priority
        if cat_key in ("continue_monitoring", "review_false_positives"):
            rec_priority = (
                InvestigationPriority.MEDIUM
                if priority in (InvestigationPriority.CRITICAL, InvestigationPriority.HIGH)
                else InvestigationPriority.LOW
            )
        contextual_explanation = (
            f"{spec.base_explanation} Relevant evidence across {', '.join(source_refs[:4])}."
        )
        rec = ResponseRecommendation(
            institution_id=institution.id,
            investigation_id=inv.id,
            investigation_version=version,
            reference=rec_ref,
            catalog_key=spec.key,
            title=spec.title,
            explanation=contextual_explanation,
            supporting_evidence_refs=supporting_refs,
            suggested_priority=rec_priority,
            expected_benefit=spec.expected_benefit,
            limitations=spec.limitations,
            approval_status=RecommendationStatus.DRAFT,
            is_execution_advisory=True,
        )
        rec_models.append(rec)

    db.add_all(rec_models)
    db.flush()
    return rec_models


def create_investigation(
    db: Session,
    *,
    actor: User,
    institution_scope: str | None,
    payload: InvestigationCreateRequest,
    ip_address: str | None,
    llm_client: LLMTextClient | None = None,
) -> InvestigationDetailResponse:
    """Create and persist a new institution-scoped investigation brief and draft actions."""
    assert institution_scope is not None
    check_user_rate_limit(
        "admin:create_investigation",
        actor.id,
        max_requests=30,
        window_seconds=3600,
    )
    institution = db.get(Institution, institution_scope)
    if institution is None or not institution.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Institution not found.",
        )

    sources = _resolve_sources_for_create(
        db,
        institution_id=institution_scope,
        source_type=payload.source_type,
        incident_id=payload.incident_id,
        campaign_id=payload.campaign_id,
        incident_ids=payload.incident_ids,
        time_range=payload.time_range,
    )
    if not sources.incidents:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No authorized incidents found to generate an investigation brief.",
        )

    now = utc_now()
    inv_ref, inv_seq = _next_investigation_reference(
        db,
        institution_id=institution_scope,
        year=now.year,
    )

    inv = Investigation(
        institution_id=institution_scope,
        reference=inv_ref,
        title="Pending investigation brief",
        source_type=sources.source_type,
        source_campaign_id=sources.source_campaign_id,
        source_incident_ids=[inc.id for inc in sources.incidents],
        created_by=actor.id,
        version=1,
        priority=InvestigationPriority.MEDIUM,
        priority_score=0,
        why_this_priority="",
        review_status=InvestigationReviewStatus.ACTIVE,
        is_outdated=False,
        evidence_fingerprint="",
        threat_classification="unclassified",
        executive_summary="",
        ml_risk_scores={},
        shared_indicators=[],
        related_incident_refs=[],
        affected_departments=[],
        potential_impact="",
        false_positive_explanations=[],
        uncertainty_limitations="",
        analysis_method=ANALYSIS_METHOD_LOCAL,
        model_version="local-evidence-v1",
        version_history=[],
        created_at=now,
        updated_at=now,
    )
    db.add(inv)
    db.flush()

    recs = _populate_investigation_version_artifacts(
        db,
        inv=inv,
        inv_seq_num=inv_seq,
        version=1,
        actor=actor,
        institution=institution,
        sources=sources,
        allow_external_ai=payload.allow_external_ai,
        llm_client=llm_client,
        now=now,
    )

    write_audit_log(
        db,
        institution_id=institution_scope,
        actor_user_id=actor.id,
        action="investigation.created",
        entity_type="investigation",
        entity_id=inv.id,
        metadata={
            "reference": inv.reference,
            "source_type": inv.source_type.value,
            "source_campaign_id": inv.source_campaign_id,
            "incident_count": len(sources.incidents),
            "priority": inv.priority.value,
            "analysis_method": inv.analysis_method,
            "draft_recommendation_count": len(recs),
        },
        ip_address=ip_address,
    )
    db.commit()
    invalidate_institution_analytics_cache(institution_scope)
    return get_investigation_detail(
        db,
        investigation_id=inv.id,
        actor=actor,
        institution_scope=institution_scope,
    )


def regenerate_investigation(
    db: Session,
    *,
    investigation_id: str,
    actor: User,
    institution_scope: str | None,
    payload: InvestigationRegenerateRequest,
    ip_address: str | None,
    llm_client: LLMTextClient | None = None,
) -> InvestigationDetailResponse:
    """Regenerate an investigation cleanly on fresh evidence while preserving prior versions."""
    assert institution_scope is not None
    check_user_rate_limit(
        "admin:regenerate_investigation",
        actor.id,
        max_requests=30,
        window_seconds=3600,
    )

    inv = db.scalar(
        select(Investigation)
        .options(joinedload(Investigation.creator))
        .where(Investigation.id == investigation_id)
    )
    inv = require_institution_record(
        inv,
        institution_scope,
        detail="Investigation not found.",
    )
    institution = db.get(Institution, inv.institution_id)
    if institution is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institution not found.")

    # Preserve current version snapshot before moving to version + 1.
    prior_snapshot = _serialize_version_snapshot(inv)
    existing_history = list(inv.version_history or [])
    existing_history.insert(0, prior_snapshot)
    inv.version_history = existing_history[:12]

    next_version = inv.version + 1
    try:
        seq_num = int(inv.reference.rsplit("-", 1)[-1])
    except ValueError:
        seq_num = next_version

    try:
        sources = _resolve_sources_for_create(
            db,
            institution_id=inv.institution_id,
            source_type=inv.source_type,
            incident_id=(inv.source_incident_ids[0] if inv.source_incident_ids else None),
            campaign_id=inv.source_campaign_id,
            incident_ids=inv.source_incident_ids,
            time_range=payload.time_range,
        )
    except HTTPException:
        # If a prior campaign dissolved or changed IDs cleanly, re-resolve directly from stored source incidents.
        sources = _resolve_sources_for_create(
            db,
            institution_id=inv.institution_id,
            source_type=InvestigationSourceType.INCIDENT_SET,
            incident_id=None,
            campaign_id=None,
            incident_ids=inv.source_incident_ids,
            time_range=payload.time_range,
        )
        sources.source_type = inv.source_type
        sources.source_campaign_id = inv.source_campaign_id

    now = utc_now()
    recs = _populate_investigation_version_artifacts(
        db,
        inv=inv,
        inv_seq_num=seq_num,
        version=next_version,
        actor=actor,
        institution=institution,
        sources=sources,
        allow_external_ai=payload.allow_external_ai,
        llm_client=llm_client,
        now=now,
    )

    write_audit_log(
        db,
        institution_id=inv.institution_id,
        actor_user_id=actor.id,
        action="investigation.regenerated",
        entity_type="investigation",
        entity_id=inv.id,
        metadata={
            "reference": inv.reference,
            "previous_version": next_version - 1,
            "new_version": next_version,
            "incident_count": len(sources.incidents),
            "priority": inv.priority.value,
            "analysis_method": inv.analysis_method,
            "draft_recommendation_count": len(recs),
        },
        ip_address=ip_address,
    )
    db.commit()
    invalidate_institution_analytics_cache(institution_scope)
    return get_investigation_detail(
        db,
        investigation_id=inv.id,
        actor=actor,
        institution_scope=institution_scope,
    )


def mark_investigations_outdated_for_incident_change(
    db: Session,
    *,
    institution_id: str,
    incident: Incident,
    reason: str,
    actor_user_id: str | None = None,
    is_new_incident: bool = False,
) -> int:
    """Flag investigations as outdated when supporting incident evidence or matches change."""
    invalidate_institution_threat_graph_cache(institution_id)
    invalidate_institution_analytics_cache(institution_id)
    now = utc_now()
    _, inc_hosts = _extract_safe_urls_and_hosts(incident)

    investigations = list(
        db.scalars(
            select(Investigation).where(
                Investigation.institution_id == institution_id,
                Investigation.review_status != InvestigationReviewStatus.ARCHIVED,
            )
        ).all()
    )
    if not investigations:
        return 0

    changed_count = 0
    for inv in investigations:
        src_ids = set(inv.source_incident_ids or [])
        direct_match = incident.id in src_ids
        indicator_match = False
        if is_new_incident and inc_hosts:
            inv_ind_text = " ".join(inv.shared_indicators or []).lower()
            indicator_match = any(h.lower() in inv_ind_text for h in inc_hosts)

        if not direct_match and not indicator_match:
            continue

        # Also check fingerprint drift so identical state updates don't spam audits.
        if direct_match:
            current_incidents = list(
                db.scalars(
                    select(Incident)
                    .options(joinedload(Incident.department))
                    .where(
                        Incident.institution_id == institution_id,
                        Incident.id.in_(list(src_ids)),
                    )
                ).all()
            )
            fresh_fp = compute_evidence_fingerprint(
                current_incidents,
                source_campaign_id=inv.source_campaign_id,
            )
            if fresh_fp == inv.evidence_fingerprint and inv.is_outdated:
                continue
        elif inv.is_outdated:
            continue

        inv.is_outdated = True
        inv.review_status = InvestigationReviewStatus.OUTDATED
        inv.outdated_reason = reason[:255]
        inv.outdated_at = now
        changed_count += 1

        write_audit_log(
            db,
            institution_id=institution_id,
            actor_user_id=actor_user_id,
            action="investigation.evidence_changed",
            entity_type="investigation",
            entity_id=inv.id,
            metadata={
                "reference": inv.reference,
                "incident_reference": incident.reference,
                "reason": reason[:160],
                "version": inv.version,
            },
            ip_address=None,
        )

    if changed_count > 0:
        db.commit()
    return changed_count


def get_investigation_summary_metrics(
    db: Session,
    *,
    institution_id: str,
) -> InvestigationSummaryMetrics:
    """Compute real institution-scoped M5 summary metrics directly from DB tables."""
    active_count = int(
        db.scalar(
            select(func.count(Investigation.id)).where(
                Investigation.institution_id == institution_id,
                Investigation.review_status.in_(
                    [
                        InvestigationReviewStatus.ACTIVE,
                        InvestigationReviewStatus.OUTDATED,
                    ]
                ),
            )
        )
        or 0
    )
    high_priority_count = int(
        db.scalar(
            select(func.count(Investigation.id)).where(
                Investigation.institution_id == institution_id,
                Investigation.review_status != InvestigationReviewStatus.ARCHIVED,
                Investigation.priority.in_(
                    [InvestigationPriority.HIGH, InvestigationPriority.CRITICAL]
                ),
            )
        )
        or 0
    )
    reviewed_count = int(
        db.scalar(
            select(func.count(Investigation.id)).where(
                Investigation.institution_id == institution_id,
                Investigation.review_status == InvestigationReviewStatus.REVIEWED,
            )
        )
        or 0
    )
    pending_recs = int(
        db.scalar(
            select(func.count(ResponseRecommendation.id)).where(
                ResponseRecommendation.institution_id == institution_id,
                ResponseRecommendation.approval_status == RecommendationStatus.PENDING,
            )
        )
        or 0
    )
    draft_recs = int(
        db.scalar(
            select(func.count(ResponseRecommendation.id)).where(
                ResponseRecommendation.institution_id == institution_id,
                ResponseRecommendation.approval_status == RecommendationStatus.DRAFT,
            )
        )
        or 0
    )
    return InvestigationSummaryMetrics(
        active_investigations=active_count,
        high_priority_investigations=high_priority_count,
        pending_recommendations=pending_recs,
        reviewed_investigations=reviewed_count,
        draft_recommendations=draft_recs,
    )


def list_investigations(
    db: Session,
    *,
    institution_id: str,
    priority: InvestigationPriority | None = None,
    review_status: InvestigationReviewStatus | None = None,
    source_type: InvestigationSourceType | None = None,
    search: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> PaginatedInvestigationsResponse:
    """List paginated institution-scoped investigations alongside real DB metrics."""
    filters: list[Any] = [Investigation.institution_id == institution_id]
    if priority is not None:
        filters.append(Investigation.priority == priority)
    if review_status is not None:
        filters.append(Investigation.review_status == review_status)
    if source_type is not None:
        filters.append(Investigation.source_type == source_type)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        filters.append(
            Investigation.reference.ilike(pattern) | Investigation.title.ilike(pattern)
        )

    total = int(
        db.scalar(select(func.count(Investigation.id)).where(*filters)) or 0
    )

    priority_order = case(
        {
            InvestigationPriority.CRITICAL: 4,
            InvestigationPriority.HIGH: 3,
            InvestigationPriority.MEDIUM: 2,
            InvestigationPriority.LOW: 1,
        },
        value=Investigation.priority,
        else_=0,
    )
    rows = list(
        db.scalars(
            select(Investigation)
            .options(selectinload(Investigation.recommendations))
            .where(*filters)
            .order_by(priority_order.desc(), Investigation.created_at.desc())
            .limit(limit)
            .offset(offset)
        ).all()
    )

    items: list[InvestigationListItem] = []
    for inv in rows:
        recs = [r for r in inv.recommendations if r.investigation_version == inv.version]
        pending_cnt = sum(
            1 for r in recs if r.approval_status == RecommendationStatus.PENDING
        )
        draft_cnt = sum(
            1 for r in recs if r.approval_status == RecommendationStatus.DRAFT
        )
        approved_cnt = sum(
            1 for r in recs if r.approval_status == RecommendationStatus.APPROVED
        )
        items.append(
            InvestigationListItem(
                id=inv.id,
                reference=inv.reference,
                title=inv.title,
                source_type=inv.source_type,
                source_campaign_id=inv.source_campaign_id,
                source_incident_count=len(inv.source_incident_ids or []),
                version=inv.version,
                priority=inv.priority,
                priority_score=inv.priority_score,
                review_status=inv.review_status,
                is_outdated=bool(inv.is_outdated),
                outdated_reason=inv.outdated_reason,
                threat_classification=inv.threat_classification,
                analysis_method=inv.analysis_method,
                pending_recommendation_count=pending_cnt,
                draft_recommendation_count=draft_cnt,
                approved_recommendation_count=approved_cnt,
                affected_departments=list(inv.affected_departments or []),
                created_at=ensure_utc(inv.created_at),
                updated_at=ensure_utc(inv.updated_at),
            )
        )

    return PaginatedInvestigationsResponse(
        items=items,
        total=total,
        limit=limit,
        offset=offset,
        summary=get_investigation_summary_metrics(db, institution_id=institution_id),
    )


def _to_recommendation_item(
    rec: ResponseRecommendation,
    *,
    inv: Investigation,
) -> RecommendationItem:
    requires_new_review = bool(
        inv.is_outdated or rec.investigation_version < inv.version
    )
    return RecommendationItem(
        id=rec.id,
        reference=rec.reference,
        investigation_id=inv.id,
        investigation_reference=inv.reference,
        investigation_title=inv.title,
        investigation_version=rec.investigation_version,
        catalog_key=rec.catalog_key,
        title=rec.title,
        explanation=rec.explanation,
        supporting_evidence_refs=list(rec.supporting_evidence_refs or []),
        suggested_priority=rec.suggested_priority,
        expected_benefit=rec.expected_benefit,
        limitations=rec.limitations,
        approval_status=rec.approval_status,
        submitted_by_name=rec.submitter.full_name if rec.submitter else None,
        submitted_at=ensure_utc(rec.submitted_at) if rec.submitted_at else None,
        submission_note=rec.submission_note,
        decision_version=rec.decision_version,
        decided_by_name=rec.decider.full_name if rec.decider else None,
        decided_at=ensure_utc(rec.decided_at) if rec.decided_at else None,
        latest_decision_reason=rec.latest_decision_reason,
        is_execution_advisory=bool(rec.is_execution_advisory),
        requires_new_review=requires_new_review,
        created_at=ensure_utc(rec.created_at),
        updated_at=ensure_utc(rec.updated_at),
    )


def get_investigation_detail(
    db: Session,
    *,
    investigation_id: str,
    actor: User,
    institution_scope: str | None,
) -> InvestigationDetailResponse:
    """Return full institution-scoped structured investigation brief."""
    inv = db.scalar(
        select(Investigation)
        .options(
            joinedload(Investigation.creator),
            selectinload(Investigation.evidence_items),
            selectinload(Investigation.recommendations).joinedload(
                ResponseRecommendation.submitter
            ),
            selectinload(Investigation.recommendations).joinedload(
                ResponseRecommendation.decider
            ),
            selectinload(Investigation.decisions).joinedload(
                ApprovalDecision.recommendation
            ),
        )
        .where(Investigation.id == investigation_id)
    )
    inv = require_institution_record(
        inv,
        institution_scope,
        detail="Investigation not found.",
    )
    institution = db.get(Institution, inv.institution_id)
    assert institution is not None

    eligible, eligibility_reason = evaluate_external_ai_eligibility(
        user=actor,
        institution=institution,
    )

    current_evidence = [
        ev
        for ev in inv.evidence_items
        if ev.investigation_version == inv.version
    ]
    observed_facts: list[EvidenceEntryPublic] = []
    ml_classifications: list[EvidenceEntryPublic] = []
    inferred_relationships: list[EvidenceEntryPublic] = []
    correlation_indicators: list[EvidenceEntryPublic] = []

    for ev in current_evidence:
        entry = EvidenceEntryPublic(
            id=ev.id,
            investigation_version=ev.investigation_version,
            incident_id=ev.incident_id,
            incident_reference=ev.incident_reference,
            category=ev.category,
            source_channel=ev.source_channel,
            indicator_code=ev.indicator_code,
            label=ev.label,
            summary=ev.summary,
            confidence=ev.confidence,
            weight=ev.weight,
            sanitized_indicator=ev.sanitized_indicator,
            department_name=ev.department_name,
            observed_at=ensure_utc(ev.observed_at) if ev.observed_at else None,
        )
        if ev.category == EvidenceCategory.OBSERVED_FACT:
            observed_facts.append(entry)
        elif ev.category == EvidenceCategory.ML_CLASSIFICATION:
            ml_classifications.append(entry)
        elif ev.category == EvidenceCategory.INFERRED_RELATIONSHIP:
            inferred_relationships.append(entry)
        else:
            correlation_indicators.append(entry)

    current_recs = [
        _to_recommendation_item(r, inv=inv)
        for r in inv.recommendations
        if r.investigation_version == inv.version
    ]

    approval_history = [
        ApprovalDecisionItem(
            id=dec.id,
            investigation_id=inv.id,
            investigation_reference=inv.reference,
            investigation_version=dec.investigation_version,
            recommendation_id=dec.recommendation_id,
            recommendation_reference=(
                dec.recommendation.reference if dec.recommendation else dec.recommendation_id
            ),
            recommendation_title=(
                dec.recommendation.title if dec.recommendation else "Recommendation"
            ),
            reviewer_id=dec.reviewer_id,
            reviewer_name=dec.reviewer_name,
            action=dec.action,
            previous_status=dec.previous_status,
            new_status=dec.new_status,
            reason=dec.reason,
            decision_seq=dec.decision_seq,
            created_at=ensure_utc(dec.created_at),
        )
        for dec in inv.decisions
    ]

    related_items = [
        RelatedIncidentSummaryItem.model_validate(item)
        for item in (inv.related_incident_refs or [])
    ]
    source_refs = [item.reference for item in related_items]

    versions = [
        InvestigationVersionSnapshot.model_validate(snap)
        for snap in (inv.version_history or [])
    ]

    return InvestigationDetailResponse(
        id=inv.id,
        institution_id=inv.institution_id,
        reference=inv.reference,
        title=inv.title,
        source_type=inv.source_type,
        source_campaign_id=inv.source_campaign_id,
        source_incident_ids=list(inv.source_incident_ids or []),
        source_incident_references=source_refs,
        created_by_name=inv.creator.full_name if inv.creator else None,
        version=inv.version,
        priority=inv.priority,
        priority_score=inv.priority_score,
        why_this_priority=inv.why_this_priority,
        review_status=inv.review_status,
        is_outdated=bool(inv.is_outdated),
        outdated_reason=inv.outdated_reason,
        outdated_at=ensure_utc(inv.outdated_at) if inv.outdated_at else None,
        threat_classification=inv.threat_classification,
        executive_summary=inv.executive_summary,
        ml_risk_scores=MlRiskScoreOverview.model_validate(inv.ml_risk_scores or {}),
        observed_facts=observed_facts,
        ml_classifications=ml_classifications,
        inferred_relationships=inferred_relationships,
        correlation_indicators=correlation_indicators,
        shared_indicators=list(inv.shared_indicators or []),
        related_incidents=related_items,
        affected_departments=list(inv.affected_departments or []),
        reporting_window_start=(
            ensure_utc(inv.reporting_window_start)
            if inv.reporting_window_start
            else None
        ),
        reporting_window_end=(
            ensure_utc(inv.reporting_window_end) if inv.reporting_window_end else None
        ),
        potential_impact=inv.potential_impact,
        possible_false_positives=list(inv.false_positive_explanations or []),
        uncertainty_limitations=inv.uncertainty_limitations,
        analysis_method=inv.analysis_method,
        model_version=inv.model_version,
        external_ai_eligibility=ExternalAiEligibilityStatus(
            permitted=eligible,
            reason=eligibility_reason,
            active_mode=inv.analysis_method,
        ),
        recommendations=current_recs,
        approval_history=approval_history,
        version_history=versions,
        advisory_notice=ADVISORY_NOTICE,
        created_at=ensure_utc(inv.created_at),
        updated_at=ensure_utc(inv.updated_at),
        reviewed_at=ensure_utc(inv.reviewed_at) if inv.reviewed_at else None,
    )


def seed_demo_initial_investigation(
    db: Session,
    *,
    institution: Institution,
    admin_user: User,
    cluster_incidents: Sequence[Incident],
    now: datetime,
) -> Investigation | None:
    """Seed one non-committing synthetic M5 baseline investigation & approval state for demos."""
    if len(cluster_incidents) < 2:
        return None
    from app.models import ApprovalDecisionAction

    ordered = sorted(
        cluster_incidents,
        key=lambda r: ensure_utc(r.created_at),
        reverse=True,
    )
    correlation_map = {
        inc.id: (
            "Linked in synthetic tuition-fee impersonation cluster sharing 'tuition-pay-desk.example.test'.",
            [],
        )
        for inc in ordered
    }
    sources = _ResolvedSources(
        source_type=InvestigationSourceType.CAMPAIGN,
        source_campaign_id=None,
        campaign_detail=None,
        incidents=ordered,
        primary_incident_id=ordered[0].id,
        correlation_map=correlation_map,
        shared_indicators=[
            "Domain: tuition-pay-desk.example.test",
            "URL: https://tuition-pay-desk.example.test/semester-settlement",
        ],
        campaign_uncertainty=(
            "Pre-seeded synthetic demonstration investigation illustrating how M5 connects "
            "correlated reports and prepares recommendations for human approval."
        ),
    )

    inv_ref, inv_seq = _next_investigation_reference(
        db,
        institution_id=institution.id,
        year=now.year,
    )
    inv = Investigation(
        institution_id=institution.id,
        reference=inv_ref,
        title="Repeated fee payment impersonation investigation",
        source_type=InvestigationSourceType.CAMPAIGN,
        source_campaign_id=None,
        source_incident_ids=[inc.id for inc in ordered],
        created_by=admin_user.id,
        version=1,
        priority=InvestigationPriority.HIGH,
        priority_score=0,
        why_this_priority="",
        review_status=InvestigationReviewStatus.ACTIVE,
        is_outdated=False,
        evidence_fingerprint="",
        threat_classification="phishing",
        executive_summary="",
        ml_risk_scores={},
        shared_indicators=[],
        related_incident_refs=[],
        affected_departments=[],
        potential_impact="",
        false_positive_explanations=[],
        uncertainty_limitations="",
        analysis_method=ANALYSIS_METHOD_LOCAL,
        model_version="demo-synthetic-fixture",
        version_history=[],
        created_at=now - timedelta(hours=2),
        updated_at=now - timedelta(hours=2),
    )
    db.add(inv)
    db.flush()

    recs = _populate_investigation_version_artifacts(
        db,
        inv=inv,
        inv_seq_num=inv_seq,
        version=1,
        actor=admin_user,
        institution=institution,
        sources=sources,
        allow_external_ai=False,
        llm_client=None,
        now=now - timedelta(hours=2),
    )
    inv.title = "Repeated fee payment impersonation investigation"

    # Submit the first 3 synthetic recommendations: keep rec[0] pending in queue, approve rec[1], reject rec[2].
    if len(recs) >= 2:
        recs[0].approval_status = RecommendationStatus.PENDING
        recs[0].submitted_by = admin_user.id
        recs[0].submitted_at = now - timedelta(hours=1, minutes=40)
        recs[0].submission_note = "Submitted from fee-payment brief for security lead sign-off."

        recs[1].approval_status = RecommendationStatus.APPROVED
        recs[1].submitted_by = admin_user.id
        recs[1].submitted_at = now - timedelta(hours=1, minutes=40)
        recs[1].submission_note = "Verified with campus bursar office."
        recs[1].decision_version = 1
        recs[1].decided_by = admin_user.id
        recs[1].decided_at = now - timedelta(hours=1, minutes=5)
        recs[1].latest_decision_reason = "Bursar confirmed external checkout host is unauthorized."
        db.add(
            ApprovalDecision(
                institution_id=institution.id,
                investigation_id=inv.id,
                recommendation_id=recs[1].id,
                investigation_version=1,
                reviewer_id=admin_user.id,
                reviewer_name=admin_user.full_name,
                action=ApprovalDecisionAction.APPROVE,
                previous_status=RecommendationStatus.PENDING,
                new_status=RecommendationStatus.APPROVED,
                reason="Bursar confirmed external checkout host is unauthorized.",
                decision_seq=1,
                created_at=now - timedelta(hours=1, minutes=5),
            )
        )
    if len(recs) >= 3:
        recs[2].approval_status = RecommendationStatus.REJECTED
        recs[2].submitted_by = admin_user.id
        recs[2].submitted_at = now - timedelta(hours=2, minutes=10)
        recs[2].submission_note = "Optional duplicate follow-up check."
        recs[2].decision_version = 1
        recs[2].decided_by = admin_user.id
        recs[2].decided_at = now - timedelta(hours=1, minutes=20)
        recs[2].latest_decision_reason = "Consolidated under primary campus awareness advisory to avoid duplicate emails."
        db.add(
            ApprovalDecision(
                institution_id=institution.id,
                investigation_id=inv.id,
                recommendation_id=recs[2].id,
                investigation_version=1,
                reviewer_id=admin_user.id,
                reviewer_name=admin_user.full_name,
                action=ApprovalDecisionAction.REJECT,
                previous_status=RecommendationStatus.PENDING,
                new_status=RecommendationStatus.REJECTED,
                reason="Consolidated under primary campus awareness advisory to avoid duplicate emails.",
                decision_seq=1,
                created_at=now - timedelta(hours=1, minutes=20),
            )
        )
    db.flush()
    return inv

