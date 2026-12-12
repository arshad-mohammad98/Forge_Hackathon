"""Simple in-memory per-IP rate limiter for auth endpoints.

Production note:
    This process-local sliding-window limiter is suitable only for local dev and
    single-process testing. Replace with a shared Redis-backed rate limiter
    (e.g., Redis INCR/EXPIRE or sorted-set sliding window) in production.
"""

import threading
import time
from collections import defaultdict, deque
from collections.abc import Callable

from fastapi import HTTPException, Request, status


class InMemoryRateLimiter:
    """Thread-safe sliding-window rate limiter keyed by bucket and client IP."""

    def __init__(self) -> None:
        self._hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, bucket: str, client_ip: str, max_requests: int, window_seconds: int) -> None:
        """Record a request hit and raise HTTP 429 if the limit is exceeded."""
        now = time.monotonic()
        cutoff = now - window_seconds
        key = (bucket, client_ip)

        with self._lock:
            timestamps = self._hits[key]
            while timestamps and timestamps[0] <= cutoff:
                timestamps.popleft()
            if len(timestamps) >= max_requests:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many requests. Please try again later.",
                )
            timestamps.append(now)

    def reset(self) -> None:
        """Clear all recorded rate-limit windows (useful for isolated tests)."""
        with self._lock:
            self._hits.clear()


rate_limiter = InMemoryRateLimiter()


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
