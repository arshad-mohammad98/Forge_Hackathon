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
        # Preserve uvicorn.access 5-tuple args expected by AccessFormatter while redacting each element.
        if (
            record.name == "uvicorn.access"
            and isinstance(record.args, tuple)
            and len(record.args) == 5
        ):
            record.args = tuple(
                redact_log_message(arg) if isinstance(arg, str) else arg
                for arg in record.args
            )
            if isinstance(record.msg, str):
                record.msg = redact_log_message(record.msg)
            return True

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
