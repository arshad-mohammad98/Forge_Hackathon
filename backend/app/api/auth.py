"""Authentication registration, verification, login, refresh, logout, and profile routes."""

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    Query,
    Request,
    Response,
    status,
)
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import rate_limit
from app.models import LoginHistory, User
from app.schemas.auth import (
    AdminRegister,
    ChangePasswordRequest,
    EvaluationConfigResponse,
    EvaluationRegister,
    FacultyRegister,
    ForgotPasswordRequest,
    LoginHistoryItem,
    LoginRequest,
    LoginResponse,
    MessageResponse,
    RegisterResponse,
    ResendVerificationRequest,
    ResetPasswordRequest,
    StudentRegister,
    UserSummary,
    VerificationDeliveryStatusResponse,
    VerifyEmailRequest,
    VerifyEmailResponse,
)
from app.services import auth_service
from app.services.email_service import EmailService, get_email_service

router = APIRouter(prefix="/auth", tags=["auth"])

REFRESH_COOKIE_NAME = "refresh_token"
REFRESH_COOKIE_PATH = "/api/auth"


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


def _user_agent(request: Request) -> str | None:
    return request.headers.get("user-agent")


def _set_refresh_cookie(response: Response, raw_refresh_token: str) -> None:
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=raw_refresh_token,
        httponly=True,
        samesite="lax",
        secure=settings.COOKIE_SECURE,
        path=REFRESH_COOKIE_PATH,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path=REFRESH_COOKIE_PATH,
        httponly=True,
        samesite="lax",
        secure=settings.COOKIE_SECURE,
    )


def _clear_demo_session_cookie(response: Response) -> None:
    response.delete_cookie(
        key="demo_session",
        path="/api",
        httponly=True,
        samesite="lax",
        secure=settings.COOKIE_SECURE,
    )


@router.post(
    "/register/student",
    response_model=RegisterResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("auth:register", max_requests=10, window_seconds=60))],
)
def register_student(
    payload: StudentRegister,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    email_service: EmailService = Depends(get_email_service),
) -> RegisterResponse:
    """Register a student account and trigger email verification."""
    return auth_service.register_student(
        db,
        payload,
        email_service,
        _client_ip(request),
        background_tasks=background_tasks,
    )


@router.post(
    "/register/faculty",
    response_model=RegisterResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("auth:register", max_requests=10, window_seconds=60))],
)
def register_faculty(
    payload: FacultyRegister,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    email_service: EmailService = Depends(get_email_service),
) -> RegisterResponse:
    """Register a faculty account and trigger email verification."""
    return auth_service.register_faculty(
        db,
        payload,
        email_service,
        _client_ip(request),
        background_tasks=background_tasks,
    )


@router.post(
    "/register/admin",
    response_model=RegisterResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("auth:register", max_requests=10, window_seconds=60))],
)
def register_admin(
    payload: AdminRegister,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    email_service: EmailService = Depends(get_email_service),
) -> RegisterResponse:
    """Register an invitation-only institution administrator account."""
    return auth_service.register_admin(
        db,
        payload,
        email_service,
        _client_ip(request),
        background_tasks=background_tasks,
    )


@router.get("/evaluation/config", response_model=EvaluationConfigResponse)
def evaluation_config(db: Session = Depends(get_db)) -> EvaluationConfigResponse:
    """Return whether personal-email evaluation signup is enabled and its departments."""
    return auth_service.get_evaluation_config(db)


@router.post(
    "/register/evaluation",
    response_model=RegisterResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("auth:register", max_requests=10, window_seconds=60))],
)
def register_evaluation(
    payload: EvaluationRegister,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    email_service: EmailService = Depends(get_email_service),
) -> RegisterResponse:
    """Register a personal-email student account for the seeded evaluation institution."""
    return auth_service.register_evaluation_student(
        db,
        payload,
        email_service,
        _client_ip(request),
        background_tasks=background_tasks,
    )


