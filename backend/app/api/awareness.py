"""Module M9 Cybersecurity Awareness Centre & Admin Analytics API routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.api.deps import get_institution_scope, require_roles
from app.core.database import get_db
from app.models import User, UserRole
from app.schemas.awareness import (
    AdminAwarenessAnalyticsResponse,
    AwarenessModuleDetailResponse,
    AwarenessOverviewResponse,
    AwarenessPreferencesResponse,
    AwarenessPreferencesUpdateRequest,
    LessonCompleteResponse,
    QuizSubmitRequest,
    QuizSubmitResponse,
)
from app.services import awareness_service

router = APIRouter(prefix="/awareness", tags=["awareness"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.get("/overview", response_model=AwarenessOverviewResponse)
def get_awareness_overview(
    actor: User = Depends(require_roles(UserRole.STUDENT, UserRole.FACULTY, UserRole.ADMIN)),
    _institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> AwarenessOverviewResponse:
    """Return personalized awareness dashboard overview for the current learner."""
    return awareness_service.get_awareness_overview(db, user=actor)


@router.get("/modules/{slug}", response_model=AwarenessModuleDetailResponse)
def get_awareness_module_detail(
    slug: str,
    actor: User = Depends(require_roles(UserRole.STUDENT, UserRole.FACULTY, UserRole.ADMIN)),
    _institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> AwarenessModuleDetailResponse:
    """Return lesson material and sanitized quiz questions (without answer keys)."""
    return awareness_service.get_module_detail(db, user=actor, slug=slug)


@router.post("/modules/{slug}/complete-lesson", response_model=LessonCompleteResponse)
def complete_awareness_lesson(
    slug: str,
    request: Request,
    actor: User = Depends(require_roles(UserRole.STUDENT, UserRole.FACULTY, UserRole.ADMIN)),
    _institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> LessonCompleteResponse:
    """Record lesson completion idempotently and unlock earned milestones."""
    return awareness_service.complete_module_lesson(
        db,
        user=actor,
        slug=slug,
        ip_address=_client_ip(request),
    )


@router.post("/modules/{slug}/submit-quiz", response_model=QuizSubmitResponse)
def submit_awareness_quiz(
    slug: str,
    payload: QuizSubmitRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.STUDENT, UserRole.FACULTY, UserRole.ADMIN)),
    _institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> QuizSubmitResponse:
    """Grade module quiz server-side with duplicate-submission protection."""
    return awareness_service.submit_module_quiz(
        db,
        user=actor,
        slug=slug,
        payload=payload,
        ip_address=_client_ip(request),
    )


@router.put("/preferences", response_model=AwarenessPreferencesResponse)
def update_awareness_preferences(
    payload: AwarenessPreferencesUpdateRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.STUDENT, UserRole.FACULTY, UserRole.ADMIN)),
    _institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> AwarenessPreferencesResponse:
    """Persist learner-selected awareness interest topics cleanly when privacy consent permits."""
    return awareness_service.update_learner_preferences(
        db,
        user=actor,
        selected_topics=payload.selected_topics,
        ip_address=_client_ip(request),
    )


@router.get("/admin/analytics", response_model=AdminAwarenessAnalyticsResponse)
def get_admin_awareness_analytics(
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> AdminAwarenessAnalyticsResponse:
    """Return privacy-preserving institution aggregate awareness analytics (admins only)."""
    assert institution_scope is not None
    return awareness_service.get_admin_awareness_analytics(
        db,
        institution_id=institution_scope,
    )
