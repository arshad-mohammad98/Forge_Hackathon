"""Pure lexical URL feature extraction with zero network access.

SAFETY: Functions in this module operate strictly on strings using stdlib parsers.
They NEVER resolve DNS, open sockets, or make HTTP requests.

PRIVACY & BIAS CONTROLS:
- Length, digit, punctuation, and suspicious keyword features are computed ONLY from
  ``scheme``, ``host``, and ``path``. Query strings and fragments are excluded so
  legitimate search/tracking parameters (e.g. ``?q=paypal&gs_lcrp=...``) do not
  trigger keyword or length false positives.
- ``query_length`` is tracked separately as a small bounded feature (log-compressed)
  so long query strings cannot dominate ML probability estimates.
- A small documented prototype allowlist (``MAJOR_ALLOWED_DOMAINS``) matches strictly on
  the exact registered domain to suppress unknown-host heuristics while NEVER
  overriding explicit threat signals (``@``, IP host, punycode, non-standard ports).
"""

from __future__ import annotations

import ipaddress
import math
import re
from collections import Counter
from dataclasses import dataclass
from typing import Sequence
from urllib.parse import parse_qsl, urlsplit

SUSPICIOUS_KEYWORDS: tuple[str, ...] = (
    "login",
    "verify",
    "secure",
    "account",
    "update",
    "password",
    "bank",
    "wallet",
    "free",
)

# Common targeted services/institutions used to detect brand-in-wrong-host spoofing.
BRAND_LIKE_KEYWORDS: tuple[str, ...] = (
    "paypal",
    "microsoft",
    "google",
    "apple",
    "amazon",
    "facebook",
    "netflix",
    "adobe",
    "docusign",
    "dropbox",
    "office365",
    "outlook",
    "onedrive",
    "chase",
    "wellsfargo",
    "citibank",
    "coinbase",
    "binance",
    "steam",
    "roblox",
    "webmail",
    "helpdesk",
    "sso",
)

_BRAND_WORD_RE: dict[str, re.Pattern[str]] = {
    kw: re.compile(rf"(?<![a-z0-9]){re.escape(kw)}(?![a-z0-9])")
    for kw in BRAND_LIKE_KEYWORDS
}

# Small documented prototype reduced-risk allowlist matched strictly on exact registered domain.
# Note: Only suppresses heuristic "unknown host" signals; explicit rules (@, punycode, IP host,
# non-standard port, shorteners) still take effect. Subdomains like user.github.io do NOT match.
MAJOR_ALLOWED_DOMAINS: frozenset[str] = frozenset(
    {
        "google.com",
        "microsoft.com",
        "moodle.com",
        "wikipedia.org",
        "github.com",
        "apple.com",
        "office.com",
        "live.com",
        "zoom.us",
        "youtube.com",
    }
)

SHORTENER_DOMAINS: frozenset[str] = frozenset(
    {
        "bit.ly",
        "tinyurl.com",
        "t.co",
        "goo.gl",
        "ow.ly",
        "is.gd",
        "buff.ly",
        "rebrand.ly",
        "rb.gy",
        "shorturl.at",
        "cutt.ly",
        "t.ly",
        "s.id",
        "v.gd",
        "tiny.cc",
    }
)

# Small curated list of TLDs disproportionately abused in phishing/spam campaigns.
RISKY_TLDS: frozenset[str] = frozenset(
    {
        "tk",
        "ml",
        "ga",
        "cf",
        "gq",
        "xyz",
        "top",
        "click",
        "link",
        "work",
        "zip",
        "mov",
        "pw",
        "icu",
        "cam",
        "buzz",
        "fit",
        "ru",
    }
)

# Common two-label public suffixes to avoid overcounting subdomains or registered domains.
TWO_LABEL_SUFFIXES: frozenset[str] = frozenset(
    {
        "co.uk",
        "ac.uk",
        "gov.uk",
        "org.uk",
        "com.au",
        "edu.au",
        "gov.au",
        "ac.in",
        "co.in",
        "edu.in",
        "edu.cn",
        "co.jp",
    }
)

