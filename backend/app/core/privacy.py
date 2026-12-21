"""PII and sensitive credential redaction helpers for AI prompts and server logs.

Ensures personal information (emails, phone numbers, national/campus IDs,
payment details, embedded URL credentials, sensitive query parameters, IP
addresses, and auth secrets) is masked before leaving CampusGuard for optional
external AI explanations or entering application logs.
"""

from __future__ import annotations

from dataclasses import dataclass
import re

_URL_USERINFO_RE = re.compile(r"(https?://)([^:/@\s]+:[^@/\s]+)(@)", re.IGNORECASE)
_SENSITIVE_QUERY_PARAM_RE = re.compile(
    r"([?&](?:token|reset_token|code|otp|auth|key|api_key|apikey|password|passwd|pwd|secret|email|phone|mobile|session|sid|signature|access_token)=)([^&\s#]+)",
    re.IGNORECASE,
)
_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b")
_UPI_RE = re.compile(
    r"\b[A-Za-z0-9.\-_]{2,}@(?:okaxis|okicici|okhdfcbank|oksbi|ybl|paytm|ibl|axl|sbi|hdfcbank|icici|upi)\b",
    re.IGNORECASE,
)
_JWT_RE = re.compile(r"\beyJ[A-Za-z0-9_\-]{6,}\.[A-Za-z0-9_\-]{6,}\.[A-Za-z0-9_\-]{6,}\b")
_SECRET_PREFIX_RE = re.compile(
    r"\b(?:sb_secret_[A-Za-z0-9_\-]+|xkeysib-[A-Za-z0-9\-]+|AIza[A-Za-z0-9_\-]{12,})\b"
)
_BEARER_RE = re.compile(r"(Bearer\s+)([A-Za-z0-9\-._~+/]+=*)", re.IGNORECASE)
_AADHAAR_GROUPED_RE = re.compile(r"\b\d{4}[\s\-]\d{4}[\s\-]\d{4}\b")
_AADHAAR_LABELLED_RE = re.compile(
    r"\b((?:aadhaar|aadhar|uidai)\s*(?:no\.?|number|#|:|=)?\s*)(\d{12})\b",
    re.IGNORECASE,
)
_PAN_RE = re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b")
_SSN_RE = re.compile(r"\b\d{3}-\d{2}-\d{4}\b")
_CARD_GROUPED_RE = re.compile(r"\b(?:\d{4}[\s\-]){3}\d{3,4}\b")
_SENSITIVE_NUMBER_LABEL_RE = re.compile(
    r"\b((?:otp|cvv|pin|ifsc|account(?:\s+no\.?|\s+number)?|bank\s+account)\s*(?:no\.?|number|code|#|:|=)?\s*)([A-Za-z0-9\-]{3,18})\b",
    re.IGNORECASE,
)
_CAMPUS_ID_RE = re.compile(
    r"\b(?:ENR|EMP|ROLL|REG|STUD)[-_]?\d{2,}[A-Z0-9\-]*\b",
    re.IGNORECASE,
)
_INTL_OR_FORMATTED_PHONE_RE = re.compile(
    r"(?<!\d)(?:\+\d{1,3}[\s.\-]?\(?\d{2,5}\)?[\s.\-]?\d{3,5}[\s.\-]?\d{3,5}|\(\d{3}\)[\s.\-]?\d{3}[\s.\-]?\d{4}|[6-9]\d{9})(?!\d)"
)
_IPV4_RE = re.compile(
    r"\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b"
)
_DB_URL_CREDS_RE = re.compile(r"(://[^:/@\s]+:)([^@/\s]+)(@)")


@dataclass(frozen=True)
class RedactionResult:
    """Result of deterministic PII redaction including non-identifying category counts."""

    redacted_text: str
    redaction_counts: dict[str, int]
    total_redactions: int


def _sub_counted(
    pattern: re.Pattern[str],
    replacement: str | object,
    text: str,
    counter: dict[str, int],
    key: str,
) -> str:
    matches = 0

    def _repl(match: re.Match[str]) -> str:
        nonlocal matches
        matches += 1
        if callable(replacement):
            return str(replacement(match))
        return str(replacement)

    updated = pattern.sub(_repl, text)
    if matches:
        counter[key] = counter.get(key, 0) + matches
    return updated


