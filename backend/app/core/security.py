"""Password and token hashing helpers.

No JWT utilities are defined in this module yet (added in P1 auth routes).
"""

import hashlib

from passlib.context import CryptContext

_pwd_context = CryptContext(schemes=["argon2", "bcrypt"], deprecated="auto")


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