LONG_PATH_THRESHOLD = 40
HIGH_ENTROPY_THRESHOLD = 3.5

# Set A: Original 17 features (baseline kept for backwards inspection).
FEATURE_SET_A: tuple[str, ...] = (
    "url_length",
    "host_length",
    "dot_count",
    "hyphen_count",
    "digit_count",
    "subdomain_count",
    "has_at_symbol",
    "is_ip_host",
    "is_https",
    "has_non_standard_port",
    "has_punycode",
    "suspicious_keyword_count",
    "is_shortener_domain",
    "has_long_path",
    "has_high_entropy_host",
    "percent_encoded_count",
    "has_risky_tld",
)

# Set B: Without `is_https`.
FEATURE_SET_B: tuple[str, ...] = tuple(f for f in FEATURE_SET_A if f != "is_https")

# Set C: Without `is_https` and `url_length`.
FEATURE_SET_C: tuple[str, ...] = tuple(
    f for f in FEATURE_SET_A if f not in {"is_https", "url_length"}
)

# Set D: Without `is_https`, `url_length`, `digit_count`, and `host_length`.
FEATURE_SET_D: tuple[str, ...] = tuple(
    f
    for f in FEATURE_SET_A
    if f not in {"is_https", "url_length", "digit_count", "host_length"}
)

# Added structural/ratio lexical features for Set E (artifact-resistant).
ADDED_SET_E_FEATURES: tuple[str, ...] = (
    "host_digit_ratio",
    "special_char_ratio",
    "path_segment_count",
    "query_param_count",
    "query_length",
    "brand_keyword_mismatch",
    "longest_host_word_length",
    "path_entropy",
)

# Set E: Set D + scale-invariant / lexical structure features without query dominance.
FEATURE_SET_E: tuple[str, ...] = FEATURE_SET_D + ADDED_SET_E_FEATURES

ALL_FEATURE_NAMES: tuple[str, ...] = FEATURE_SET_A + ADDED_SET_E_FEATURES
FEATURE_NAMES: tuple[str, ...] = FEATURE_SET_E

FEATURE_SETS: dict[str, tuple[str, ...]] = {
    "A": FEATURE_SET_A,
    "B": FEATURE_SET_B,
    "C": FEATURE_SET_C,
    "D": FEATURE_SET_D,
    "E": FEATURE_SET_E,
}

_PERCENT_ENCODED_RE = re.compile(r"%[0-9a-fA-F]{2}")
_ALPHA_WORD_RE = re.compile(r"[a-z]+")


@dataclass(frozen=True)
class UrlInspection:
    """Extracted lexical feature map plus human-readable factual details."""

    features: dict[str, float]
    scheme: str
    host: str
    registered_domain: str
    is_allowlisted_domain: bool
    tld: str
    path_len: int
    query_len: int
    host_entropy: float
    matched_keywords: tuple[str, ...]
    matched_brand_mismatch: str | None = None


def shannon_entropy(value: str) -> float:
    """Compute character-level Shannon entropy in bits."""
    if not value:
        return 0.0
    length = len(value)
    counts = Counter(value)
    return -sum((count / length) * math.log2(count / length) for count in counts.values())


def _safe_parse_url(raw_url: str) -> tuple[str, str, str, str, str, int | None, bool, bool]:
    """Parse URL lexically into `(scheme, netloc, host, path, query, port, invalid_port, explicit_scheme)`."""
    text = raw_url.strip()
    if not text:
        return "", "", "", "", "", None, False, False

    explicit_scheme = "://" in text
    candidate = text if explicit_scheme else f"http://{text}"
    try:
        parsed = urlsplit(candidate)
        scheme = parsed.scheme.lower() if explicit_scheme else ""
        host = (parsed.hostname or "").lower().rstrip(".")
        port: int | None = None
        invalid_port = False
        try:
            port = parsed.port
        except ValueError:
            invalid_port = True
        return (
            scheme,
            parsed.netloc or "",
            host,
            parsed.path or "",
            parsed.query or "",
            port,
            invalid_port,
            explicit_scheme,
        )
    except ValueError:
        return "", "", "", "", "", None, False, explicit_scheme