@router.get(
    "/verification-status/{tracking_id}",
    response_model=VerificationDeliveryStatusResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(rate_limit("auth:delivery-status", max_requests=60, window_seconds=60))],
)
def verification_delivery_status(
    tracking_id: str,
) -> VerificationDeliveryStatusResponse:
    """Return non-PII email dispatch status (queued/sent/failed) for a recent registration."""
    return auth_service.get_verification_delivery_status(tracking_id)


@router.post(
    "/verify-email",
    response_model=VerifyEmailResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(rate_limit("auth:verify", max_requests=10, window_seconds=60))],
)
def verify_email(
    payload: VerifyEmailRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> VerifyEmailResponse:
    """Verify an email address using a single-use token."""
    return auth_service.verify_email(db, payload.token, _client_ip(request))


@router.post(
    "/resend-verification",
    response_model=MessageResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(rate_limit("auth:resend", max_requests=10, window_seconds=60))],
)
def resend_verification(
    payload: ResendVerificationRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    email_service: EmailService = Depends(get_email_service),
) -> MessageResponse:
    """Resend email verification instructions without enumerating accounts."""
    return auth_service.resend_verification(
        db,
        payload.email,
        email_service,
        background_tasks=background_tasks,
        ip_address=_client_ip(request),
    )


@router.post(
    "/forgot-password",
    response_model=MessageResponse,
    status_code=status.HTTP_200_OK,
)
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    email_service: EmailService = Depends(get_email_service),
) -> MessageResponse:
    """Initiate a single-use password reset link without account enumeration."""
    return auth_service.request_password_reset(
        db,
        payload,
        email_service,
        _client_ip(request),
        background_tasks=background_tasks,
    )


@router.post(
    "/reset-password",
    response_model=MessageResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(rate_limit("auth:reset", max_requests=10, window_seconds=900))],
)
def reset_password_route(
    payload: ResetPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> MessageResponse:
    """Reset password via single-use token and revoke all existing refresh sessions."""
    return auth_service.reset_password(db, payload, _client_ip(request))


@router.post(
    "/login",
    response_model=LoginResponse,
    status_code=status.HTTP_200_OK,
)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> LoginResponse:
    """Authenticate a user, issue an access token, and set an httpOnly refresh cookie."""
    login_response, raw_refresh = auth_service.login_user(
        db,
        payload,
        _client_ip(request),
        _user_agent(request),
        background_tasks=background_tasks,
    )
    _clear_demo_session_cookie(response)
    _set_refresh_cookie(response, raw_refresh)
    return login_response


@router.post(
    "/refresh",
    response_model=LoginResponse,
    status_code=status.HTTP_200_OK,
)
def refresh(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> LoginResponse:
    """Rotate refresh cookie and issue a fresh access token."""
    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME)
    login_response, new_raw_refresh = auth_service.refresh_session(
        db,
        raw_refresh,
        _client_ip(request),
    )
    _set_refresh_cookie(response, new_raw_refresh)
    return login_response


@router.post(
    "/logout",
    response_model=MessageResponse,
    status_code=status.HTTP_200_OK,
)
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> MessageResponse:
    """Revoke current refresh token and clear the refresh cookie."""
    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME)
    result = auth_service.logout_session(db, raw_refresh, _client_ip(request))
    _clear_refresh_cookie(response)
    _clear_demo_session_cookie(response)
    return result


@router.get("/me", response_model=UserSummary)
def get_me(current_user: User = Depends(get_current_user)) -> User:
    """Return the authenticated user's profile summary."""
    return current_user


@router.post(
    "/change-password",
    response_model=MessageResponse,
    status_code=status.HTTP_200_OK,
)
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MessageResponse:
    """Change the current user's password and revoke all active refresh sessions."""
    result = auth_service.change_password(
        db,
        current_user,
        payload,
        _client_ip(request),
    )
    _clear_refresh_cookie(response)
    return result


@router.get("/login-history", response_model=list[LoginHistoryItem])
def list_login_history(
    limit: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[LoginHistory]:
    """Return the authenticated user's recent login attempts."""
    return auth_service.get_user_login_history(db, current_user.id, limit=limit)
