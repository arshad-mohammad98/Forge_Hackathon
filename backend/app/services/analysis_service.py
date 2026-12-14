"""Threat analysis engine combining ML probabilities with transparent rule signals.

SAFETY INVARIANTS:
- NEVER fetch, resolve, open, or visit submitted URLs.
- All URL parsing is purely lexical via ``app.ml.features``.
- Results are automated estimates only; callers must never treat them as proof or
  trigger automated actions without human administrator approval.
"""

from __future__ import annotations

import logging
import re
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal, Sequence
from urllib.parse import urlsplit

import joblib
from pydantic import BaseModel, ConfigDict, Field

from app.ml.features import (
    FEATURE_NAMES,
    UrlInspection,
    extract_feature_vector,
    inspect_url_lexically,
)

logger = logging.getLogger(__name__)

MAX_INPUT_LENGTH = 10_000
DEFAULT_MODELS_DIR = Path(__file__).resolve().parents[1] / "ml" / "models"

DISCLAIMER_TEXT = (
    "Automated estimate combining pattern rules and machine learning. "
    "Treat results as advisory guidance only; an authorized administrator must approve actions."
)

# Thresholds documented in docs/PROJECT_CONTEXT.md:
# - 0..34: safe
# - 35..69: suspicious
# - 70..100: phishing
SAFE_MAX_SCORE = 34
SUSPICIOUS_MAX_SCORE = 69

# Blend formula weights (50% ML probability, 50% deterministic rules score).
ML_SCORE_WEIGHT = 0.50
RULE_SCORE_WEIGHT = 0.50


class AnalysisSignal(BaseModel):
    """Single interpretable signal contributing to a threat assessment."""

    model_config = ConfigDict(extra="forbid")

    code: str
    label: str
    weight: int = Field(ge=0, le=100)
    evidence: str


class AnalysisResult(BaseModel):
    """Typed output returned by URL, message, and combined threat analysis."""

    model_config = ConfigDict(extra="forbid")

    target_type: Literal["url", "message", "combined"]
    risk_score: int = Field(ge=0, le=100)
    classification: Literal["safe", "suspicious", "phishing"]
    ml_probability: float | None = Field(default=None, ge=0.0, le=1.0)
    signals: list[AnalysisSignal] = Field(default_factory=list)
    recommendations: list[str] = Field(default_factory=list)
    model_version: str
    disclaimer: str = DISCLAIMER_TEXT
    truncated: bool = False
    warnings: list[str] = Field(default_factory=list)


_CLASSIFICATION_RECOMMENDATIONS: dict[str, list[str]] = {
    "safe": [
        "No strong threat indicators were detected, but still verify the sender before sharing sensitive details.",
        "Confirm unusual requests through an official campus directory or known phone number.",
    ],
    "suspicious": [
        "Do not open embedded links or attachments until an administrator or IT helpdesk verifies this report.",
        "Avoid entering campus credentials, banking details, or one-time codes from this message.",
    ],
    "phishing": [
        "Do not click links, reply, or download attachments from this content.",
        "Submit or escalate this report to campus security immediately so others can be alerted.",
        "If you already entered credentials or approved a prompt, change your campus password and contact IT helpdesk.",
    ],
}

_SIGNAL_RECOMMENDATIONS: dict[str, str] = {
    "URL_IP_HOST": "Legitimate campus services use institutional domain names rather than raw IP addresses.",
    "URL_AT_SYMBOL": "URLs containing '@' can hide the real destination host after the '@' symbol.",
    "URL_PUNYCODE": "Internationalized punycode ('xn--') domains can imitate trusted campus domain spelling.",
    "URL_SHORTENER": "Shortened links obscure the final host; treat unverified short links cautiously.",
    "URL_SUSPICIOUS_KEYWORDS": "Sign in to campus portals only through bookmarks or official university directories.",
    "URL_BRAND_MISMATCH": "Service or brand keywords appear outside the registered domain name.",
    "MSG_CREDENTIALS_OTP": "Campus IT staff and administrators will never ask for your password or OTP code by message.",
    "MSG_URGENCY": "Scams create artificial deadlines to rush decisions; verify urgency independently.",
    "MSG_AUTHORITY_IMPERSONATION": "Confirm messages claiming to come from campus leadership, IT, or banks via official channels.",
    "MSG_PRIZE_PAYMENT": "Verify unexpected prizes, refunds, or gift-card requests before sending money or details.",
    "MSG_UNUSUAL_ATTACHMENT": "Do not open unexpected archives, scripts, or macro-enabled documents without IT review.",
    "MSG_LINK_MISMATCH": "The displayed link text does not match the actual destination domain.",
}

