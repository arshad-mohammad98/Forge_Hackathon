"""Module M5 Human-in-the-Loop Approval Queue and decision audit service.

SECURITY & INTEGRITY GUARANTEES:
- Strictly institution-scoped (`require_institution_record` returns 404 across tenants).
- Advisory only: approving a recommendation records an authorized human decision; it NEVER
  automatically modifies user permissions, firewalls, DNS, or external systems.
- Transactional optimistic concurrency (`decision_version` CAS check + DB `uq_approval_rec_decision_seq`)
  blocks duplicate submissions and conflicting simultaneous decisions deterministically (409).
- Outdated investigations or superseded recommendation versions require regeneration/re-review before approval.
- Every state change writes an atomic `audit_logs` record without logging raw descriptions, secrets, or PII.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import case, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.api.deps import require_institution_record
from app.core.privacy import redact_pii
from app.core.rate_limit import check_user_rate_limit
from app.models import (
    ApprovalDecision,
    ApprovalDecisionAction,
    EvidenceCategory,
    Investigation,
    InvestigationPriority,
    InvestigationReviewStatus,
    RecommendationStatus,
    ResponseRecommendation,
    User,
)
from app.schemas.investigation import (
    ApprovalDecisionItem,
    ApprovalDecisionRequest,
    ApprovalDetailResponse,
    ApprovalQueueCounts,
    ApprovalQueueItem,
    EvidenceEntryPublic,
    PaginatedApprovalsResponse,
    RecommendationItem,
    SubmitRecommendationsRequest,
)
from app.services.ai_analyst_service import (
    ADVISORY_NOTICE,
    _to_recommendation_item,
)
from app.services.analytics_service import invalidate_institution_analytics_cache
from app.services.common import ensure_utc, utc_now, write_audit_log

ApprovalTabFilter = str  # "pending" | "approved" | "rejected" | "revision_requested" | "all"

_DECISION_STATUS_MAP: dict[ApprovalDecisionAction, RecommendationStatus] = {
    ApprovalDecisionAction.APPROVE: RecommendationStatus.APPROVED,
    ApprovalDecisionAction.REJECT: RecommendationStatus.REJECTED,
    ApprovalDecisionAction.REQUEST_REVISION: RecommendationStatus.REVISION_REQUESTED,
}

_AUDIT_ACTION_MAP: dict[ApprovalDecisionAction, str] = {
    ApprovalDecisionAction.APPROVE: "recommendation.approved",
    ApprovalDecisionAction.REJECT: "recommendation.rejected",
    ApprovalDecisionAction.REQUEST_REVISION: "recommendation.revision_requested",
}


def submit_recommendations_for_approval(
    db: Session,
    *,
    investigation_id: str,
    actor: User,
    institution_scope: str | None,
    payload: SubmitRecommendationsRequest,
    ip_address: str | None,
) -> list[RecommendationItem]:
    """Move reviewed draft or revision-requested recommendations into the human approval queue."""
    assert institution_scope is not None
    check_user_rate_limit(
        "admin:submit_recommendations",
        actor.id,
        max_requests=60,
        window_seconds=3600,
    )

    inv = db.scalar(
        select(Investigation)
        .options(
            selectinload(Investigation.recommendations).joinedload(
                ResponseRecommendation.submitter
            ),
            selectinload(Investigation.recommendations).joinedload(
                ResponseRecommendation.decider
            ),
        )
        .where(Investigation.id == investigation_id)
    )
    inv = require_institution_record(
        inv,
        institution_scope,
        detail="Investigation not found.",
    )
    if inv.is_outdated:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Supporting evidence has changed since this brief was generated. "
                "Regenerate the investigation before submitting recommendations for approval."
            ),
        )

    rec_by_id = {
        rec.id: rec
        for rec in inv.recommendations
        if rec.investigation_version == inv.version
    }
    requested_ids = list(dict.fromkeys(payload.recommendation_ids))
    missing = [rid for rid in requested_ids if rid not in rec_by_id]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="One or more recommendations were not found on the current investigation version.",
        )

    now = utc_now()
    safe_note = (
        redact_pii(payload.submission_note).redacted_text[:500]
        if payload.submission_note
        else None
    )

    submitted_items: list[ResponseRecommendation] = []
    for rid in requested_ids:
        rec = rec_by_id[rid]
        if rec.approval_status not in (
            RecommendationStatus.DRAFT,
            RecommendationStatus.REVISION_REQUESTED,
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Recommendation {rec.reference} is already '{rec.approval_status.value}' "
                    "and cannot be submitted again without regeneration or revision."
                ),
            )
        rec.approval_status = RecommendationStatus.PENDING
        rec.submitted_by = actor.id
        rec.submitted_at = now
        rec.submission_note = safe_note
        rec.updated_at = now
        submitted_items.append(rec)

        write_audit_log(
            db,
            institution_id=inv.institution_id,
            actor_user_id=actor.id,
            action="recommendation.created",
            entity_type="response_recommendation",
            entity_id=rec.id,
            metadata={
                "recommendation_reference": rec.reference,
                "investigation_reference": inv.reference,
                "investigation_version": inv.version,
                "catalog_key": rec.catalog_key,
                "priority": rec.suggested_priority.value,
            },
            ip_address=ip_address,
        )

    inv.review_status = InvestigationReviewStatus.ACTIVE
    inv.updated_at = now
    db.commit()
    invalidate_institution_analytics_cache(inv.institution_id)

    refreshed_ids = [r.id for r in submitted_items]
    refreshed = list(
        db.scalars(
            select(ResponseRecommendation)
            .options(
                joinedload(ResponseRecommendation.submitter),
                joinedload(ResponseRecommendation.decider),
            )
            .where(ResponseRecommendation.id.in_(refreshed_ids))
            .order_by(ResponseRecommendation.created_at.asc())
        ).all()
    )
    return [_to_recommendation_item(r, inv=inv) for r in refreshed]


def _decision_to_schema(
    dec: ApprovalDecision,
    *,
    inv: Investigation,
    rec: ResponseRecommendation,
) -> ApprovalDecisionItem:
    return ApprovalDecisionItem(
        id=dec.id,
        investigation_id=inv.id,
        investigation_reference=inv.reference,
        investigation_version=dec.investigation_version,
        recommendation_id=rec.id,
        recommendation_reference=rec.reference,
        recommendation_title=rec.title,
        reviewer_id=dec.reviewer_id,
        reviewer_name=dec.reviewer_name,
        action=dec.action,
        previous_status=dec.previous_status,
        new_status=dec.new_status,
        reason=dec.reason,
        decision_seq=dec.decision_seq,
        created_at=ensure_utc(dec.created_at),
    )


def _to_approval_queue_item(rec: ResponseRecommendation) -> ApprovalQueueItem:
    inv = rec.investigation
    requires_new_review = bool(
        inv.is_outdated or rec.investigation_version < inv.version
    )
    source_refs = [
        str(item.get("reference", ""))
        for item in (inv.related_incident_refs or [])
        if isinstance(item, dict) and item.get("reference")
    ]
    return ApprovalQueueItem(
        id=rec.id,
        reference=rec.reference,
        investigation_id=inv.id,
        investigation_reference=inv.reference,
        investigation_title=inv.title,
        investigation_version=rec.investigation_version,
        current_investigation_version=inv.version,
        investigation_priority=inv.priority,
        investigation_outdated=bool(inv.is_outdated),
        requires_new_review=requires_new_review,
        source_campaign_id=inv.source_campaign_id,
        source_incident_ids=list(inv.source_incident_ids or []),
        source_incident_references=source_refs,
        affected_departments=list(inv.affected_departments or []),
        evidence_summary=inv.why_this_priority,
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
        review_history=[
            _decision_to_schema(d, inv=inv, rec=rec) for d in rec.decisions
        ],
        is_execution_advisory=bool(rec.is_execution_advisory),
        created_at=ensure_utc(rec.created_at),
        updated_at=ensure_utc(rec.updated_at),
    )


def get_approval_queue_counts(
    db: Session,
    *,
    institution_id: str,
) -> ApprovalQueueCounts:
    """Compute queued approval counts per status tab (excluding unsubmitted drafts)."""
    queued_statuses = (
        RecommendationStatus.PENDING,
        RecommendationStatus.APPROVED,
        RecommendationStatus.REJECTED,
        RecommendationStatus.REVISION_REQUESTED,
    )
    rows = db.execute(
        select(
            ResponseRecommendation.approval_status,
            func.count(ResponseRecommendation.id),
        )
        .where(
            ResponseRecommendation.institution_id == institution_id,
            ResponseRecommendation.approval_status.in_(queued_statuses),
        )
        .group_by(ResponseRecommendation.approval_status)
    ).all()

    by_status = {status_val: int(cnt) for status_val, cnt in rows}
    pending = by_status.get(RecommendationStatus.PENDING, 0)
    approved = by_status.get(RecommendationStatus.APPROVED, 0)
    rejected = by_status.get(RecommendationStatus.REJECTED, 0)
    revision_requested = by_status.get(RecommendationStatus.REVISION_REQUESTED, 0)
    return ApprovalQueueCounts(
        pending=pending,
        approved=approved,
        rejected=rejected,
        revision_requested=revision_requested,
        all=pending + approved + rejected + revision_requested,
    )


def list_approval_queue(
    db: Session,
    *,
    institution_id: str,
    status_tab: ApprovalTabFilter = "pending",
    priority: InvestigationPriority | None = None,
    search: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> PaginatedApprovalsResponse:
    """List submitted recommendations filtered by decision tab, priority, and search."""
    queued_statuses = (
        RecommendationStatus.PENDING,
        RecommendationStatus.APPROVED,
        RecommendationStatus.REJECTED,
        RecommendationStatus.REVISION_REQUESTED,
    )
    filters: list[Any] = [ResponseRecommendation.institution_id == institution_id]
    if status_tab == "all":
        filters.append(ResponseRecommendation.approval_status.in_(queued_statuses))
    elif status_tab == "pending":
        filters.append(
            ResponseRecommendation.approval_status == RecommendationStatus.PENDING
        )
    elif status_tab == "approved":
        filters.append(
            ResponseRecommendation.approval_status == RecommendationStatus.APPROVED
        )
    elif status_tab == "rejected":
        filters.append(
            ResponseRecommendation.approval_status == RecommendationStatus.REJECTED
        )
    elif status_tab == "revision_requested":
        filters.append(
            ResponseRecommendation.approval_status
            == RecommendationStatus.REVISION_REQUESTED
        )
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Unsupported approval queue tab filter.",
        )

    if priority is not None:
        filters.append(ResponseRecommendation.suggested_priority == priority)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        filters.append(
            ResponseRecommendation.reference.ilike(pattern)
            | ResponseRecommendation.title.ilike(pattern)
            | Investigation.reference.ilike(pattern)
            | Investigation.title.ilike(pattern)
        )

    total = int(
        db.scalar(
            select(func.count(ResponseRecommendation.id))
            .join(Investigation, ResponseRecommendation.investigation_id == Investigation.id)
            .where(*filters)
        )
        or 0
    )

    priority_order = case(
        {
            InvestigationPriority.CRITICAL: 4,
            InvestigationPriority.HIGH: 3,
            InvestigationPriority.MEDIUM: 2,
            InvestigationPriority.LOW: 1,
        },
        value=ResponseRecommendation.suggested_priority,
        else_=0,
    )
    rows = list(
        db.scalars(
            select(ResponseRecommendation)
            .join(Investigation, ResponseRecommendation.investigation_id == Investigation.id)
            .options(
                joinedload(ResponseRecommendation.investigation),
                joinedload(ResponseRecommendation.submitter),
                joinedload(ResponseRecommendation.decider),
                selectinload(ResponseRecommendation.decisions),
            )
            .where(*filters)
            .order_by(
                priority_order.desc(),
                ResponseRecommendation.submitted_at.desc(),
                ResponseRecommendation.created_at.desc(),
            )
            .limit(limit)
            .offset(offset)
        ).all()
    )

    return PaginatedApprovalsResponse(
        items=[_to_approval_queue_item(r) for r in rows],
        total=total,
        limit=limit,
        offset=offset,
        counts=get_approval_queue_counts(db, institution_id=institution_id),
    )


def get_approval_detail(
    db: Session,
    *,
    recommendation_id: str,
    institution_scope: str | None,
) -> ApprovalDetailResponse:
    """Return full institution-scoped approval item with supporting evidence and history."""
    rec = db.scalar(
        select(ResponseRecommendation)
        .options(
            joinedload(ResponseRecommendation.investigation).selectinload(
                Investigation.evidence_items
            ),
            joinedload(ResponseRecommendation.submitter),
            joinedload(ResponseRecommendation.decider),
            selectinload(ResponseRecommendation.decisions),
        )
        .where(ResponseRecommendation.id == recommendation_id)
    )
    rec = require_institution_record(
        rec,
        institution_scope,
        detail="Recommendation not found.",
    )
    if rec.approval_status == RecommendationStatus.DRAFT:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Recommendation has not been submitted to the approval queue.",
        )

    inv = rec.investigation
    version_evidence = [
        ev
        for ev in inv.evidence_items
        if ev.investigation_version == rec.investigation_version
    ]
    observed_facts: list[EvidenceEntryPublic] = []
    ml_classifications: list[EvidenceEntryPublic] = []
    inferred_relationships: list[EvidenceEntryPublic] = []
    for ev in version_evidence:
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

    return ApprovalDetailResponse(
        item=_to_approval_queue_item(rec),
        investigation_executive_summary=inv.executive_summary,
        investigation_why_this_priority=inv.why_this_priority,
        investigation_analysis_method=inv.analysis_method,
        observed_facts=observed_facts,
        ml_classifications=ml_classifications,
        inferred_relationships=inferred_relationships,
        advisory_notice=ADVISORY_NOTICE,
    )


def decide_recommendation(
    db: Session,
    *,
    recommendation_id: str,
    action: ApprovalDecisionAction,
    actor: User,
    institution_scope: str | None,
    payload: ApprovalDecisionRequest,
    ip_address: str | None,
) -> ApprovalDetailResponse:
    """Atomically record approve/reject/request-revision decision with conflict prevention."""
    assert institution_scope is not None
    check_user_rate_limit(
        "admin:approval_decision",
        actor.id,
        max_requests=120,
        window_seconds=3600,
    )

    reason_text = (payload.reason or "").strip()
    if action in (
        ApprovalDecisionAction.REJECT,
        ApprovalDecisionAction.REQUEST_REVISION,
    ) and len(reason_text) < 5:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="A clear reason (at least 5 characters) is required when rejecting or requesting revision.",
        )

    stmt = (
        select(ResponseRecommendation)
        .options(
            joinedload(ResponseRecommendation.investigation),
            joinedload(ResponseRecommendation.submitter),
            joinedload(ResponseRecommendation.decider),
            selectinload(ResponseRecommendation.decisions),
        )
        .where(ResponseRecommendation.id == recommendation_id)
    )
    if db.get_bind().dialect.name == "postgresql":
        stmt = stmt.with_for_update()

    rec = db.scalar(stmt)
    rec = require_institution_record(
        rec,
        institution_scope,
        detail="Recommendation not found.",
    )
    inv = rec.investigation

    if rec.approval_status == RecommendationStatus.DRAFT:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Submit the recommendation for approval before recording a review decision.",
        )
    if (
        payload.expected_decision_version is not None
        and rec.decision_version != payload.expected_decision_version
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Another decision was already recorded for this recommendation. "
                "Refresh the approval queue before deciding."
            ),
        )
    if rec.approval_status != RecommendationStatus.PENDING:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Recommendation {rec.reference} already has status '{rec.approval_status.value}'. "
                "Duplicate or conflicting decisions cannot overwrite a completed review."
            ),
        )
    if action == ApprovalDecisionAction.APPROVE and (
        inv.is_outdated or rec.investigation_version != inv.version
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Supporting evidence has changed since this recommendation was generated. "
                "Regenerate the investigation brief and submit updated recommendations for review."
            ),
        )

    previous_status = rec.approval_status
    new_status = _DECISION_STATUS_MAP[action]
    current_version = rec.decision_version
    next_version = current_version + 1
    now = utc_now()
    safe_reason = redact_pii(reason_text).redacted_text[:1000] if reason_text else None

    try:
        # Compare-and-swap update guarantees single winner on simultaneous requests.
        cas_result = db.execute(
            update(ResponseRecommendation)
            .where(
                ResponseRecommendation.id == rec.id,
                ResponseRecommendation.institution_id == institution_scope,
                ResponseRecommendation.decision_version == current_version,
                ResponseRecommendation.approval_status == RecommendationStatus.PENDING,
            )
            .values(
                approval_status=new_status,
                decision_version=next_version,
                decided_by=actor.id,
                decided_at=now,
                latest_decision_reason=safe_reason,
                updated_at=now,
            )
        )
        if int(cas_result.rowcount or 0) != 1:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Conflicting concurrent approval update detected. Refresh and verify.",
            )

        decision = ApprovalDecision(
            institution_id=inv.institution_id,
            investigation_id=inv.id,
            recommendation_id=rec.id,
            investigation_version=rec.investigation_version,
            reviewer_id=actor.id,
            reviewer_name=actor.full_name,
            action=action,
            previous_status=previous_status,
            new_status=new_status,
            reason=safe_reason,
            decision_seq=next_version,
            created_at=now,
        )
        db.add(decision)
        db.flush()

        remaining_pending = int(
            db.scalar(
                select(func.count(ResponseRecommendation.id)).where(
                    ResponseRecommendation.investigation_id == inv.id,
                    ResponseRecommendation.investigation_version == inv.version,
                    ResponseRecommendation.approval_status == RecommendationStatus.PENDING,
                )
            )
            or 0
        )
        if remaining_pending == 0 and not inv.is_outdated:
            inv.review_status = InvestigationReviewStatus.REVIEWED
            inv.reviewed_at = now
            inv.updated_at = now

        write_audit_log(
            db,
            institution_id=inv.institution_id,
            actor_user_id=actor.id,
            action=_AUDIT_ACTION_MAP[action],
            entity_type="response_recommendation",
            entity_id=rec.id,
            metadata={
                "recommendation_reference": rec.reference,
                "recommendation_title": rec.title,
                "investigation_reference": inv.reference,
                "investigation_version": rec.investigation_version,
                "previous_status": previous_status.value,
                "new_status": new_status.value,
                "reason_summary": safe_reason[:160] if safe_reason else None,
            },
            ip_address=ip_address,
        )
        db.commit()
        invalidate_institution_analytics_cache(inv.institution_id)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Conflicting decision sequence rejected by database transaction.",
        ) from exc

    return get_approval_detail(
        db,
        recommendation_id=rec.id,
        institution_scope=institution_scope,
    )
