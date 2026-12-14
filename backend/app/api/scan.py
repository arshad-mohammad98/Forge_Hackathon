"""Authenticated threat scan API routes and admin model transparency endpoint."""

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.database import get_db
from app.core.rate_limit import check_user_rate_limit
from app.models import User, UserRole
from app.schemas.scan import (
    ModelInfoResponse,
    PaginatedScanHistoryResponse,
    ScanRequest,
    ScanResultResponse,
)
from app.services import scan_service

router = APIRouter(prefix="/scan", tags=["scan"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.post("", response_model=ScanResultResponse)
def scan_submission(
    payload: ScanRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ScanResultResponse:
    """Analyze a suspicious URL and/or message (rate limited 20/hour/user)."""
    check_user_rate_limit(
        "scan:submit",
        current_user.id,
        max_requests=20,
        window_seconds=3600,
    )
    return scan_service.run_user_scan(
        db,
        user=current_user,
        payload=payload,
        ip_address=_client_ip(request),
    )


@router.get("/history", response_model=PaginatedScanHistoryResponse)
def get_scan_history(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PaginatedScanHistoryResponse:
    """Return paginated scan history belonging strictly to the current user."""
    return scan_service.list_user_scan_history(
        db,
        user=current_user,
        limit=limit,
        offset=offset,
    )


@router.get("/model-info", response_model=ModelInfoResponse)
def get_scan_model_info(
    _admin: User = Depends(require_roles(UserRole.ADMIN)),
) -> ModelInfoResponse:
    """Return active ML metrics, feature set, and removed dataset-bias features (admin only)."""
    return scan_service.get_model_info()