_MARKDOWN_LINK_RE = re.compile(r"\[([^\]]{1,250})\]\((https?://[^\s)]+)\)", re.IGNORECASE)
_HTML_LINK_RE = re.compile(
    r"""<a\b[^>]*href\s*=\s*["'](https?://[^"']+)["'][^>]*>(.*?)</a>""",
    re.IGNORECASE | re.DOTALL,
)
_INLINE_URL_RE = re.compile(r"https?://[^\s<>()\"']+", re.IGNORECASE)
_DOMAIN_LIKE_RE = re.compile(r"\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b", re.IGNORECASE)

_URGENCY_RE = re.compile(
    r"\b(?:urgent(?:ly)?|immediately|within\s+\d+\s*(?:hours?|minutes?|hrs?)|"
    r"expires?\s+(?:today|soon|in)|final\s+warning|account\s+(?:suspended|locked|disabled|terminated)|"
    r"action\s+required|act\s+now|last\s+chance|lose\s+access)\b",
    re.IGNORECASE,
)
_CREDENTIAL_OTP_RE = re.compile(
    r"\b(?:password|passcode|otp|one[-\s]?time\s*(?:code|password|pin)|verification\s+code|"
    r"security\s+code|2fa|mfa\s+code|confirm\s+your\s+(?:account|identity|login|credentials)|"
    r"verify\s+your\s+(?:account|login|identity|mailbox)|enter\s+your\s+(?:pin|ssn|credentials))\b",
    re.IGNORECASE,
)
_AUTHORITY_RE = re.compile(
    r"\b(?:it\s+help\s*desk|help\s*desk|tech\s+support|campus\s+security|"
    r"university\s+admin|registrar|principal|dean|bursar|payroll|treasury|"
    r"bank\s+security|fraud\s+department|official\s+notice)\b",
    re.IGNORECASE,
)
_PRIZE_PAYMENT_RE = re.compile(
    r"\b(?:won|winner|prize|lottery|raffle|gift\s*card|voucher|claim\s+your\s+(?:reward|prize|grant)|"
    r"wire\s+transfer|crypto(?:currency)?|bitcoin|bank\s+details|routing\s+number|"
    r"free\s+(?:laptop|grant|iphone|reward)|cash\s+(?:prize|bonus)|overdue\s+invoice)\b",
    re.IGNORECASE,
)
_ATTACHMENT_RE = re.compile(
    r"(?:\b[a-z0-9_-]+\.(?:exe|zip|rar|7z|scr|bat|vbs|js|iso|html|xlsm|docm)\b|"
    r"\b(?:enable\s+macros?|open\s+the\s+attached|attached\s+(?:invoice|form|archive|executable))\b)",
    re.IGNORECASE,
)


def classify_score(score: int) -> Literal["safe", "suspicious", "phishing"]:
    """Map integer risk score (0..100) to safe / suspicious / phishing."""
    if score <= SAFE_MAX_SCORE:
        return "safe"
    if score <= SUSPICIOUS_MAX_SCORE:
        return "suspicious"
    return "phishing"


def _clamp_score(value: float) -> int:
    return max(0, min(100, int(round(value))))


@lru_cache(maxsize=8)
def _load_joblib_bundle(path_str: str) -> dict[str, Any] | None:
    path = Path(path_str)
    if not path.exists():
        return None
    loaded = joblib.load(path)
    if isinstance(loaded, dict) and "model" in loaded:
        return loaded
    return {"model": loaded, "model_version": "legacy-model"}


def clear_model_cache() -> None:
    """Reset the in-memory joblib cache (helpful in unit tests)."""
    _load_joblib_bundle.cache_clear()


