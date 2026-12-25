"""Privacy notice, consent management, data export, erasure, retention, and grievance routes."""

import json

from fastapi import APIRouter, Depends, Query, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from app.api.deps import (
    bearer_scheme,
    get_current_user,
    get_institution_scope,
    require_non_demo,
    require_roles,
)
from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import rate_limit
from app.models import GrievanceStatus, User, UserRole
from app.schemas.privacy import (
    AdminPrivacyGrievanceItem,
    ConsentActionResponse,
    ConsentUpdateRequest,
    ErasureRequest,
    ErasureResponse,
    GrievanceReviewRequest,
    GrievanceSubmitResponse,
    PaginatedAdminGrievancesResponse,
    PrivacyGrievanceCreateRequest,
    PrivacyGrievanceItem,
    PrivacyOverviewResponse,
    PrivacyPolicyResponse,
    RetentionRunRequest,
    RetentionRunResponse,
    WithdrawConsentRequest,
)
from app.services import privacy_service, retention_service

router = APIRouter(prefix="/privacy", tags=["privacy"])
admin_router = APIRouter(prefix="/admin/privacy", tags=["admin-privacy"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


def _clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(
        key="refresh_token",
        path="/api/auth",
        httponly=True,
        samesite="lax",
        secure=settings.COOKIE_SECURE,
    )
    response.delete_cookie(
        key="demo_session",
        path="/api",
        httponly=True,
        samesite="lax",
        secure=settings.COOKIE_SECURE,
    )


def _optional_authenticated_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User | None:
    if credentials is None:
        return None
    try:
        return get_current_user(credentials=credentials, db=db)
    except Exception:
        return None


@router.get("/policy", response_model=PrivacyPolicyResponse)
def get_privacy_policy() -> PrivacyPolicyResponse:
    """Return public DPDP privacy notice disclosures, retention schedule, and grievance contact."""
    return privacy_service.get_privacy_policy_info()


@router.get("/me", response_model=PrivacyOverviewResponse)
def get_my_privacy_state(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PrivacyOverviewResponse:
    """Return caller's consent statuses, ledger entries, retention rules, and grievance contact."""
    return privacy_service.get_user_privacy_overview(db, user=current_user)


@router.patch("/consents", response_model=ConsentActionResponse)
def update_my_consents(
    payload: ConsentUpdateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ConsentActionResponse:
    """Update optional consents cleanly while protecting minor accounts."""
    return privacy_service.update_user_consents(
        db,
        user=current_user,
        payload=payload,
        ip_address=_client_ip(request),
    )


@router.post("/withdraw-consent", response_model=ConsentActionResponse)
def withdraw_my_consent(
    payload: WithdrawConsentRequest,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ConsentActionResponse:
    """Support withdrawal of optional consents or full consent withdrawal."""
    result = privacy_service.withdraw_user_consent(
        db,
        user=current_user,
        payload=payload,
        ip_address=_client_ip(request),
    )
    if result.revoked_session:
        _clear_auth_cookies(response)
    return result


@router.get("/export")
def export_my_personal_data(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Export all personal data held for the authenticated caller as downloadable JSON."""
    payload = privacy_service.export_user_personal_data(
        db,
        user=current_user,
        ip_address=_client_ip(request),
    )
    body = json.dumps(payload.model_dump(mode="json"), indent=2)
    return Response(
        content=body,
        media_type="application/json; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="campusguard-my-data.json"',
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("/erasure", response_model=ErasureResponse)
def erase_my_personal_data(
    payload: ErasureRequest,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ErasureResponse:
    """Permanently erase or anonymize caller's personal data and terminate active sessions."""
    result = privacy_service.erase_user_account_and_data(
        db,
        user=current_user,
        payload=payload,
        ip_address=_client_ip(request),
    )
    _clear_auth_cookies(response)
    return result


@router.post(
    "/grievances",
    response_model=GrievanceSubmitResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("privacy:grievance", max_requests=10, window_seconds=3600))],
)
def submit_grievance(
    payload: PrivacyGrievanceCreateRequest,
    request: Request,
    caller: User | None = Depends(_optional_authenticated_user),
    db: Session = Depends(get_db),
) -> GrievanceSubmitResponse:
    """Accept a Data Principal grievance or privacy rights request cleanly."""
    return privacy_service.submit_privacy_grievance(
        db,
        payload=payload,
        caller=caller,
        ip_address=_client_ip(request),
    )


@router.get("/grievances/mine", response_model=list[PrivacyGrievanceItem])
def list_my_privacy_grievances(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[PrivacyGrievanceItem]:
    """Return privacy grievances filed by the authenticated user."""
    return privacy_service.list_my_grievances(db, user=current_user)


@admin_router.get("/grievances", response_model=PaginatedAdminGrievancesResponse)
def list_scoped_privacy_grievances(
    status_filter: GrievanceStatus | None = Query(default=None, alias="status"),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _actor: User = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    _non_demo: User = Depends(require_non_demo),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> PaginatedAdminGrievancesResponse:
    """List privacy grievances strictly scoped to caller's institution (all for super_admin)."""
    return privacy_service.list_admin_grievances(
        db,
        institution_scope=institution_scope,
        status_filter=status_filter,
        limit=limit,
        offset=offset,
    )


@admin_router.patch("/grievances/{grievance_id}", response_model=AdminPrivacyGrievanceItem)
def review_scoped_privacy_grievance(
    grievance_id: str,
    payload: GrievanceReviewRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    _non_demo: User = Depends(require_non_demo),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> AdminPrivacyGrievanceItem:
    """Update status/resolution for an institution-scoped privacy grievance."""
    return privacy_service.review_admin_grievance(
        db,
        grievance_id=grievance_id,
        actor=actor,
        institution_scope=institution_scope,
        payload=payload,
        ip_address=_client_ip(request),
    )


@admin_router.post("/retention/apply", response_model=RetentionRunResponse)
def run_retention_policy_enforcement(
    payload: RetentionRunRequest,
    request: Request,
    actor: User = Depends(require_roles(UserRole.SUPER_ADMIN)),
    _non_demo: User = Depends(require_non_demo),
    db: Session = Depends(get_db),
) -> RetentionRunResponse:
    """Preview or enforce documented retention windows (super_admin only)."""
    summary = retention_service.apply_retention_policies(
        db,
        dry_run=payload.dry_run,
        actor_user_id=actor.id,
        ip_address=_client_ip(request),
    )
    return RetentionRunResponse(
        dry_run=summary.dry_run,
        applied_at=summary.applied_at,
        counts={
            "expired_verification_tokens": summary.expired_verification_tokens,
            "expired_password_reset_tokens": summary.expired_password_reset_tokens,
            "expired_refresh_tokens": summary.expired_refresh_tokens,
            "aged_login_history": summary.aged_login_history,
            "aged_scan_results": summary.aged_scan_results,
            "aged_read_notifications": summary.aged_read_notifications,
            "aged_awareness_attempts": summary.aged_awareness_attempts,
            "expired_demo_workspaces": summary.expired_demo_workspaces,
        },
    )
