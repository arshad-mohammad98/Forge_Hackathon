"""Admin-only, institution-scoped login anomaly detection and review API routes."""

from datetime import datetime

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.api.deps import get_institution_scope, require_roles
from app.core.database import get_db
from app.models import AnomalyStatus, User, UserRole
from app.schemas.security import (
    LoginAnomalyItem,
    LoginAnomalyReviewRequest,
    LoginAnomalyScanResponse,
    LoginAnomalySummaryResponse,
    PaginatedLoginAnomaliesResponse,
)
from app.services import login_anomaly_service

router = APIRouter(
    prefix="/admin/security/login-anomalies",
    tags=["admin-security"],
)


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.get("", response_model=PaginatedLoginAnomaliesResponse)
def list_login_anomalies(
    status_filter: AnomalyStatus | None = Query(default=None, alias="status"),
    min_score: int | None = Query(default=None, ge=0, le=100),
    date_from: datetime | None = Query(default=None),
    date_to: datetime | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> PaginatedLoginAnomaliesResponse:
    """List login anomalies strictly scoped to the admin's institution."""
    assert institution_scope is not None
    return login_anomaly_service.list_login_anomalies(
        db,
        institution_id=institution_scope,
        status_filter=status_filter,
        min_score=min_score,
        date_from=date_from,
        date_to=date_to,
        limit=limit,
        offset=offset,
    )


@router.get("/summary", response_model=LoginAnomalySummaryResponse)
def get_login_anomaly_summary(
    days: int = Query(default=30, ge=1, le=180),
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> LoginAnomalySummaryResponse:
    """Return login anomaly counts by status and signal over the last N days."""
    assert institution_scope is not None
    return login_anomaly_service.get_login_anomaly_summary(
        db,
        institution_id=institution_scope,
        days=days,
    )


@router.post("/scan", response_model=LoginAnomalyScanResponse)
def scan_login_anomalies(
    request: Request,
    lookback_days: int = Query(default=30, ge=1, le=180),
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> LoginAnomalyScanResponse:
    """Run batch login anomaly scan (rules + Isolation Forest) for this institution."""
    assert institution_scope is not None
    return login_anomaly_service.run_batch_login_anomaly_scan(
        db,
        institution_id=institution_scope,
        actor=actor,
        lookback_days=lookback_days,
        ip_address=_client_ip(request),
    )


@router.post("/{anomaly_id}/review", response_model=LoginAnomalyItem)
def review_login_anomaly(
    anomaly_id: str,
    payload: LoginAnomalyReviewRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> LoginAnomalyItem:
    """Mark an institution login anomaly as reviewed or dismissed with optional note."""
    return login_anomaly_service.review_login_anomaly(
        db,
        anomaly_id=anomaly_id,
        actor=actor,
        institution_scope=institution_scope,
        payload=payload,
        ip_address=_client_ip(request),
    )