def _is_ip_address(host: str) -> bool:
    if not host:
        return False
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return False


def _split_host_parts(host: str, is_ip: bool) -> tuple[list[str], str, int, str, str]:
    """Return `(labels, apex_label, subdomain_count, non_tld_host, registered_domain)`."""
    if not host or is_ip:
        return [], "", 0, host, host
    labels = [part for part in host.split(".") if part]
    if len(labels) <= 1:
        single = labels[0] if labels else ""
        return labels, single, 0, host, host
    if len(labels) == 2:
        reg = f"{labels[0]}.{labels[1]}"
        return labels, labels[0], 0, labels[0], reg
    if f"{labels[-2]}.{labels[-1]}" in TWO_LABEL_SUFFIXES:
        apex = labels[-3]
        sub_count = max(0, len(labels) - 3)
        non_tld = ".".join(labels[:-2])
        reg = ".".join(labels[-3:])
        return labels, apex, sub_count, non_tld, reg
    apex = labels[-2]
    sub_count = max(0, len(labels) - 2)
    non_tld = ".".join(labels[:-1])
    reg = ".".join(labels[-2:])
    return labels, apex, sub_count, non_tld, reg


def _matches_domain_set(host: str, domain_set: frozenset[str]) -> bool:
    if not host:
        return False
    if host in domain_set:
        return True
    return any(host.endswith(f".{domain}") for domain in domain_set)


def is_major_allowed_domain(registered_domain: str) -> bool:
    """Return True strictly when exact registered_domain is in MAJOR_ALLOWED_DOMAINS."""
    return bool(registered_domain) and registered_domain.lower() in MAJOR_ALLOWED_DOMAINS


def _detect_brand_mismatch(
    host: str,
    apex_label: str,
    registered_domain: str,
    is_ip: bool,
) -> str | None:
    """Detect brand keywords appearing in the HOST outside that brand's own registered domain.

    Query strings and fragments are strictly ignored, and brand names in a path or query on
    that brand's own legitimate domain are permitted.
    """
    if not host:
        return None
    surface = host.lower()
    for kw, pattern in _BRAND_WORD_RE.items():
        if pattern.search(surface):
            # Exact registered brand domain (e.g. paypal.com, moodle.com, microsoft.com) is safe.
            if not is_ip and (apex_label == kw or registered_domain == f"{kw}.com"):
                continue
            return kw
    return None