def redact_pii(text: str) -> RedactionResult:
    """Redact personal and sensitive information before external AI or log emission."""
    if not text:
        return RedactionResult(redacted_text="", redaction_counts={}, total_redactions=0)

    counts: dict[str, int] = {}
    cleaned = text

    cleaned = _sub_counted(
        _URL_USERINFO_RE,
        lambda m: f"{m.group(1)}[CREDENTIAL_REDACTED]{m.group(3)}",
        cleaned,
        counts,
        "credentials",
    )
    cleaned = _sub_counted(
        _SENSITIVE_QUERY_PARAM_RE,
        lambda m: f"{m.group(1)}[REDACTED]",
        cleaned,
        counts,
        "query_params",
    )
    cleaned = _sub_counted(_JWT_RE, "[SECRET_REDACTED]", cleaned, counts, "secrets")
    cleaned = _sub_counted(_SECRET_PREFIX_RE, "[SECRET_REDACTED]", cleaned, counts, "secrets")
    cleaned = _sub_counted(
        _BEARER_RE,
        lambda m: f"{m.group(1)}[SECRET_REDACTED]",
        cleaned,
        counts,
        "secrets",
    )
    cleaned = _sub_counted(_UPI_RE, "[UPI_REDACTED]", cleaned, counts, "payment")
    cleaned = _sub_counted(_EMAIL_RE, "[EMAIL_REDACTED]", cleaned, counts, "email")
    cleaned = _sub_counted(_CARD_GROUPED_RE, "[CARD_REDACTED]", cleaned, counts, "payment")
    cleaned = _sub_counted(_AADHAAR_GROUPED_RE, "[GOV_ID_REDACTED]", cleaned, counts, "gov_id")
    cleaned = _sub_counted(
        _AADHAAR_LABELLED_RE,
        lambda m: f"{m.group(1)}[GOV_ID_REDACTED]",
        cleaned,
        counts,
        "gov_id",
    )
    cleaned = _sub_counted(_SSN_RE, "[GOV_ID_REDACTED]", cleaned, counts, "gov_id")
    cleaned = _sub_counted(_PAN_RE, "[GOV_ID_REDACTED]", cleaned, counts, "gov_id")
    cleaned = _sub_counted(
        _SENSITIVE_NUMBER_LABEL_RE,
        lambda m: f"{m.group(1)}[REDACTED]",
        cleaned,
        counts,
        "payment",
    )
    cleaned = _sub_counted(_CAMPUS_ID_RE, "[CAMPUS_ID_REDACTED]", cleaned, counts, "campus_id")
    cleaned = _sub_counted(
        _INTL_OR_FORMATTED_PHONE_RE,
        "[PHONE_REDACTED]",
        cleaned,
        counts,
        "phone",
    )
    cleaned = _sub_counted(_IPV4_RE, "[IP_REDACTED]", cleaned, counts, "ip_address")

    return RedactionResult(
        redacted_text=cleaned,
        redaction_counts=counts,
        total_redactions=sum(counts.values()),
    )


def redact_log_message(message: str) -> str:
    """Scrub secrets, URL passwords, query tokens, emails, and phones from log strings."""
    if not message:
        return ""
    scrubbed = _DB_URL_CREDS_RE.sub(r"\1***\3", message)
    return redact_pii(scrubbed).redacted_text


def can_send_content_to_external_ai(
    *,
    is_minor: bool,
    ai_redacted_llm_consent: bool,
    consent_withdrawn_at: object | None = None,
    erased_at: object | None = None,
    is_demo: bool = False,
    is_evaluation: bool = False,
    demo_allow_external_llm: bool = False,
    evaluation_allow_external_llm: bool = False,
) -> bool:
    """Check whether external AI explanation is permitted under user consent and child protections."""
    if is_minor or not ai_redacted_llm_consent:
        return False
    if consent_withdrawn_at is not None or erased_at is not None:
        return False
    if is_demo:
        return demo_allow_external_llm
    if is_evaluation:
        return evaluation_allow_external_llm
    return True