def _truncate_and_check_language(text: str) -> tuple[str, bool, list[str]]:
    warnings: list[str] = []
    truncated = False
    cleaned = (text or "").strip()
    if len(cleaned) > MAX_INPUT_LENGTH:
        cleaned = cleaned[:MAX_INPUT_LENGTH]
        truncated = True
        warnings.append(f"Input exceeded {MAX_INPUT_LENGTH} characters and was truncated for analysis.")

    alpha_chars = [ch for ch in cleaned if ch.isalpha()]
    if len(alpha_chars) >= 8:
        ascii_alpha = sum(1 for ch in alpha_chars if ch.isascii())
        if (ascii_alpha / len(alpha_chars)) < 0.5:
            warnings.append(
                "Input is primarily non-English text; English-trained ML and rules may have reduced accuracy."
            )
    return cleaned, truncated, warnings


def _extract_host_only(url: str) -> str:
    try:
        parsed = urlsplit(url.strip() if "://" in url else f"http://{url.strip()}")
        return (parsed.hostname or "").lower().rstrip(".")
    except ValueError:
        return ""


def _build_recommendations(
    classification: Literal["safe", "suspicious", "phishing"],
    signals: Sequence[AnalysisSignal],
) -> list[str]:
    recs: list[str] = list(_CLASSIFICATION_RECOMMENDATIONS[classification])
    for sig in signals:
        rec = _SIGNAL_RECOMMENDATIONS.get(sig.code)
        if rec and rec not in recs:
            recs.append(rec)
    return recs


def _collect_url_signals(inspection: UrlInspection) -> list[AnalysisSignal]:
    f = inspection.features
    signals: list[AnalysisSignal] = []

    if f["is_ip_host"] >= 1.0:
        signals.append(
            AnalysisSignal(
                code="URL_IP_HOST",
                label="Raw IP address used as host",
                weight=30,
                evidence=f"Host is an IP address ({inspection.host})",
            )
        )
    if f["has_at_symbol"] >= 1.0:
        signals.append(
            AnalysisSignal(
                code="URL_AT_SYMBOL",
                label="Embedded '@' symbol in URL",
                weight=25,
                evidence="URL contains '@' which can mask the true host",
            )
        )
    if f["has_punycode"] >= 1.0:
        signals.append(
            AnalysisSignal(
                code="URL_PUNYCODE",
                label="Punycode domain encoding",
                weight=25,
                evidence=f"Host '{inspection.host}' contains punycode prefix 'xn--'",
            )
        )
    if f["has_non_standard_port"] >= 1.0:
        signals.append(
            AnalysisSignal(
                code="URL_NON_STANDARD_PORT",
                label="Non-standard port in URL",
                weight=18,
                evidence=f"URL specifies non-default port for scheme '{inspection.scheme or 'http'}'",
            )
        )
    if f["suspicious_keyword_count"] >= 1.0:
        kw_count = int(f["suspicious_keyword_count"])
        weight = min(28, 12 * kw_count)
        kw_list = ", ".join(inspection.matched_keywords[:4])
        signals.append(
            AnalysisSignal(
                code="URL_SUSPICIOUS_KEYWORDS",
                label="Credential or financial keywords in URL",
                weight=weight,
                evidence=f"Matched URL keywords: {kw_list}",
            )
        )
    if f["has_risky_tld"] >= 1.0:
        signals.append(
            AnalysisSignal(
                code="URL_RISKY_TLD",
                label="High-abuse top-level domain",
                weight=15,
                evidence=f"Uses '.{inspection.tld}' top-level domain",
            )
        )
    if f["is_shortener_domain"] >= 1.0:
        signals.append(
            AnalysisSignal(
                code="URL_SHORTENER",
                label="URL shortener domain",
                weight=15,
                evidence=f"Host '{inspection.host}' matches a known link shortener",
            )
        )
    if f["has_high_entropy_host"] >= 1.0:
        signals.append(
            AnalysisSignal(
                code="URL_HIGH_ENTROPY_HOST",
                label="High-entropy domain string",
                weight=12,
                evidence=f"Host '{inspection.host}' looks randomized (entropy {inspection.host_entropy})",
            )
        )
    if f["subdomain_count"] >= 2.0:
        sub_n = int(f["subdomain_count"])
        signals.append(
            AnalysisSignal(
                code="URL_MANY_SUBDOMAINS",
                label="Multiple nested subdomains",
                weight=12 if sub_n >= 3 else 6,
                evidence=f"Host has {sub_n} subdomain levels",
            )
        )
    if f["percent_encoded_count"] >= 2.0:
        pct_n = int(f["percent_encoded_count"])
        signals.append(
            AnalysisSignal(
                code="URL_PERCENT_ENCODING",
                label="Repeated percent-encoded sequences",
                weight=10,
                evidence=f"URL contains {pct_n} percent-encoded bytes",
            )
        )
    if f.get("brand_keyword_mismatch", 0.0) >= 1.0 and inspection.matched_brand_mismatch:
        signals.append(
            AnalysisSignal(
                code="URL_BRAND_MISMATCH",
                label="Brand or service keyword in non-matching host",
                weight=20,
                evidence=(
                    f"Keyword '{inspection.matched_brand_mismatch}' appears outside "
                    f"registered apex of '{inspection.host}'"
                ),
            )
        )
    if f["has_long_path"] >= 1.0 or f["url_length"] > 90.0:
        signals.append(
            AnalysisSignal(
                code="URL_LONG_PATH",
                label="Unusually long URL or path",
                weight=8,
                evidence=f"Total URL length is {int(f['url_length'])} characters",
            )
        )
    # Rule-only mild warning for plain HTTP; HTTPS must never subtract from risk_score.
    if inspection.scheme == "http":
        signals.append(
            AnalysisSignal(
                code="URL_PLAIN_HTTP",
                label="Unencrypted HTTP scheme",
                weight=6,
                evidence="URL uses plain http:// instead of https://",
            )
        )
    return signals


