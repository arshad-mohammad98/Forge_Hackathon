"""Administrator-only API routes for Module M5 AI Security Analyst & Approval Queue."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_institution_scope, require_roles
from app.core.database import get_db
from app.models import (
    ApprovalDecisionAction,
    InvestigationPriority,
    InvestigationReviewStatus,
    InvestigationSourceType,
    User,
    UserRole,
)
from app.schemas.investigation import (
    ApprovalDecisionRequest,
    ApprovalDetailResponse,
    InvestigationCreateRequest,
    InvestigationDetailResponse,
    InvestigationRegenerateRequest,
    PaginatedApprovalsResponse,
    PaginatedInvestigationsResponse,
    RecommendationItem,
    SubmitRecommendationsRequest,
)
from app.services import ai_analyst_service, approval_service

router = APIRouter(prefix="/admin", tags=["admin-investigations"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.post(
    "/investigations",
    response_model=InvestigationDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_investigation(
    payload: InvestigationCreateRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> InvestigationDetailResponse:
    """Generate a structured investigation brief from incident(s) or an M4 campaign."""
    return ai_analyst_service.create_investigation(
        db,
        actor=actor,
        institution_scope=institution_scope,
        payload=payload,
        ip_address=_client_ip(request),
    )


@router.get("/investigations", response_model=PaginatedInvestigationsResponse)
def list_investigations(
    priority: InvestigationPriority | None = Query(default=None),
    review_status: InvestigationReviewStatus | None = Query(default=None),
    source_type: InvestigationSourceType | None = Query(default=None),
    search: str | None = Query(default=None, max_length=160),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> PaginatedInvestigationsResponse:
    """List paginated institution-scoped investigations with summary metrics."""
    assert institution_scope is not None
    return ai_analyst_service.list_investigations(
        db,
        institution_id=institution_scope,
        priority=priority,
        review_status=review_status,
        source_type=source_type,
        search=search,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/investigations/{investigation_id}",
    response_model=InvestigationDetailResponse,
)
def get_investigation_detail(
    investigation_id: str,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> InvestigationDetailResponse:
    """Return full structured investigation brief, evidence breakdown, and action proposals."""
    return ai_analyst_service.get_investigation_detail(
        db,
        investigation_id=investigation_id,
        actor=actor,
        institution_scope=institution_scope,
    )


@router.post(
    "/investigations/{investigation_id}/regenerate",
    response_model=InvestigationDetailResponse,
)
def regenerate_investigation(
    investigation_id: str,
    request: Request,
    payload: InvestigationRegenerateRequest | None = None,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> InvestigationDetailResponse:
    """Regenerate an investigation cleanly on fresh evidence while preserving prior versions."""
    return ai_analyst_service.regenerate_investigation(
        db,
        investigation_id=investigation_id,
        actor=actor,
        institution_scope=institution_scope,
        payload=payload or InvestigationRegenerateRequest(),
        ip_address=_client_ip(request),
    )


@router.post(
    "/investigations/{investigation_id}/recommendations/submit",
    response_model=list[RecommendationItem],
)
def submit_recommendations(
    investigation_id: str,
    payload: SubmitRecommendationsRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> list[RecommendationItem]:
    """Submit reviewed defensive action proposals into the human approval queue."""
    return approval_service.submit_recommendations_for_approval(
        db,
        investigation_id=investigation_id,
        actor=actor,
        institution_scope=institution_scope,
        payload=payload,
        ip_address=_client_ip(request),
    )


@router.get("/approvals", response_model=PaginatedApprovalsResponse)
def list_approvals(
    status_tab: Literal[
        "pending", "approved", "rejected", "revision_requested", "all"
    ] = Query(default="pending", alias="status"),
    priority: InvestigationPriority | None = Query(default=None),
    search: str | None = Query(default=None, max_length=160),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> PaginatedApprovalsResponse:
    """List submitted response recommendations queued for administrator decision."""
    assert institution_scope is not None
    return approval_service.list_approval_queue(
        db,
        institution_id=institution_scope,
        status_tab=status_tab,
        priority=priority,
        search=search,
        limit=limit,
        offset=offset,
    )


@router.get("/approvals/{recommendation_id}", response_model=ApprovalDetailResponse)
def get_approval_detail(
    recommendation_id: str,
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> ApprovalDetailResponse:
    """Return full context and review history for a queued recommendation."""
    return approval_service.get_approval_detail(
        db,
        recommendation_id=recommendation_id,
        institution_scope=institution_scope,
    )


@router.post(
    "/approvals/{recommendation_id}/approve",
    response_model=ApprovalDetailResponse,
)
def approve_recommendation(
    recommendation_id: str,
    payload: ApprovalDecisionRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> ApprovalDetailResponse:
    """Record explicit administrator approval authorization (advisory only)."""
    return approval_service.decide_recommendation(
        db,
        recommendation_id=recommendation_id,
        action=ApprovalDecisionAction.APPROVE,
        actor=actor,
        institution_scope=institution_scope,
        payload=payload,
        ip_address=_client_ip(request),
    )


@router.post(
    "/approvals/{recommendation_id}/reject",
    response_model=ApprovalDetailResponse,
)
def reject_recommendation(
    recommendation_id: str,
    payload: ApprovalDecisionRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> ApprovalDetailResponse:
    """Reject a proposed recommendation with a required reason."""
    return approval_service.decide_recommendation(
        db,
        recommendation_id=recommendation_id,
        action=ApprovalDecisionAction.REJECT,
        actor=actor,
        institution_scope=institution_scope,
        payload=payload,
        ip_address=_client_ip(request),
    )


@router.post(
    "/approvals/{recommendation_id}/request-revision",
    response_model=ApprovalDetailResponse,
)
def request_recommendation_revision(
    recommendation_id: str,
    payload: ApprovalDecisionRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> ApprovalDetailResponse:
    """Return a proposed recommendation for revision with required reviewer feedback."""
    return approval_service.decide_recommendation(
        db,
        recommendation_id=recommendation_id,
        action=ApprovalDecisionAction.REQUEST_REVISION,
        actor=actor,
        institution_scope=institution_scope,
        payload=payload,
        ip_address=_client_ip(request),
    )
