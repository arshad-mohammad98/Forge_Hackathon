"""Reusable FastAPI authentication, RBAC, and institution-scoping dependencies."""

from collections.abc import Callable
from typing import TypeVar

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import decode_access_token
from app.models import AccountStatus, User, UserRole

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
    if not user.email_verified or user.status != AccountStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account is inactive or suspended.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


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
