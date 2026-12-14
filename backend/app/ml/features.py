"""Pure lexical URL feature extraction with zero network access.

SAFETY: Functions in this module operate strictly on strings using stdlib parsers.
They NEVER resolve DNS, open sockets, or make HTTP requests.
"""

from __future__ import annotations

import ipaddress
import math
import re
from collections import Counter
from dataclasses import dataclass
from typing import Any, Sequence
from urllib.parse import urlsplit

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

# Common two-label public suffixes to avoid overcounting subdomains.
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

FEATURE_NAMES: tuple[str, ...] = (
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

_PERCENT_ENCODED_RE = re.compile(r"%[0-9a-fA-F]{2}")


@dataclass(frozen=True)
class UrlInspection:
    """Extracted lexical feature map plus human-readable factual details."""

    features: dict[str, float]
    scheme: str
    host: str
    tld: str
    path_and_query_len: int
    host_entropy: float
    matched_keywords: tuple[str, ...]


def shannon_entropy(value: str) -> float:
    """Compute character-level Shannon entropy in bits."""
    if not value:
        return 0.0
    length = len(value)
    counts = Counter(value)
    return -sum((count / length) * math.log2(count / length) for count in counts.values())


def _safe_host_and_port(raw_url: str) -> tuple[str, str, str, int | None, bool]:
    """Parse URL lexically without touching the network."""
    text = raw_url.strip()
    if not text:
        return "", "", "", None, False

    candidate = text if "://" in text else f"http://{text}"
    try:
        parsed = urlsplit(candidate)
        scheme = parsed.scheme.lower()
        host = (parsed.hostname or "").lower().rstrip(".")
        port: int | None = None
        invalid_port = False
        try:
            port = parsed.port
        except ValueError:
            invalid_port = True
        path_part = parsed.path or ""
        if parsed.query:
            path_part = f"{path_part}?{parsed.query}"
        return scheme, host, path_part, port, invalid_port
    except ValueError:
        return "", "", "", None, False


def _is_ip_address(host: str) -> bool:
    if not host:
        return False
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return False


def _count_subdomains(host: str, is_ip: bool) -> int:
    if not host or is_ip:
        return 0
    labels = [part for part in host.split(".") if part]
    if len(labels) <= 2:
        return 0
    if len(labels) >= 3 and f"{labels[-2]}.{labels[-1]}" in TWO_LABEL_SUFFIXES:
        return max(0, len(labels) - 3)
    return max(0, len(labels) - 2)


def _matches_domain_set(host: str, domain_set: frozenset[str]) -> bool:
    if not host:
        return False
    if host in domain_set:
        return True
    return any(host.endswith(f".{domain}") for domain in domain_set)


def inspect_url_lexically(url: str) -> UrlInspection:
    """Extract URL lexical features and structured facts with no network calls."""
    text = (url or "").strip()
    scheme, host, path_and_query, port, invalid_port = _safe_host_and_port(text)
    is_ip = _is_ip_address(host)
    subdomain_count = _count_subdomains(host, is_ip)

    host_labels = [part for part in host.split(".") if part]
    tld = host_labels[-1] if (host_labels and not is_ip) else ""

    non_standard_port = False
    if invalid_port:
        non_standard_port = True
    elif port is not None:
        default_port = 443 if scheme == "https" else 80
        non_standard_port = port != default_port

    lower_url = text.lower()
    matched_keywords = tuple(kw for kw in SUSPICIOUS_KEYWORDS if kw in lower_url)

    entropy_target = host.removeprefix("www.")
    entropy_val = shannon_entropy(entropy_target)
    high_entropy = len(entropy_target) >= 8 and entropy_val >= HIGH_ENTROPY_THRESHOLD

    percent_count = len(_PERCENT_ENCODED_RE.findall(text))

    features: dict[str, float] = {
        "url_length": float(len(text)),
        "host_length": float(len(host)),
        "dot_count": float(text.count(".")),
        "hyphen_count": float(text.count("-")),
        "digit_count": float(sum(1 for ch in text if ch.isdigit())),
        "subdomain_count": float(subdomain_count),
        "has_at_symbol": 1.0 if "@" in text else 0.0,
        "is_ip_host": 1.0 if is_ip else 0.0,
        "is_https": 1.0 if scheme == "https" else 0.0,
        "has_non_standard_port": 1.0 if non_standard_port else 0.0,
        "has_punycode": 1.0 if "xn--" in host else 0.0,
        "suspicious_keyword_count": float(len(matched_keywords)),
        "is_shortener_domain": 1.0 if _matches_domain_set(host, SHORTENER_DOMAINS) else 0.0,
        "has_long_path": 1.0 if len(path_and_query) > LONG_PATH_THRESHOLD else 0.0,
        "has_high_entropy_host": 1.0 if high_entropy else 0.0,
        "percent_encoded_count": float(percent_count),
        "has_risky_tld": 1.0 if tld in RISKY_TLDS else 0.0,
    }
    return UrlInspection(
        features=features,
        scheme=scheme,
        host=host,
        tld=tld,
        path_and_query_len=len(path_and_query),
        host_entropy=round(entropy_val, 3),
        matched_keywords=matched_keywords,
    )


def extract_url_features(url: str) -> dict[str, float]:
    """Return the feature dictionary for a single URL string."""
    return inspect_url_lexically(url).features


def extract_feature_vector(
    url: str,
    feature_names: Sequence[str] = FEATURE_NAMES,
) -> list[float]:
    """Return ordered float vector matching ``feature_names`` for scikit-learn."""
    feat = inspect_url_lexically(url).features
    return [float(feat[name]) for name in feature_names]