def inspect_url_lexically(url: str) -> UrlInspection:
    """Extract lexical URL features using scheme, host, and path only (never query/fragment)."""
    text = (url or "").strip()
    scheme, netloc, host, path, query, port, invalid_port, _explicit_scheme = _safe_parse_url(text)

    # Canonical scheme+host+path representation excluding query string & fragment.
    authority_and_path = f"{netloc}{path}" if netloc else path
    base_url = f"{scheme}://{authority_and_path}" if scheme else authority_and_path

    is_ip = _is_ip_address(host)
    host_labels, apex_label, subdomain_count, non_tld_host, registered_domain = _split_host_parts(
        host, is_ip
    )
    tld = host_labels[-1] if (host_labels and not is_ip) else ""
    allowlisted = (not is_ip) and is_major_allowed_domain(registered_domain)

    non_standard_port = False
    if invalid_port:
        non_standard_port = True
    elif port is not None:
        effective_scheme = scheme or "http"
        default_port = 443 if effective_scheme == "https" else 80
        non_standard_port = port != default_port

    # Search suspicious keywords strictly in host and path (NEVER in query or fragment).
    host_and_path = f"{host}{path}".lower()
    matched_keywords = tuple(kw for kw in SUSPICIOUS_KEYWORDS if kw in host_and_path)

    entropy_target = host.removeprefix("www.")
    entropy_val = shannon_entropy(entropy_target)
    high_entropy = len(entropy_target) >= 8 and entropy_val >= HIGH_ENTROPY_THRESHOLD

    percent_count = len(_PERCENT_ENCODED_RE.findall(authority_and_path))

    host_digits = sum(1 for ch in host if ch.isdigit())
    host_digit_ratio = round(host_digits / max(1, len(host)), 4)

    special_chars = sum(1 for ch in authority_and_path if not ch.isalnum())
    special_char_ratio = round(special_chars / max(1, len(authority_and_path)), 4)

    path_segments = [seg for seg in path.split("/") if seg]
    query_params = parse_qsl(query, keep_blank_values=True) if query else []

    brand_mismatch = _detect_brand_mismatch(host, apex_label, registered_domain, is_ip)

    host_words = _ALPHA_WORD_RE.findall(non_tld_host.lower())
    longest_host_word_len = max((len(w) for w in host_words), default=0)

    clean_path = path.lstrip("/")
    path_entropy_val = round(shannon_entropy(clean_path), 4) if clean_path else 0.0

    # Log-compressed small query length feature (0.0 .. ~1.0) so long queries cannot dominate.
    bounded_query_len = round(math.log1p(min(len(query), 1000)) / math.log1p(1000), 4) if query else 0.0

    features: dict[str, float] = {
        "url_length": float(len(base_url)),
        "host_length": float(len(host)),
        "dot_count": float(authority_and_path.count(".")),
        "hyphen_count": float(authority_and_path.count("-")),
        "digit_count": float(sum(1 for ch in authority_and_path if ch.isdigit())),
        "subdomain_count": float(subdomain_count),
        "has_at_symbol": 1.0 if "@" in authority_and_path else 0.0,
        "is_ip_host": 1.0 if is_ip else 0.0,
        "is_https": 1.0 if scheme == "https" else 0.0,
        "has_non_standard_port": 1.0 if non_standard_port else 0.0,
        "has_punycode": 1.0 if "xn--" in host else 0.0,
        "suspicious_keyword_count": float(len(matched_keywords)),
        "is_shortener_domain": 1.0 if _matches_domain_set(host, SHORTENER_DOMAINS) else 0.0,
        "has_long_path": 1.0 if len(path) > LONG_PATH_THRESHOLD else 0.0,
        "has_high_entropy_host": 1.0 if high_entropy else 0.0,
        "percent_encoded_count": float(percent_count),
        "has_risky_tld": 1.0 if tld in RISKY_TLDS else 0.0,
        # Set E structural features
        "host_digit_ratio": float(host_digit_ratio),
        "special_char_ratio": float(special_char_ratio),
        "path_segment_count": float(len(path_segments)),
        "query_param_count": float(min(len(query_params), 10)),
        "query_length": float(bounded_query_len),
        "brand_keyword_mismatch": 1.0 if brand_mismatch else 0.0,
        "longest_host_word_length": float(longest_host_word_len),
        "path_entropy": float(path_entropy_val),
    }
    return UrlInspection(
        features=features,
        scheme=scheme,
        host=host,
        registered_domain=registered_domain,
        is_allowlisted_domain=allowlisted,
        tld=tld,
        path_len=len(path),
        query_len=len(query),
        host_entropy=round(entropy_val, 3),
        matched_keywords=matched_keywords,
        matched_brand_mismatch=brand_mismatch,
    )


def extract_url_features(url: str) -> dict[str, float]:
    """Return the full feature dictionary for a single URL string."""
    return inspect_url_lexically(url).features


def extract_feature_vector(
    url: str,
    feature_names: Sequence[str] = FEATURE_NAMES,
) -> list[float]:
    """Return ordered float vector matching ``feature_names`` for scikit-learn."""
    feat = inspect_url_lexically(url).features
    return [float(feat[name]) for name in feature_names]
