"""Simple in-memory rate limiters and login brute-force protection.

Production note:
    These process-local sliding-window limiters are a prototype limitation suitable
    only for local development and single-worker testing. Replace with a shared
    Redis-backed store in production.
"""

import threading
import time
from collections import defaultdict, deque
from collections.abc import Callable

from fastapi import HTTPException, Request, status


class InMemoryRateLimiter:
    """Thread-safe sliding-window rate limiter keyed by bucket and identifier."""

    def __init__(self) -> None:
        self._hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def _prune_locked(
        self,
        key: tuple[str, str],
        cutoff: float,
    ) -> deque[float]:
        timestamps = self._hits[key]
        while timestamps and timestamps[0] <= cutoff:
            timestamps.popleft()
        return timestamps

    def check(
        self,
        bucket: str,
        identifier: str,
        max_requests: int,
        window_seconds: int,
        detail: str = "Too many requests. Please try again later.",
    ) -> None:
        """Record a hit and raise HTTP 429 if the window limit is exceeded."""
        now = time.monotonic()
        cutoff = now - window_seconds
        key = (bucket, identifier)

        with self._lock:
            timestamps = self._prune_locked(key, cutoff)
            if len(timestamps) >= max_requests:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=detail,
                )
            timestamps.append(now)

    def ensure_below_limit(
        self,
        bucket: str,
        identifier: str,
        max_failures: int,
        window_seconds: int,
        detail: str,
    ) -> None:
        """Raise HTTP 429 if recorded failures already reached max_failures."""
        cutoff = time.monotonic() - window_seconds
        key = (bucket, identifier)

        with self._lock:
            timestamps = self._prune_locked(key, cutoff)
            if len(timestamps) >= max_failures:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=detail,
                )

    def record_event(self, bucket: str, identifier: str, window_seconds: int) -> None:
        """Record a failure event timestamp without raising."""
        now = time.monotonic()
        cutoff = now - window_seconds
        key = (bucket, identifier)

        with self._lock:
            timestamps = self._prune_locked(key, cutoff)
            timestamps.append(now)

    def clear_key(self, bucket: str, identifier: str) -> None:
        """Clear recorded events for one bucket/identifier key."""
        with self._lock:
            self._hits.pop((bucket, identifier), None)

    def reset(self) -> None:
        """Clear all recorded rate-limit windows (useful for isolated tests)."""
        with self._lock:
            self._hits.clear()


rate_limiter = InMemoryRateLimiter()
login_attempt_limiter = InMemoryRateLimiter()

LOGIN_MAX_FAILURES = 5
LOGIN_WINDOW_SECONDS = 15 * 60


def check_login_not_locked(client_ip: str | None, email: str) -> None:
    """Enforce brute-force lockout (5 failed attempts in 15 min) by IP and email."""
    ip_key = client_ip or "unknown"
    lockout_detail = (
        "Too many failed login attempts. Please wait 15 minutes before trying again."
    )
    login_attempt_limiter.ensure_below_limit(
        "login:ip",
        ip_key,
        LOGIN_MAX_FAILURES,
        LOGIN_WINDOW_SECONDS,
        lockout_detail,
    )
    login_attempt_limiter.ensure_below_limit(
        "login:email",
        email,
        LOGIN_MAX_FAILURES,
        LOGIN_WINDOW_SECONDS,
        lockout_detail,
    )


def record_login_failure(client_ip: str | None, email: str) -> None:
    """Record a failed login attempt against both client IP and normalized email."""
    ip_key = client_ip or "unknown"
    login_attempt_limiter.record_event("login:ip", ip_key, LOGIN_WINDOW_SECONDS)
    login_attempt_limiter.record_event("login:email", email, LOGIN_WINDOW_SECONDS)


def clear_login_failures(email: str) -> None:
    """Clear per-email failed attempt history after successful authentication."""
    login_attempt_limiter.clear_key("login:email", email)


def rate_limit(
    bucket: str,
    max_requests: int = 10,
    window_seconds: int = 60,
) -> Callable[[Request], None]:
    """FastAPI dependency enforcing per-IP request limits for an endpoint bucket."""

    def _dependency(request: Request) -> None:
        client_ip = request.client.host if request.client else "unknown"
        rate_limiter.check(bucket, client_ip, max_requests, window_seconds)

    return _dependency


def check_user_rate_limit(
    bucket: str,
    user_id: str,
    *,
    max_requests: int,
    window_seconds: int,
) -> None:
    """Enforce per-user request limits for authenticated endpoints."""
    rate_limiter.check(bucket, user_id, max_requests, window_seconds)
