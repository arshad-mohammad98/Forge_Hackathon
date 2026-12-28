"""Lightweight thread-safe TTL cache for public non-PII institution and config lookups."""

from __future__ import annotations

import threading
import time
from typing import Any

_DEFAULT_TTL_SECONDS = 60.0
_MAX_CACHE_ENTRIES = 128

_lock = threading.Lock()
_cache: dict[tuple[int, str], tuple[float, Any]] = {}


def get_cached_public_value(bind: Any, key: str) -> Any | None:
    """Return a cached public catalog entry scoped by engine bind id, or None."""
    now = time.monotonic()
    cache_key = (id(bind), key)
    with _lock:
        entry = _cache.get(cache_key)
        if entry is None:
            return None
        expires_at, value = entry
        if expires_at <= now:
            _cache.pop(cache_key, None)
            return None
        return value


def set_cached_public_value(
    bind: Any,
    key: str,
    value: Any,
    *,
    ttl_seconds: float = _DEFAULT_TTL_SECONDS,
) -> None:
    """Store a bounded public catalog entry keyed by engine bind id."""
    now = time.monotonic()
    cache_key = (id(bind), key)
    with _lock:
        if len(_cache) >= _MAX_CACHE_ENTRIES:
            expired = [k for k, (exp, _val) in _cache.items() if exp <= now]
            for k in expired:
                _cache.pop(k, None)
            if len(_cache) >= _MAX_CACHE_ENTRIES:
                _cache.clear()
        _cache[cache_key] = (now + max(1.0, ttl_seconds), value)


def invalidate_public_catalog_cache(bind: Any | None = None) -> None:
    """Clear public catalog entries for one engine bind or all binds."""
    with _lock:
        if bind is None:
            _cache.clear()
            return
        bind_id = id(bind)
        for cache_key in [k for k in _cache if k[0] == bind_id]:
            _cache.pop(cache_key, None)
