"""Reusable FastAPI authentication, RBAC, and institution-scoping dependencies."""

from collections.abc import Callable
from typing import TypeVar

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.security import decode_access_token
from app.models import AccountStatus, DemoWorkspace, User, UserRole
from app.services.common import ensure_utc, utc_now

RecordT = TypeVar("RecordT")

bearer_scheme = HTTPBearer(auto_error=False)


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    """Validate Bearer JWT and reload the active user from the database."""
    auth_error = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Not authenticated.",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise auth_error

    payload = decode_access_token(credentials.credentials)
    user_id = payload["sub"]

    # Always re-fetch role, status, and institution_id from the DB rather than
    # trusting token claims alone.
    user = db.get(User, user_id)
    if user is None:
        raise auth_error
    if (
        not user.email_verified
        or user.status != AccountStatus.ACTIVE
        or user.erased_at is not None
        or user.consent_withdrawn_at is not None
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account is inactive or suspended.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if user.is_demo:
        if not settings.DEMO_MODE_ENABLED:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Live demo mode is currently disabled.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        workspace = db.scalar(
            select(DemoWorkspace).where(
                DemoWorkspace.institution_id == user.institution_id
            )
        )
        now = utc_now()
        if (
            workspace is None
            or not workspace.is_active
            or ensure_utc(workspace.expires_at) <= now
        ):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Demo session has expired or ended.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        if (
            payload.get("demo") is not True
            or payload.get("dver") != workspace.session_version
            or user.role != workspace.current_role
            or user.id != workspace.user_id_for_role(workspace.current_role)
        ):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Previous demo role session has been invalidated.",
                headers={"WWW-Authenticate": "Bearer"},
            )
    return user


def require_non_demo(current_user: User = Depends(get_current_user)) -> User:
    """Reject demo identities from real user governance, invitations, or platform admin."""
    if current_user.is_demo:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This administrative action is restricted in the live demo environment.",
        )
    return current_user


def require_roles(*allowed_roles: UserRole) -> Callable[[User], User]:
    """Return a dependency that restricts access to the specified database roles."""

    def _dependency(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions.",
            )
        return current_user

    return _dependency


def get_institution_scope(
    current_user: User = Depends(get_current_user),
) -> str | None:
    """Return institution_id scope for queries; only super_admin may be unscoped."""
    if current_user.role == UserRole.SUPER_ADMIN:
        return None
    if current_user.institution_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is missing an institution assignment.",
        )
    return current_user.institution_id


def require_institution_record(
    record: RecordT | None,
    institution_scope: str | None,
    *,
    detail: str = "Resource not found.",
) -> RecordT:
    """Return record if it belongs to the caller's institution; otherwise raise 404.

    Raising 404 instead of 403 prevents cross-institution resource enumeration.
    """
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=detail)
    if institution_scope is not None:
        record_institution_id = getattr(record, "institution_id", None)
        if record_institution_id != institution_scope:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=detail)
    return record