def _collect_message_signals(text: str, explicit_url: str = "") -> list[AnalysisSignal]:
    signals: list[AnalysisSignal] = []

    urg_match = _URGENCY_RE.search(text)
    if urg_match:
        signals.append(
            AnalysisSignal(
                code="MSG_URGENCY",
                label="Urgency or deadline pressure",
                weight=22,
                evidence=f"Urgency phrasing matched: '{urg_match.group(0)}'",
            )
        )

    cred_match = _CREDENTIAL_OTP_RE.search(text)
    if cred_match:
        signals.append(
            AnalysisSignal(
                code="MSG_CREDENTIALS_OTP",
                label="Request for credentials or OTP",
                weight=28,
                evidence=f"Credential/OTP phrase matched: '{cred_match.group(0)}'",
            )
        )

    auth_match = _AUTHORITY_RE.search(text)
    if auth_match:
        signals.append(
            AnalysisSignal(
                code="MSG_AUTHORITY_IMPERSONATION",
                label="Claims institutional or financial authority",
                weight=18,
                evidence=f"Authority reference matched: '{auth_match.group(0)}'",
            )
        )

    prize_match = _PRIZE_PAYMENT_RE.search(text)
    if prize_match:
        signals.append(
            AnalysisSignal(
                code="MSG_PRIZE_PAYMENT",
                label="Prize, refund, or payment lure",
                weight=22,
                evidence=f"Payment/lure phrase matched: '{prize_match.group(0)}'",
            )
        )

    att_match = _ATTACHMENT_RE.search(text)
    if att_match:
        signals.append(
            AnalysisSignal(
                code="MSG_UNUSUAL_ATTACHMENT",
                label="Suspicious file or macro reference",
                weight=20,
                evidence=f"Attachment reference matched: '{att_match.group(0)}'",
            )
        )

    mismatch_evidence = _detect_link_mismatch(text, explicit_url)
    if mismatch_evidence:
        signals.append(
            AnalysisSignal(
                code="MSG_LINK_MISMATCH",
                label="Displayed link text mismatches destination host",
                weight=28,
                evidence=mismatch_evidence,
            )
        )

    return signals


