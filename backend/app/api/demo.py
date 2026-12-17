"""API routes for the Interactive Judge Demo Environment."""

from fastapi import APIRouter, Depends, Header, Request, Response
from sqlalchemy.orm import Session

from app.api.auth import REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH
from app.api.deps import get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.models import User
from app.schemas.demo import (
    DemoConfigResponse,
    DemoDepartmentItem,
    DemoExitResponse,
    DemoResetRequest,
    DemoStartRequest,
    DemoStartResponse,
    DemoSwitchRoleRequest,
    DemoWorkspaceSessionInfo,
)
from app.services import demo_service

router = APIRouter(prefix="/demo", tags=["demo"])

DEMO_SESSION_COOKIE_NAME = "demo_session"
DEMO_SESSION_COOKIE_PATH = "/api"


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


def _set_demo_cookies(
    response: Response,
    *,
    raw_demo_cookie: str,
    raw_refresh_token: str,
) -> None:
    response.set_cookie(
        key=DEMO_SESSION_COOKIE_NAME,
        value=raw_demo_cookie,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
        path=DEMO_SESSION_COOKIE_PATH,
        max_age=settings.DEMO_SESSION_TTL_MINUTES * 60,
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=raw_refresh_token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
        path=REFRESH_COOKIE_PATH,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
    )


def _set_refresh_only_cookie(response: Response, raw_refresh_token: str) -> None:
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=raw_refresh_token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
        path=REFRESH_COOKIE_PATH,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
    )


def _clear_demo_cookies(response: Response) -> None:
    response.delete_cookie(
        key=DEMO_SESSION_COOKIE_NAME,
        path=DEMO_SESSION_COOKIE_PATH,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
    )
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path=REFRESH_COOKIE_PATH,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
    )


@router.get("/config", response_model=DemoConfigResponse)
def get_demo_config() -> DemoConfigResponse:
    """Return whether demo mode is enabled plus safe display configuration."""
    return demo_service.get_demo_config()


@router.post("/start", response_model=DemoStartResponse)
def start_demo(
    payload: DemoStartRequest,
    request: Request,
    response: Response,
    x_idempotency_key: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> DemoStartResponse:
    """Provision or resume a judge's isolated synthetic demo workspace."""
    effective_payload = payload
    if payload.idempotency_key is None and x_idempotency_key:
        effective_payload = DemoStartRequest(
            role=payload.role,
            idempotency_key=x_idempotency_key.strip()[:64] or None,
        )

    raw_demo_cookie = request.cookies.get(DEMO_SESSION_COOKIE_NAME)
    result, active_demo_cookie, raw_refresh = demo_service.start_demo_session(
        db,
        payload=effective_payload,
        raw_demo_cookie=raw_demo_cookie,
        ip_address=_client_ip(request),
    )
    _set_demo_cookies(
        response,
        raw_demo_cookie=active_demo_cookie,
        raw_refresh_token=raw_refresh,
    )
    return result


@router.post("/switch-role", response_model=DemoStartResponse)
def switch_role(
    payload: DemoSwitchRoleRequest,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DemoStartResponse:
    """Switch active demo role inside the current workspace and revoke prior tokens."""
    raw_demo_cookie = request.cookies.get(DEMO_SESSION_COOKIE_NAME)
    result, raw_refresh = demo_service.switch_demo_role(
        db,
        current_user=current_user,
        raw_demo_cookie=raw_demo_cookie,
        payload=payload,
        ip_address=_client_ip(request),
    )
    _set_refresh_only_cookie(response, raw_refresh)
    return result


@router.get("/session", response_model=DemoWorkspaceSessionInfo)
def get_demo_session(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DemoWorkspaceSessionInfo:
    """Return active demo workspace session status and TTL remaining."""
    raw_demo_cookie = request.cookies.get(DEMO_SESSION_COOKIE_NAME)
    return demo_service.get_demo_session(
        db,
        current_user=current_user,
        raw_demo_cookie=raw_demo_cookie,
    )


@router.get("/departments", response_model=list[DemoDepartmentItem])
def get_demo_departments(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DemoDepartmentItem]:
    """List departments scoped strictly to the judge's isolated demo workspace."""
    raw_demo_cookie = request.cookies.get(DEMO_SESSION_COOKIE_NAME)
    return demo_service.get_demo_departments(
        db,
        current_user=current_user,
        raw_demo_cookie=raw_demo_cookie,
    )


@router.post("/reset", response_model=DemoStartResponse)
def reset_demo(
    _payload: DemoResetRequest,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DemoStartResponse:
    """Reset the judge's current isolated demo workspace to initial synthetic data."""
    raw_demo_cookie = request.cookies.get(DEMO_SESSION_COOKIE_NAME)
    result, raw_refresh = demo_service.reset_demo_workspace(
        db,
        current_user=current_user,
        raw_demo_cookie=raw_demo_cookie,
        ip_address=_client_ip(request),
    )
    _set_refresh_only_cookie(response, raw_refresh)
    return result


@router.post("/exit", response_model=DemoExitResponse)
def exit_demo(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DemoExitResponse:
    """Revoke all tokens for the current demo workspace and clear session cookies."""
    raw_demo_cookie = request.cookies.get(DEMO_SESSION_COOKIE_NAME)
    result = demo_service.exit_demo_session(
        db,
        current_user=current_user,
        raw_demo_cookie=raw_demo_cookie,
        ip_address=_client_ip(request),
    )
    _clear_demo_cookies(response)
    return result
