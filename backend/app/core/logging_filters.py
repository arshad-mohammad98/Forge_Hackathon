"""Logging filter preventing secrets, tokens, credentials, and PII from entering logs."""

from __future__ import annotations

import logging

from app.core.privacy import redact_log_message

_TARGET_LOGGERS = (
    "",
    "uvicorn",
    "uvicorn.error",
    "uvicorn.access",
    "httpx",
    "httpcore",
    "sqlalchemy.engine",
)


class SecretAndPIIFilter(logging.Filter):
    """Sanitize formatted log records so tokens, credentials, and PII never hit stdout."""

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            rendered = record.getMessage()
        except Exception:
            rendered = str(record.msg)
        sanitized = redact_log_message(rendered)
        if sanitized != rendered:
            record.msg = sanitized
            record.args = ()
        return True


def install_logging_privacy_filter() -> None:
    """Idempotently attach SecretAndPIIFilter to core application and framework loggers."""
    filt = SecretAndPIIFilter()
    for logger_name in _TARGET_LOGGERS:
        target = logging.getLogger(logger_name)
        if not any(isinstance(existing, SecretAndPIIFilter) for existing in target.filters):
            target.addFilter(filt)