def _detect_link_mismatch(text: str, explicit_url: str = "") -> str | None:
    """Detect mismatches between displayed anchor/text domains and target URLs."""
    for label, href in _MARKDOWN_LINK_RE.findall(text):
        label_domains = _DOMAIN_LIKE_RE.findall(label)
        href_host = _extract_host_only(href)
        for ld in label_domains:
            if href_host and ld.lower() != href_host and not href_host.endswith(f".{ld.lower()}"):
                return f"Displayed domain '{ld.lower()}' differs from link host '{href_host}'"

    for href, anchor_html in _HTML_LINK_RE.findall(text):
        anchor_text = re.sub(r"<[^>]+>", "", anchor_html)
        label_domains = _DOMAIN_LIKE_RE.findall(anchor_text)
        href_host = _extract_host_only(href)
        for ld in label_domains:
            if href_host and ld.lower() != href_host and not href_host.endswith(f".{ld.lower()}"):
                return f"Displayed domain '{ld.lower()}' differs from href host '{href_host}'"

    if explicit_url.strip():
        target_host = _extract_host_only(explicit_url)
        if target_host:
            inline_urls = _INLINE_URL_RE.findall(text)
            for mentioned_url in inline_urls:
                mentioned_host = _extract_host_only(mentioned_url)
                if mentioned_host and mentioned_host != target_host:
                    return f"Message mentions '{mentioned_host}' while target URL points to '{target_host}'"

    return None


def analyze_url(url: str, *, models_dir: Path | None = None) -> AnalysisResult:
    """Analyze a single URL lexically and return a typed risk estimate (never fetches URL)."""
    cleaned, truncated, warnings = _truncate_and_check_language(url)
    base_dir = models_dir or DEFAULT_MODELS_DIR
    bundle = _load_joblib_bundle(str(base_dir / "url_model.joblib"))

    if not cleaned:
        warnings.append("Empty URL input provided.")
        recs = _build_recommendations("safe", [])
        return AnalysisResult(
            target_type="url",
            risk_score=0,
            classification="safe",
            ml_probability=None,
            signals=[],
            recommendations=recs,
            model_version="rules-only" if bundle is None else str(bundle.get("model_version", "url-rf-v1")),
            truncated=truncated,
            warnings=warnings,
        )

    inspection = inspect_url_lexically(cleaned)
    signals = _collect_url_signals(inspection)
    rule_score = min(100, sum(s.weight for s in signals))

    ml_prob: float | None = None
    if bundle is None:
        logger.warning("URL model artifact missing in %s; falling back to rules-only mode.", base_dir)
        model_version = "rules-only"
        warnings.append("URL ML model file not found; score computed using rules-only fallback.")
        risk_score = rule_score
    else:
        feature_names = bundle.get("feature_names") or list(FEATURE_NAMES)
        vec = extract_feature_vector(cleaned, feature_names)
        estimator = bundle["model"]
        proba = estimator.predict_proba([vec])[0]
        ml_prob = round(float(proba[1]), 4)
        model_version = str(bundle.get("model_version", "url-rf-v1"))
        signals.append(
            AnalysisSignal(
                code="ML_URL_PROB",
                label="URL ML phishing probability",
                weight=min(100, int(round(ml_prob * 100 * ML_SCORE_WEIGHT))),
                evidence=f"Model estimated {ml_prob * 100:.1f}% phishing probability ({model_version})",
            )
        )
        # Blended formula: 50% ML probability + 50% deterministic lexical rule score.
        risk_score = _clamp_score(ML_SCORE_WEIGHT * (ml_prob * 100.0) + RULE_SCORE_WEIGHT * rule_score)

    signals.sort(key=lambda s: s.weight, reverse=True)
    classification = classify_score(risk_score)
    return AnalysisResult(
        target_type="url",
        risk_score=risk_score,
        classification=classification,
        ml_probability=ml_prob,
        signals=signals,
        recommendations=_build_recommendations(classification, signals),
        model_version=model_version,
        truncated=truncated,
        warnings=warnings,
    )


