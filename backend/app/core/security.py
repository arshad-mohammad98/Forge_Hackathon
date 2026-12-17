"""Password, token hashing, JWT access token, and opaque refresh token helpers."""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import HTTPException, status
from jose import JWTError, jwt
from passlib.context import CryptContext

from app.core.config import PLACEHOLDER_SECRET_KEY, settings

JWT_ALGORITHM = "HS256"

_pwd_context = CryptContext(schemes=["argon2", "bcrypt"], deprecated="auto")
# Ephemeral fallback signing key generated at runtime only for non-production
# dev/test environments when SECRET_KEY is unset; never hardcoded as a static secret.
_DEV_EPHEMERAL_SECRET = secrets.token_urlsafe(48)


def _get_jwt_signing_key() -> str:
    """Resolve JWT signing secret from settings; block unsafe keys in production."""
    configured = settings.SECRET_KEY.strip()
    if settings.ENV.strip().lower() == "production":
        if not configured or configured == PLACEHOLDER_SECRET_KEY:
            raise RuntimeError(
                "SECRET_KEY must be configured with a secure secret in production."
            )
        return configured

    if configured and configured != PLACEHOLDER_SECRET_KEY:
        return configured
    return _DEV_EPHEMERAL_SECRET


def hash_password(plain_password: str) -> str:
    """Hash a plain-text password using Argon2."""
    return _pwd_context.hash(plain_password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a plain-text password against an Argon2 or bcrypt hash."""
    if not plain_password or not password_hash:
        return False
    try:
        return _pwd_context.verify(plain_password, password_hash)
    except ValueError:
        return False


def hash_token(raw_token: str) -> str:
    """Return a deterministic SHA-256 hex digest for tokens and invitation codes."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_refresh_token() -> str:
    """Generate a cryptographically random opaque refresh token (not a JWT)."""
    return secrets.token_urlsafe(48)


def create_access_token(
    *,
    user_id: str,
    role: str,
    institution_id: str | None,
    expires_minutes: int | None = None,
    extra_claims: dict[str, Any] | None = None,
) -> str:
    """Create a signed HS256 JWT access token with sub, role, institution_id, and type."""
    now = datetime.now(timezone.utc)
    ttl_minutes = (
        expires_minutes
        if expires_minutes is not None
        else settings.ACCESS_TOKEN_EXPIRE_MINUTES
    )
    expire_at = now + timedelta(minutes=ttl_minutes)
    payload: dict[str, Any] = {
        "sub": user_id,
        "role": role,
        "institution_id": institution_id,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int(expire_at.timestamp()),
    }
    if extra_claims:
        for key, value in extra_claims.items():
            if key not in {"sub", "role", "institution_id", "type", "iat", "exp"}:
                payload[key] = value
    return jwt.encode(payload, _get_jwt_signing_key(), algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> dict[str, Any]:
    """Decode and validate a JWT access token; raise 401 on invalid or expired tokens."""
    auth_error = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired access token.",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(
            token,
            _get_jwt_signing_key(),
            algorithms=[JWT_ALGORITHM],
        )
    except JWTError as exc:
        raise auth_error from exc

    if payload.get("type") != "access" or not isinstance(payload.get("sub"), str):
        raise auth_error
    return payload
