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

# Set A: Original 17 features (baseline; includes PhiUSIIL artifact-prone features).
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
    "brand_keyword_mismatch",
    "longest_host_word_length",
    "path_entropy",
)

# Set E: Set D + added scale-invariant / lexical structure features.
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
    tld: str
    path_and_query_len: int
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


def _safe_parse_url(raw_url: str) -> tuple[str, str, str, str, int | None, bool]:
    """Parse URL lexically without touching the network."""
    text = raw_url.strip()
    if not text:
        return "", "", "", "", None, False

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
        return scheme, host, parsed.path or "", parsed.query or "", port, invalid_port
    except ValueError:
        return "", "", "", "", None, False


def _is_ip_address(host: str) -> bool:
    if not host:
        return False
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return False


def _split_host_parts(host: str, is_ip: bool) -> tuple[list[str], str, int, str]:
    """Return `(labels, apex_label, subdomain_count, non_tld_host)`."""
    if not host or is_ip:
        return [], "", 0, host
    labels = [part for part in host.split(".") if part]
    if len(labels) <= 1:
        return labels, labels[0] if labels else "", 0, host
    if len(labels) == 2:
        return labels, labels[0], 0, labels[0]
    if f"{labels[-2]}.{labels[-1]}" in TWO_LABEL_SUFFIXES:
        apex = labels[-3]
        sub_count = max(0, len(labels) - 3)
        non_tld = ".".join(labels[:-2])
        return labels, apex, sub_count, non_tld
    apex = labels[-2]
    sub_count = max(0, len(labels) - 2)
    non_tld = ".".join(labels[:-1])
    return labels, apex, sub_count, non_tld


def _matches_domain_set(host: str, domain_set: frozenset[str]) -> bool:
    if not host:
        return False
    if host in domain_set:
        return True
    return any(host.endswith(f".{domain}") for domain in domain_set)


def _detect_brand_mismatch(
    host: str,
    apex_label: str,
    path: str,
    query: str,
    is_ip: bool,
) -> str | None:
    """Detect brand-like token anywhere in URL when apex domain is not that brand."""
    surface = f"{host} {path} {query}".lower()
    for kw, pattern in _BRAND_WORD_RE.items():
        if pattern.search(surface):
            if is_ip or apex_label != kw:
                return kw
    return None


def inspect_url_lexically(url: str) -> UrlInspection:
    """Extract all baseline + Set E lexical URL features with zero network calls."""
    text = (url or "").strip()
    scheme, host, path, query, port, invalid_port = _safe_parse_url(text)
    path_and_query = f"{path}?{query}" if query else path

    is_ip = _is_ip_address(host)
    host_labels, apex_label, subdomain_count, non_tld_host = _split_host_parts(host, is_ip)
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

    # Added Set E scale-invariant lexical features
    host_digits = sum(1 for ch in host if ch.isdigit())
    host_digit_ratio = round(host_digits / max(1, len(host)), 4)

    without_scheme = text.split("://", 1)[1] if "://" in text else text
    special_chars = sum(1 for ch in without_scheme if not ch.isalnum())
    special_char_ratio = round(special_chars / max(1, len(without_scheme)), 4)

    path_segments = [seg for seg in path.split("/") if seg]
    query_params = parse_qsl(query, keep_blank_values=True) if query else []

    brand_mismatch = _detect_brand_mismatch(host, apex_label, path, query, is_ip)

    host_words = _ALPHA_WORD_RE.findall(non_tld_host.lower())
    longest_host_word_len = max((len(w) for w in host_words), default=0)

    clean_path = path.lstrip("/")
    path_entropy_val = round(shannon_entropy(clean_path), 4) if clean_path else 0.0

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
        # Set E additions
        "host_digit_ratio": float(host_digit_ratio),
        "special_char_ratio": float(special_char_ratio),
        "path_segment_count": float(len(path_segments)),
        "query_param_count": float(len(query_params)),
        "brand_keyword_mismatch": 1.0 if brand_mismatch else 0.0,
        "longest_host_word_length": float(longest_host_word_len),
        "path_entropy": float(path_entropy_val),
    }
    return UrlInspection(
        features=features,
        scheme=scheme,
        host=host,
        tld=tld,
        path_and_query_len=len(path_and_query),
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
