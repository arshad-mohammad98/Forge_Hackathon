"""Admin user lifecycle, invitation management, and super-admin institution routes."""

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Body,
    Depends,
    Query,
    Request,
    status,
)
from sqlalchemy.orm import Session

from app.api.deps import get_institution_scope, require_non_demo, require_roles
from app.core.database import get_db
from app.models import AccountStatus, Department, Institution, User, UserRole
from app.schemas.admin import (
    AdminInvitationCreate,
    AdminInvitationCreatedResponse,
    AdminInvitationListItem,
    DepartmentsCreate,
    InstitutionCreate,
    InstitutionDetail,
    PaginatedInvitationsResponse,
    PaginatedUsersResponse,
    ReasonRequest,
    UserActionResponse,
)
from app.schemas.institution import DepartmentPublic
from app.services import user_service
from app.services.email_service import EmailService, get_email_service

router = APIRouter(prefix="/admin", tags=["admin"])
superadmin_router = APIRouter(
    prefix="/superadmin",
    tags=["superadmin"],
    dependencies=[
        Depends(require_roles(UserRole.SUPER_ADMIN)),
        Depends(require_non_demo),
    ],
)


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.get("/users/pending", response_model=PaginatedUsersResponse)
def list_pending_users(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    actor: User = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    _non_demo: User = Depends(require_non_demo),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> PaginatedUsersResponse:
    """List pending_approval users visible to the current admin or super_admin."""
    return user_service.list_pending_users(
        db,
        actor=actor,
        institution_scope=institution_scope,
        limit=limit,
        offset=offset,
    )


@router.get("/users", response_model=PaginatedUsersResponse)
def list_users(
    role: UserRole | None = Query(default=None),
    status_filter: AccountStatus | None = Query(default=None, alias="status"),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _actor: User = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> PaginatedUsersResponse:
    """List users for the caller's institution (or all for super_admin)."""
    return user_service.list_users(
        db,
        institution_scope=institution_scope,
        role=role,
        status_filter=status_filter,
        limit=limit,
        offset=offset,
    )


@router.post("/users/{user_id}/approve", response_model=UserActionResponse)
def approve_user(
    user_id: str,
    request: Request,
    background_tasks: BackgroundTasks,
    payload: ReasonRequest | None = Body(default=None),
    actor: User = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    _non_demo: User = Depends(require_non_demo),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
    email_service: EmailService = Depends(get_email_service),
) -> UserActionResponse:
    """Approve a pending_approval user and send notification email."""
    return user_service.review_pending_user(
        db,
        actor=actor,
        institution_scope=institution_scope,
        target_user_id=user_id,
        approve=True,
        reason=payload.reason if payload else None,
        email_service=email_service,
        ip_address=_client_ip(request),
        background_tasks=background_tasks,
    )


@router.post("/users/{user_id}/reject", response_model=UserActionResponse)
def reject_user(
    user_id: str,
    request: Request,
    background_tasks: BackgroundTasks,
    payload: ReasonRequest | None = Body(default=None),
    actor: User = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    _non_demo: User = Depends(require_non_demo),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
    email_service: EmailService = Depends(get_email_service),
) -> UserActionResponse:
    """Reject a pending_approval user and send notification email."""
    return user_service.review_pending_user(
        db,
        actor=actor,
        institution_scope=institution_scope,
        target_user_id=user_id,
        approve=False,
        reason=payload.reason if payload else None,
        email_service=email_service,
        ip_address=_client_ip(request),
        background_tasks=background_tasks,
    )


@router.post("/users/{user_id}/suspend", response_model=UserActionResponse)
def suspend_user(
    user_id: str,
    request: Request,
    payload: ReasonRequest | None = Body(default=None),
    actor: User = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    _non_demo: User = Depends(require_non_demo),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> UserActionResponse:
    """Suspend a user account and revoke all active refresh tokens."""
    return user_service.set_user_suspension(
        db,
        actor=actor,
        institution_scope=institution_scope,
        target_user_id=user_id,
        suspend=True,
        reason=payload.reason if payload else None,
        ip_address=_client_ip(request),
    )


@router.post("/users/{user_id}/reactivate", response_model=UserActionResponse)
def reactivate_user(
    user_id: str,
    request: Request,
    payload: ReasonRequest | None = Body(default=None),
    actor: User = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    _non_demo: User = Depends(require_non_demo),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> UserActionResponse:
    """Reactivate a previously suspended user account."""
    return user_service.set_user_suspension(
        db,
        actor=actor,
        institution_scope=institution_scope,
        target_user_id=user_id,
        suspend=False,
        reason=payload.reason if payload else None,
        ip_address=_client_ip(request),
    )


@router.post(
    "/invitations",
    response_model=AdminInvitationCreatedResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_invitation(
    payload: AdminInvitationCreate,
    request: Request,
    actor: User = Depends(require_roles(UserRole.SUPER_ADMIN)),
    _non_demo: User = Depends(require_non_demo),
    db: Session = Depends(get_db),
) -> AdminInvitationCreatedResponse:
    """Create a single-use admin invitation code (plain code returned once)."""
    return user_service.create_admin_invitation(
        db,
        actor=actor,
        payload=payload,
        ip_address=_client_ip(request),
    )


@router.get("/invitations", response_model=PaginatedInvitationsResponse)
def list_invitations(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _actor: User = Depends(require_roles(UserRole.SUPER_ADMIN)),
    _non_demo: User = Depends(require_non_demo),
    db: Session = Depends(get_db),
) -> PaginatedInvitationsResponse:
    """List admin invitations with computed status (never exposing codes)."""
    return user_service.list_admin_invitations(db, limit=limit, offset=offset)


@router.post(
    "/invitations/{invitation_id}/revoke",
    response_model=AdminInvitationListItem,
)
def revoke_invitation(
    invitation_id: str,
    request: Request,
    payload: ReasonRequest | None = Body(default=None),
    actor: User = Depends(require_roles(UserRole.SUPER_ADMIN)),
    _non_demo: User = Depends(require_non_demo),
    db: Session = Depends(get_db),
) -> AdminInvitationListItem:
    """Revoke an unused admin invitation."""
    return user_service.revoke_admin_invitation(
        db,
        actor=actor,
        invitation_id=invitation_id,
        reason=payload.reason if payload else None,
        ip_address=_client_ip(request),
    )


@superadmin_router.post(
    "/institutions",
    response_model=InstitutionDetail,
    status_code=status.HTTP_201_CREATED,
)
def create_institution(
    payload: InstitutionCreate,
    request: Request,
    actor: User = Depends(require_roles(UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
) -> Institution:
    """Onboard a new educational institution."""
    return user_service.create_institution(
        db,
        actor=actor,
        payload=payload,
        ip_address=_client_ip(request),
    )


@superadmin_router.post(
    "/institutions/{institution_id}/departments",
    response_model=list[DepartmentPublic],
    status_code=status.HTTP_201_CREATED,
)
def add_departments(
    institution_id: str,
    payload: DepartmentsCreate,
    request: Request,
    actor: User = Depends(require_roles(UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
) -> list[Department]:
    """Add departments to an institution."""
    return user_service.add_institution_departments(
        db,
        actor=actor,
        institution_id=institution_id,
        payload=payload,
        ip_address=_client_ip(request),
    )


@superadmin_router.get("/institutions", response_model=list[InstitutionDetail])
def list_institutions(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> list[Institution]:
    """List all institutions for super_admin governance."""
    return user_service.list_all_institutions(db, limit=limit, offset=offset)