def analyze_message(
    text: str,
    *,
    models_dir: Path | None = None,
    _explicit_url: str = "",
) -> AnalysisResult:
    """Analyze suspicious text/email/SMS content and return a typed risk estimate."""
    cleaned, truncated, warnings = _truncate_and_check_language(text)
    base_dir = models_dir or DEFAULT_MODELS_DIR
    bundle = _load_joblib_bundle(str(base_dir / "message_model.joblib"))

    if not cleaned:
        warnings.append("Empty message input provided.")
        recs = _build_recommendations("safe", [])
        return AnalysisResult(
            target_type="message",
            risk_score=0,
            classification="safe",
            ml_probability=None,
            signals=[],
            recommendations=recs,
            model_version="rules-only" if bundle is None else str(bundle.get("model_version", "msg-tfidf-logreg-v1")),
            truncated=truncated,
            warnings=warnings,
        )

    signals = _collect_message_signals(cleaned, explicit_url=_explicit_url)
    rule_score = min(100, sum(s.weight for s in signals))

    ml_prob: float | None = None
    if bundle is None:
        logger.warning("Message model artifact missing in %s; falling back to rules-only mode.", base_dir)
        model_version = "rules-only"
        warnings.append("Message ML model file not found; score computed using rules-only fallback.")
        risk_score = rule_score
    else:
        pipeline = bundle["model"]
        proba = pipeline.predict_proba([cleaned])[0]
        ml_prob = round(float(proba[1]), 4)
        model_version = str(bundle.get("model_version", "msg-tfidf-logreg-v1"))
        signals.append(
            AnalysisSignal(
                code="ML_MESSAGE_PROB",
                label="Text ML phishing/spam probability",
                weight=min(100, int(round(ml_prob * 100 * ML_SCORE_WEIGHT))),
                evidence=f"Model estimated {ml_prob * 100:.1f}% threat probability ({model_version})",
            )
        )
        # Blended formula: 50% ML probability + 50% deterministic message rule score.
        risk_score = _clamp_score(ML_SCORE_WEIGHT * (ml_prob * 100.0) + RULE_SCORE_WEIGHT * rule_score)

    signals.sort(key=lambda s: s.weight, reverse=True)
    classification = classify_score(risk_score)
    return AnalysisResult(
        target_type="message",
        risk_score=risk_score,
        classification=classification,
        ml_probability=ml_prob,
        signals=signals,
        recommendations=_build_recommendations(classification, signals),
        model_version=model_version,
        truncated=truncated,
        warnings=warnings,
    )


def analyze_content(
    text: str,
    url: str = "",
    *,
    models_dir: Path | None = None,
) -> AnalysisResult:
    """Analyze message text and optional URL together (plus inline URLs inside text)."""
    cleaned_text = (text or "").strip()
    cleaned_url = (url or "").strip()

    if not cleaned_text and not cleaned_url:
        res = analyze_message("", models_dir=models_dir)
        return res.model_copy(update={"target_type": "combined"})

    if not cleaned_url:
        # Check if the text itself contains an inline http(s) URL to evaluate lexically.
        inline_match = _INLINE_URL_RE.search(cleaned_text)
        if not inline_match:
            res = analyze_message(cleaned_text, models_dir=models_dir)
            return res.model_copy(update={"target_type": "combined"})
        cleaned_url = inline_match.group(0).rstrip(".,;)")

    if not cleaned_text:
        res = analyze_url(cleaned_url, models_dir=models_dir)
        return res.model_copy(update={"target_type": "combined"})

    msg_res = analyze_message(cleaned_text, models_dir=models_dir, _explicit_url=cleaned_url)
    url_res = analyze_url(cleaned_url, models_dir=models_dir)

    # Combined score emphasizes the higher-risk channel (70% max + 30% min).
    high = max(msg_res.risk_score, url_res.risk_score)
    low = min(msg_res.risk_score, url_res.risk_score)
    combined_score = _clamp_score(0.70 * high + 0.30 * low)

    seen_codes: set[str] = set()
    merged_signals: list[AnalysisSignal] = []
    for sig in sorted(msg_res.signals + url_res.signals, key=lambda s: s.weight, reverse=True):
        if sig.code not in seen_codes:
            seen_codes.add(sig.code)
            merged_signals.append(sig)

    merged_warnings: list[str] = []
    for w in msg_res.warnings + url_res.warnings:
        if w not in merged_warnings:
            merged_warnings.append(w)

    probs = [p for p in (msg_res.ml_probability, url_res.ml_probability) if p is not None]
    combined_prob = round(max(probs), 4) if probs else None

    if "rules-only" in (msg_res.model_version, url_res.model_version):
        model_version = "rules-only"
    else:
        model_version = f"{msg_res.model_version}+{url_res.model_version}"

    classification = classify_score(combined_score)
    return AnalysisResult(
        target_type="combined",
        risk_score=combined_score,
        classification=classification,
        ml_probability=combined_prob,
        signals=merged_signals,
        recommendations=_build_recommendations(classification, merged_signals),
        model_version=model_version,
        truncated=msg_res.truncated or url_res.truncated,
        warnings=merged_warnings,
    )
