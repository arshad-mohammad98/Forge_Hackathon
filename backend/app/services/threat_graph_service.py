"""Offline deterministic Threat Correlation Graph engine (Module M4).

SAFETY & ARCHITECTURAL GUARANTEES:
- Strictly institution-scoped at the database layer; zero client-supplied tenancy.
- Zero external DNS lookups, WHOIS queries, HTTP fetches, active scans, or LLM calls.
- URL credentials and raw query values are stripped before graph labels or storage.
- Never includes reporter emails, names, phone numbers, or raw sensitive descriptions.
- Heuristic correlation scores and potential campaign groupings explicitly disclose
  limitations and never claim confirmed attribution, causality, or ML probability.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import lru_cache
import hashlib
import math
import re
import threading
import time
from typing import Any
from urllib.parse import urlsplit

from fastapi import HTTPException, status
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, TfidfVectorizer
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import require_institution_record
from app.ml.features import inspect_url_lexically
from app.models import Department, Incident, IncidentSeverity, IncidentStatus, IncidentType
from app.schemas.threat_graph import (
    CampaignCorrelationResponse,
    CampaignDetail,
    CorrelationConfidence,
    DepartmentNodeDetail,
    DomainIncidentRef,
    DomainNodeDetail,
    EvidenceItem,
    GraphEdge,
    GraphMinConfidenceFilter,
    GraphNode,
    IncidentCorrelationResponse,
    IncidentNodeDetail,
    MessagePatternNodeDetail,
    RelatedIncidentBrief,
    ThreatGraphFilters,
    ThreatGraphResponse,
    ThreatGraphSummary,
    ThreatGraphSummaryResponse,
    TimeRangeOption,
)
from app.services.analysis_service import extract_urls_from_text
from app.services.common import ensure_utc, utc_now

# Configurable performance and graph-size limits for single-worker Render Free deployments.
MAX_CANDIDATE_INCIDENTS = 250
MAX_VISIBLE_NODES = 150
MAX_VISIBLE_EDGES = 300
MAX_SIMILARITY_NEIGHBORS = 8
MIN_CLEAN_MESSAGE_CHARS = 25
MIN_CONTENT_TOKENS = 4
MIN_MESSAGE_SIMILARITY = 0.50
STRONG_MESSAGE_SIMILARITY = 0.72
MIN_SHARED_CONTENT_TERMS = 2

CACHE_TTL_SECONDS = 45.0
CACHE_MAX_ENTRIES = 64

TIME_RANGE_DELTAS: dict[TimeRangeOption, timedelta] = {
    "24h": timedelta(hours=24),
    "7d": timedelta(days=7),
    "30d": timedelta(days=30),
    "90d": timedelta(days=90),
}

# Weights aligned cleanly with M4 explainable evidence specification.
WEIGHT_IDENTICAL_URL = 55
WEIGHT_SAME_HOST = 35
WEIGHT_SIMILAR_MSG_STRONG = 32
WEIGHT_SIMILAR_MSG_MODERATE = 22
WEIGHT_TEMPORAL_24H = 12
WEIGHT_TEMPORAL_72H = 6

CORRELATION_DISCLAIMER = (
    "Heuristic indicators only: observed similarities suggest related reports for "
    "administrator review, never confirmed attacks, attacker identity, or causal proof."
)
UNCERTAINTY_STATEMENT = (
    "Potential campaign grouping is derived from deterministic offline rules over "
    "shared URLs, hostnames, message terms, and reporting windows. It is an advisory "
    "investigation aid and does not establish attribution or confirmed coordination."
)

_CAMPUS_BOILERPLATE_WORDS: frozenset[str] = frozenset(
    {
        "campus",
        "student",
        "students",
        "faculty",
        "university",
        "college",
        "department",
        "dept",
        "report",
        "reported",
        "reports",
        "received",
        "receiving",
        "message",
        "messages",
        "email",
        "emails",
        "mail",
        "alert",
        "alerts",
        "notice",
        "notices",
        "link",
        "links",
        "url",
        "website",
        "page",
        "portal",
        "click",
        "clicked",
        "clicking",
        "please",
        "sample",
        "data",
        "check",
        "checked",
        "today",
        "now",
        "local",
        "time",
        "hello",
        "hi",
        "dear",
        "sent",
        "send",
        "got",
        "claiming",
        "claimed",
        "asking",
        "asked",
        "asks",
        "someone",
        "unknown",
        "received",
        "details",
        "information",
        "confirm",
        "confirming",
        "verify",
        "verifying",
        "verification",
        "account",
        "urgent",
        "urgently",
        "immediately",
        "within",
        "hours",
        "hour",
    }
)
_STOPWORDS: frozenset[str] = frozenset(ENGLISH_STOP_WORDS) | _CAMPUS_BOILERPLATE_WORDS

_CONFIDENCE_RANK: dict[CorrelationConfidence, int] = {"low": 1, "medium": 2, "high": 3}
_SEVERITY_RANK: dict[IncidentSeverity, int] = {
    IncidentSeverity.LOW: 1,
    IncidentSeverity.MEDIUM: 2,
    IncidentSeverity.HIGH: 3,
    IncidentSeverity.CRITICAL: 4,
}

_SAMPLE_PREFIX_RE = re.compile(r"^\[sample\s+data\]\s*", re.IGNORECASE)
_NUMBERS_RE = re.compile(r"\b\d+(?:[.,:/-]\d+)*\b")
_TOKEN_RE = re.compile(r"[a-z]{3,24}")

_CACHE_LOCK = threading.Lock()
_GRAPH_CACHE: dict[tuple[str, ...], tuple[float, ThreatGraphResponse]] = {}


def invalidate_institution_threat_graph_cache(institution_id: str | None) -> None:
    """Clear cached graph payloads for one institution (both real and demo workspaces)."""
    if not institution_id:
        return
    with _CACHE_LOCK:
        stale_keys = [k for k in _GRAPH_CACHE if k[0] == institution_id]
        for key in stale_keys:
            _GRAPH_CACHE.pop(key, None)


def clear_all_threat_graph_cache() -> None:
    """Clear the entire in-memory graph cache (used in unit tests)."""
    with _CACHE_LOCK:
        _GRAPH_CACHE.clear()


@dataclass(frozen=True)
class NormalizedUrlInfo:
    """Safe offline parsed URL representation with credentials and query values stripped."""

    url_key: str
    display_url: str
    hostname_key: str
    hostname_display: str
    is_major_allowlisted: bool


@dataclass
class _CandidateRecord:
    """Lightweight normalized representation of an institution-scoped incident."""

    id: str
    reference: str
    type: IncidentType
    category: str | None
    severity: IncidentSeverity
    status: IncidentStatus
    ai_risk_score: int | None
    threat_score: int | None
    ai_classification: str | None
    department_id: str | None
    department_name: str | None
    created_at: datetime
    is_benign_low_risk: bool
    urls: list[NormalizedUrlInfo]
    url_keys: set[str]
    host_keys: set[str]
    cleaned_message: str
    content_tokens: list[str]


@dataclass
class _PairCorrelation:
    """Deterministic evidence explaining the correlation between two incidents."""

    id_a: str
    id_b: str
    score: int
    confidence: CorrelationConfidence
    shared_url_keys: list[str]
    shared_host_keys: list[str]
    message_similarity: float
    shared_terms: list[str]
    hours_apart: float
    evidence: list[EvidenceItem]
    explanation: str
    campaign_eligible: bool


@lru_cache(maxsize=1024)
def normalize_url_safely(raw_url: str) -> NormalizedUrlInfo | None:
    """Parse and normalize a reported URL offline without leaking credentials or query values."""
    text = (raw_url or "").strip()
    if not text or any(ch.isspace() for ch in text):
        return None
    if text.lower().startswith("www."):
        text = f"http://{text}"
    try:
        parsed = urlsplit(text)
    except ValueError:
        return None

    scheme = (parsed.scheme or "").lower()
    if scheme not in {"http", "https"}:
        return None

    try:
        raw_host = (parsed.hostname or "").strip().rstrip(".")
        port = parsed.port
    except ValueError:
        return None

    if not raw_host or len(raw_host) > 253:
        return None

    try:
        ascii_host = raw_host.encode("idna").decode("ascii").lower()
    except UnicodeError:
        ascii_host = raw_host.lower()

    if not ascii_host or ".." in ascii_host:
        return None

    if port is not None and (port < 1 or port > 65535):
        return None
    if (scheme == "http" and port == 80) or (scheme == "https" and port == 443):
        port = None

    authority = f"{ascii_host}:{port}" if port is not None else ascii_host
    raw_path = parsed.path or "/"
    norm_path = re.sub(r"/{2,}", "/", raw_path)
    if len(norm_path) > 1 and norm_path.endswith("/"):
        norm_path = norm_path.rstrip("/")

    # Exclude raw query strings and fragments completely to prevent credential/PII leakage.
    url_key = f"{scheme}://{authority}{norm_path}"
    display_url = f"{url_key}?…" if parsed.query else url_key

    return NormalizedUrlInfo(
        url_key=url_key,
        display_url=display_url,
        hostname_key=authority,
        hostname_display=authority,
        is_major_allowlisted=inspect_url_lexically(url_key).is_allowlisted_domain,
    )


def _normalize_message_for_similarity(raw_description: str) -> tuple[str, list[str]]:
    """Strip URLs, sample prefixes, digits, and boilerplate campus words."""
    if not raw_description:
        return "", []
    text = _SAMPLE_PREFIX_RE.sub("", raw_description.strip())
    _urls, stripped = extract_urls_from_text(text)
    lowered = _NUMBERS_RE.sub(" ", stripped.lower())
    lowered = re.sub(r"[^a-z\s]", " ", lowered)
    tokens = [
        tok
        for tok in _TOKEN_RE.findall(lowered)
        if tok not in ENGLISH_STOP_WORDS
    ]
    discriminative = [tok for tok in tokens if tok not in _CAMPUS_BOILERPLATE_WORDS]
    cleaned = " ".join(tokens)
    return cleaned, discriminative


def _build_candidate_record(inc: Incident) -> _CandidateRecord:
    created_at = ensure_utc(inc.created_at)
    score = inc.ai_risk_score
    threat = inc.threat_score or 0
    is_benign_low_risk = (
        (inc.category == "none")
        and (inc.ai_classification == "safe")
        and (score is not None and score < 35)
        and (threat < 35)
        and (inc.severity == IncidentSeverity.LOW)
    )

    cleaned_msg, disc_tokens = _normalize_message_for_similarity(inc.description)

    url_map: dict[str, NormalizedUrlInfo] = {}
    if not is_benign_low_risk:
        raw_candidates: list[str] = []
        if inc.suspicious_url:
            raw_candidates.append(inc.suspicious_url)
        inline_urls, _ = extract_urls_from_text(inc.description or "")
        raw_candidates.extend(inline_urls)
        for raw_u in raw_candidates:
            parsed = normalize_url_safely(raw_u)
            if parsed is not None and not parsed.is_major_allowlisted:
                url_map.setdefault(parsed.url_key, parsed)

    urls = list(url_map.values())
    url_keys = set(url_map.keys())
    host_keys = {item.hostname_key for item in urls}

    return _CandidateRecord(
        id=inc.id,
        reference=inc.reference,
        type=inc.type,
        category=inc.category,
        severity=inc.severity,
        status=inc.status,
        ai_risk_score=score,
        threat_score=inc.threat_score,
        ai_classification=inc.ai_classification,
        department_id=inc.department_id,
        department_name=inc.department.name if inc.department else None,
        created_at=created_at,
        is_benign_low_risk=is_benign_low_risk,
        urls=urls,
        url_keys=url_keys,
        host_keys=host_keys,
        cleaned_message=cleaned_msg,
        content_tokens=disc_tokens,
    )


def _compute_bounded_message_similarities(
    records: list[_CandidateRecord],
) -> dict[tuple[str, str], tuple[float, list[str]]]:
    """Run bounded TF-IDF cosine comparison only over substantive non-benign descriptions."""
    eligible = [
        rec
        for rec in records
        if not rec.is_benign_low_risk
        and len(rec.cleaned_message) >= MIN_CLEAN_MESSAGE_CHARS
        and len(set(rec.content_tokens)) >= MIN_CONTENT_TOKENS
    ]
    if len(eligible) < 2:
        return {}

    corpus = [" ".join(rec.content_tokens) for rec in eligible]
    vectorizer = TfidfVectorizer(
        ngram_range=(1, 2),
        min_df=2,
        max_features=500,
        norm="l2",
    )
    try:
        tfidf_matrix = vectorizer.fit_transform(corpus)
    except ValueError:
        return {}

    feature_names = vectorizer.get_feature_names_out()
    if len(feature_names) == 0:
        return {}

    sim_matrix = (tfidf_matrix @ tfidf_matrix.T).toarray()
    token_sets = [set(rec.content_tokens) for rec in eligible]

    pairs: dict[tuple[str, str], tuple[float, list[str]]] = {}
    n = len(eligible)
    for i in range(n):
        row_scores: list[tuple[float, int]] = []
        for j in range(n):
            if j == i:
                continue
            sim = float(sim_matrix[i, j])
            if sim >= MIN_MESSAGE_SIMILARITY:
                row_scores.append((sim, j))
        row_scores.sort(key=lambda item: item[0], reverse=True)
        for sim, j in row_scores[:MAX_SIMILARITY_NEIGHBORS]:
            if i > j:
                continue
            common_unigrams = sorted(token_sets[i] & token_sets[j])
            if len(common_unigrams) < MIN_SHARED_CONTENT_TERMS:
                continue

            row_i = tfidf_matrix[i].toarray()[0]
            row_j = tfidf_matrix[j].toarray()[0]
            overlap_products = [
                (float(row_i[k] * row_j[k]), str(feature_names[k]))
                for k in range(len(feature_names))
                if row_i[k] > 0.0 and row_j[k] > 0.0
            ]
            overlap_products.sort(key=lambda x: x[0], reverse=True)
            top_terms: list[str] = []
            for _score, term in overlap_products:
                if " " in term and len(top_terms) < 3:
                    top_terms.append(term)
            for _score, term in overlap_products:
                if " " not in term and term not in top_terms and len(top_terms) < 4:
                    top_terms.append(term)
            if not top_terms:
                top_terms = common_unigrams[:4]

            id_a, id_b = (
                (eligible[i].id, eligible[j].id)
                if eligible[i].id < eligible[j].id
                else (eligible[j].id, eligible[i].id)
            )
            pairs[(id_a, id_b)] = (round(sim, 3), top_terms)
    return pairs


def _confidence_from_score(score: int) -> CorrelationConfidence:
    if score >= 55:
        return "high"
    if score >= 30:
        return "medium"
    return "low"


def _evaluate_candidate_pairs(
    records: list[_CandidateRecord],
    msg_similarities: dict[tuple[str, str], tuple[float, list[str]]],
) -> dict[tuple[str, str], _PairCorrelation]:
    """Generate deduplicated pairwise evidence using inverted indicator indexes."""
    by_id = {rec.id: rec for rec in records}
    by_url: dict[str, list[str]] = defaultdict(list)
    by_host: dict[str, list[str]] = defaultdict(list)

    for rec in records:
        if rec.is_benign_low_risk:
            continue
        for url_key in rec.url_keys:
            by_url[url_key].append(rec.id)
        for host_key in rec.host_keys:
            by_host[host_key].append(rec.id)

    candidate_pairs: set[tuple[str, str]] = set(msg_similarities.keys())
    for inc_ids in list(by_url.values()) + list(by_host.values()):
        if len(inc_ids) < 2:
            continue
        # Bounded inverted bucket scan (skip abnormally giant generic single buckets cleanly)
        limited = sorted(inc_ids)[:60]
        for idx in range(len(limited)):
            for jdx in range(idx + 1, len(limited)):
                candidate_pairs.add((limited[idx], limited[jdx]))

    evaluated: dict[tuple[str, str], _PairCorrelation] = {}
    for id_a, id_b in sorted(candidate_pairs):
        rec_a = by_id[id_a]
        rec_b = by_id[id_b]
        if rec_a.is_benign_low_risk or rec_b.is_benign_low_risk:
            continue

        shared_urls = sorted(rec_a.url_keys & rec_b.url_keys)
        shared_hosts = sorted(rec_a.host_keys & rec_b.host_keys)
        sim_info = msg_similarities.get((id_a, id_b))
        sim_val = sim_info[0] if sim_info else 0.0
        shared_terms = sim_info[1] if sim_info else []

        evidence: list[EvidenceItem] = []
        total_weight = 0

        # Anti-double-counting: identical URL implies identical host, so score URL once cleanly.
        covered_hosts: set[str] = set()
        if shared_urls:
            total_weight += WEIGHT_IDENTICAL_URL
            first_url_host = normalize_url_safely(shared_urls[0])
            for url_str in shared_urls:
                parsed = normalize_url_safely(url_str)
                if parsed:
                    covered_hosts.add(parsed.hostname_key)
            evidence.append(
                EvidenceItem(
                    code="IDENTICAL_URL",
                    strength="strong",
                    weight=WEIGHT_IDENTICAL_URL,
                    explanation=(
                        f"Both reports reference the exact normalized URL "
                        f"{first_url_host.display_url if first_url_host else shared_urls[0]}."
                    ),
                    indicator_value=shared_urls[0],
                )
            )

        remaining_hosts = [h for h in shared_hosts if h not in covered_hosts]
        if remaining_hosts:
            total_weight += WEIGHT_SAME_HOST
            evidence.append(
                EvidenceItem(
                    code="SAME_HOST",
                    strength="supporting",
                    weight=WEIGHT_SAME_HOST,
                    explanation=(
                        f"Both reports contain the identical normalized hostname "
                        f"({remaining_hosts[0]})."
                    ),
                    indicator_value=remaining_hosts[0],
                )
            )

        if sim_val >= MIN_MESSAGE_SIMILARITY:
            msg_w = (
                WEIGHT_SIMILAR_MSG_STRONG
                if sim_val >= STRONG_MESSAGE_SIMILARITY
                else WEIGHT_SIMILAR_MSG_MODERATE
            )
            total_weight += msg_w
            terms_text = ", ".join(shared_terms[:3])
            evidence.append(
                EvidenceItem(
                    code="HIGH_MESSAGE_SIMILARITY",
                    strength="supporting",
                    weight=msg_w,
                    explanation=(
                        f"Descriptions share high lexical similarity (cosine {sim_val:.2f}) "
                        f"around key terms: {terms_text}."
                    ),
                    indicator_value=terms_text,
                )
            )

        if not evidence:
            continue

        hours_apart = abs((rec_a.created_at - rec_b.created_at).total_seconds()) / 3600.0
        temporal_phrase = ""
        if hours_apart <= 24.0:
            total_weight += WEIGHT_TEMPORAL_24H
            evidence.append(
                EvidenceItem(
                    code="TEMPORAL_PROXIMITY",
                    strength="contextual",
                    weight=WEIGHT_TEMPORAL_24H,
                    explanation="Both reports were submitted within 24 hours of each other.",
                )
            )
            temporal_phrase = " and were submitted within 24 hours"
        elif hours_apart <= 72.0:
            total_weight += WEIGHT_TEMPORAL_72H
            evidence.append(
                EvidenceItem(
                    code="TEMPORAL_PROXIMITY",
                    strength="contextual",
                    weight=WEIGHT_TEMPORAL_72H,
                    explanation="Both reports were submitted within 72 hours of each other.",
                )
            )
            temporal_phrase = " and were submitted within 72 hours"

        capped_score = min(100, total_weight)
        confidence = _confidence_from_score(capped_score)

        reasons_desc: list[str] = []
        if shared_urls:
            host_label = next(iter(covered_hosts), shared_urls[0])
            reasons_desc.append(f"share the identical normalized URL on {host_label}")
        elif remaining_hosts:
            reasons_desc.append(f"contain the same reported hostname ({remaining_hosts[0]})")
        if sim_val >= MIN_MESSAGE_SIMILARITY:
            reasons_desc.append(f"use similar phrasing ({', '.join(shared_terms[:2])})")

        explanation = (
            f"These reports {' and '.join(reasons_desc)}{temporal_phrase}."
        )

        # Campaign eligibility requires strong domain/URL overlap OR corroborated strong similarity.
        campaign_eligible = bool(shared_urls or remaining_hosts) or (
            sim_val >= 0.60
            and (rec_a.type == rec_b.type or hours_apart <= 72.0)
        )

        evaluated[(id_a, id_b)] = _PairCorrelation(
            id_a=id_a,
            id_b=id_b,
            score=capped_score,
            confidence=confidence,
            shared_url_keys=shared_urls,
            shared_host_keys=shared_hosts,
            message_similarity=sim_val,
            shared_terms=shared_terms,
            hours_apart=round(hours_apart, 1),
            evidence=evidence,
            explanation=explanation,
            campaign_eligible=campaign_eligible,
        )

    return evaluated


def _build_message_pattern_groups(
    records: list[_CandidateRecord],
    pair_map: dict[tuple[str, str], _PairCorrelation],
) -> list[tuple[str, str, list[str], list[str], str]]:
    """Build cohesive message-pattern groups via dense clique/core checks (no weak chains)."""
    by_id = {r.id: r for r in records}
    adj: dict[str, set[str]] = defaultdict(set)
    for (id_a, id_b), pair in pair_map.items():
        if pair.message_similarity >= MIN_MESSAGE_SIMILARITY and pair.score >= 30:
            adj[id_a].add(id_b)
            adj[id_b].add(id_a)

    visited: set[str] = set()
    groups: list[tuple[str, str, list[str], list[str], str]] = []

    for seed_id in sorted(adj.keys(), key=lambda x: len(adj[x]), reverse=True):
        if seed_id in visited:
            continue
        # Only keep cohesive neighborhoods directly tied to seed_id or mutual high overlap
        neighbors = [nid for nid in adj[seed_id] if nid not in visited]
        if not neighbors:
            continue
        members = sorted([seed_id] + neighbors)
        # Keep only members that share key terms with the majority of the group
        token_counts: Counter[str] = Counter()
        for mid in members:
            token_counts.update(set(by_id[mid].content_tokens))
        recurring_terms = [
            term for term, cnt in token_counts.most_common(6) if cnt >= 2
        ]
        if len(recurring_terms) < 2:
            continue

        for mid in members:
            visited.add(mid)

        top_terms = recurring_terms[:4]
        pattern_label = _derive_pattern_label(top_terms, [by_id[m] for m in members])
        pat_hash = hashlib.sha256(
            "|".join(sorted(top_terms)).encode("utf-8")
        ).hexdigest()[:10]
        pat_id = f"pat:{pat_hash}"
        explanation = (
            f"{len(members)} reports share recurring normalized message terms: "
            f"{', '.join(top_terms)}."
        )
        groups.append((pat_id, pattern_label, top_terms, members, explanation))

    return groups


def _derive_pattern_label(terms: list[str], recs: list[_CandidateRecord]) -> str:
    term_set = set(terms)
    joined = " ".join(term_set)
    if any(k in joined for k in ("scholarship", "grant", "merit", "fellowship")):
        return "Scholarship credential prompt pattern"
    if any(k in joined for k in ("tuition", "fee", "bursar", "stipend", "payment", "settlement")):
        return "Urgent fee or payment lure pattern"
    if any(k in joined for k in ("mailbox", "quota", "webmail", "sso", "login", "mfa", "password")):
        return "Account sign-in or quota warning pattern"
    if any(k in joined for k in ("voucher", "dean", "gift", "wire", "invoice")):
        return "Impersonation or payment transfer pattern"
    if recs and recs[0].category == "threat_harassment":
        return "Repeated intimidation wording pattern"
    return f"Shared phrasing: {', '.join(terms[:2])}"


def _derive_campaign_title(
    members: list[_CandidateRecord],
    shared_hosts: list[str],
    shared_terms: list[str],
) -> tuple[str, str]:
    vocab = " ".join(
        list(shared_hosts)
        + list(shared_terms)
        + [tok for m in members for tok in m.content_tokens[:10]]
    ).lower()

    if any(k in vocab for k in ("scholarship", "merit", "grant")):
        return (
            "Potential scholarship phishing campaign",
            "Credential harvesting targeting student scholarship announcements",
        )
    if any(k in vocab for k in ("tuition", "fee", "bursar", "stipend", "settlement")):
        return (
            "Repeated fee payment impersonation",
            "Financial urgency lures impersonating campus fee or stipend desks",
        )
    if any(k in vocab for k in ("mailbox", "webmail", "quota", "sso", "login", "mfa", "unrecognized")):
        return (
            "Related suspicious login notifications",
            "Correlated portal sign-in or mailbox quota lures across accounts",
        )
    if any(m.category == "threat_harassment" for m in members):
        return (
            "Related threatening message cluster",
            "Correlated harassment or intimidation reports",
        )
    if any(m.type == IncidentType.MALWARE for m in members):
        return (
            "Related suspicious attachment lures",
            "Correlated untrusted file or download indicators",
        )
    anchor = shared_hosts[0] if shared_hosts else (shared_terms[0] if shared_terms else "phishing")
    return (
        f"Potential {anchor} correlation cluster",
        "Correlated reports sharing high-confidence indicators",
    )


def _group_potential_campaigns(
    *,
    institution_id: str,
    records: list[_CandidateRecord],
    pair_map: dict[tuple[str, str], _PairCorrelation],
) -> list[tuple[CampaignDetail, list[str]]]:
    """Group cohesive campaign-eligible incidents while blocking weak transitive chaining."""
    by_id = {r.id: r for r in records}
    adj: dict[str, set[str]] = defaultdict(set)
    for (id_a, id_b), pair in pair_map.items():
        if pair.campaign_eligible:
            adj[id_a].add(id_b)
            adj[id_b].add(id_a)

    # First group cleanly by shared normalized host anchors (never merges disjoint domains without overlap)
    visited_global: set[str] = set()
    raw_components: list[list[str]] = []
    for start in sorted(adj.keys()):
        if start in visited_global:
            continue
        stack = [start]
        comp: list[str] = []
        visited_global.add(start)
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for nxt in sorted(adj[cur]):
                if nxt not in visited_global:
                    visited_global.add(nxt)
                    stack.append(nxt)
        if len(comp) >= 2:
            raw_components.append(sorted(comp))

    # Cohesion split: split any connected component if members form disjoint host-backed subclusters
    # only linked by a non-host bridge without strong shared evidence.
    cohesive_components: list[list[str]] = []
    for comp in raw_components:
        if len(comp) <= 2:
            cohesive_components.append(comp)
            continue
        # Check domain sub-anchors inside component; preserve bridges ONLY if strong cross-similarity >= 0.65
        strong_adj: dict[str, set[str]] = defaultdict(set)
        for idx in range(len(comp)):
            for jdx in range(idx + 1, len(comp)):
                a, b = comp[idx], comp[jdx]
                key = (a, b) if a < b else (b, a)
                p = pair_map.get(key)
                if not p:
                    continue
                if p.shared_url_keys or p.shared_host_keys or p.message_similarity >= 0.62:
                    strong_adj[a].add(b)
                    strong_adj[b].add(a)
        seen_sub: set[str] = set()
        for node_id in comp:
            if node_id in seen_sub:
                continue
            sub_stack = [node_id]
            sub_comp: list[str] = []
            seen_sub.add(node_id)
            while sub_stack:
                c = sub_stack.pop()
                sub_comp.append(c)
                for nxt in strong_adj[c]:
                    if nxt not in seen_sub:
                        seen_sub.add(nxt)
                        sub_stack.append(nxt)
            if len(sub_comp) >= 2:
                cohesive_components.append(sorted(sub_comp))

    campaigns: list[tuple[CampaignDetail, list[str]]] = []
    for member_ids in cohesive_components:
        members = [by_id[mid] for mid in member_ids]
        comp_pairs: list[_PairCorrelation] = []
        for i in range(len(member_ids)):
            for j in range(i + 1, len(member_ids)):
                key = (member_ids[i], member_ids[j])
                if key in pair_map:
                    comp_pairs.append(pair_map[key])

        max_pair_score = max((p.score for p in comp_pairs), default=0)
        if max_pair_score < 35:
            continue

        host_counts: Counter[str] = Counter()
        term_counts: Counter[str] = Counter()
        url_counts: Counter[str] = Counter()
        for m in members:
            host_counts.update(m.host_keys)
            url_counts.update(m.url_keys)
            term_counts.update(set(m.content_tokens))

        shared_hosts = [h for h, cnt in host_counts.most_common() if cnt >= 2]
        shared_urls = [u for u, cnt in url_counts.most_common() if cnt >= 2]
        shared_terms = [t for t, cnt in term_counts.most_common(6) if cnt >= 2]

        shared_indicators: list[str] = []
        for u in shared_urls[:3]:
            parsed = normalize_url_safely(u)
            shared_indicators.append(f"URL: {parsed.display_url if parsed else u}")
        for h in shared_hosts[:3]:
            shared_indicators.append(f"Domain: {h}")
        if shared_terms:
            shared_indicators.append(f"Terms: {', '.join(shared_terms[:4])}")

        depts = sorted({m.department_name for m in members if m.department_name})
        highest_risk = max((m.ai_risk_score for m in members if m.ai_risk_score is not None), default=None)
        highest_sev = max((_SEVERITY_RANK[m.severity] for m in members), default=1)
        earliest = min(m.created_at for m in members)
        latest = max(m.created_at for m in members)

        if (highest_risk is not None and highest_risk >= 80) or highest_sev >= 4 or len(depts) >= 3:
            priority: str = "high"
        elif (highest_risk is not None and highest_risk >= 55) or len(members) >= 3:
            priority = "medium"
        else:
            priority = "low"

        title, category_summary = _derive_campaign_title(members, shared_hosts, shared_terms)
        camp_hash = hashlib.sha256(
            f"{institution_id}|{'|'.join(member_ids)}".encode("utf-8")
        ).hexdigest()[:12]
        camp_id = f"camp_{camp_hash}"

        evidence_items: list[EvidenceItem] = []
        seen_ev_codes: set[tuple[str, str | None]] = set()
        for p in sorted(comp_pairs, key=lambda x: x.score, reverse=True):
            for ev in p.evidence:
                ev_key = (ev.code, ev.indicator_value)
                if ev_key in seen_ev_codes or len(evidence_items) >= 6:
                    continue
                seen_ev_codes.add(ev_key)
                evidence_items.append(ev)

        dept_text = "1 department" if len(depts) == 1 else f"{len(depts)} departments"
        inc_text = "1 incident" if len(members) == 1 else f"{len(members)} incidents"
        evidence_summary = (
            f"{inc_text} across {dept_text} linked via "
            f"{shared_indicators[0] if shared_indicators else 'recurring message patterns'}."
        )

        ref_items = [
            DomainIncidentRef(
                id=m.id,
                reference=m.reference,
                severity=m.severity,
                status=m.status,
                ai_risk_score=m.ai_risk_score,
                department_name=m.department_name,
                created_at=m.created_at,
                sanitized_url=m.urls[0].display_url if m.urls else None,
            )
            for m in sorted(members, key=lambda x: x.created_at, reverse=True)
        ]

        detail = CampaignDetail(
            id=camp_id,
            title=title,
            category_summary=category_summary,
            evidence_summary=evidence_summary,
            uncertainty_explanation=UNCERTAINTY_STATEMENT,
            investigation_priority=priority,  # type: ignore[arg-type]
            incident_count=len(members),
            department_count=len(depts),
            affected_departments=depts,
            highest_risk_score=highest_risk,
            earliest_report_at=earliest,
            latest_report_at=latest,
            shared_indicators=shared_indicators,
            relationship_evidence=evidence_items,
            related_incidents=ref_items,
        )
        campaigns.append((detail, member_ids))

    campaigns.sort(
        key=lambda item: (
            item[0].highest_risk_score or 0,
            item[0].incident_count,
            item[0].latest_report_at,
        ),
        reverse=True,
    )
    return campaigns


def _to_incident_node_detail(
    rec: _CandidateRecord,
    *,
    peer_links: list[RelatedIncidentBrief],
    camp_details: list[CampaignDetail],
    pattern_terms: list[str],
) -> IncidentNodeDetail:
    all_evidence: list[EvidenceItem] = []
    for link in peer_links:
        for ev in link.evidence:
            all_evidence.append(
                ev.model_copy(
                    update={
                        "related_incident_id": link.incident_id,
                        "related_incident_reference": link.reference,
                    }
                )
            )
    return IncidentNodeDetail(
        id=rec.id,
        reference=rec.reference,
        type=rec.type,
        category=rec.category,
        severity=rec.severity,
        status=rec.status,
        ai_risk_score=rec.ai_risk_score,
        threat_score=rec.threat_score,
        ai_classification=rec.ai_classification,
        department_id=rec.department_id,
        department_name=rec.department_name,
        created_at=rec.created_at,
        sanitized_domains=sorted(rec.host_keys),
        sanitized_urls=[u.display_url for u in rec.urls],
        pattern_terms=sorted(set(pattern_terms))[:6],
        related_incident_references=[link.reference for link in peer_links],
        related_incidents=peer_links,
        associated_campaign_ids=[c.id for c in camp_details],
        associated_campaign_titles=[c.title for c in camp_details],
        evidence=all_evidence[:12],
    )


def build_threat_graph(
    db: Session,
    *,
    institution_id: str,
    time_range: TimeRangeOption = "30d",
    department_id: str | None = None,
    severity: IncidentSeverity | None = None,
    status_filter: IncidentStatus | None = None,
    min_confidence: GraphMinConfidenceFilter = "all",
    search: str | None = None,
    include_incident_id: str | None = None,
) -> ThreatGraphResponse:
    """Compute bounded, institution-scoped Threat Correlation Graph offline."""
    norm_search = (search or "").strip()
    cache_key = (
        institution_id,
        time_range,
        department_id or "",
        severity.value if severity else "",
        status_filter.value if status_filter else "",
        min_confidence,
        norm_search.lower(),
        include_incident_id or "",
    )
    now_mono = time.monotonic()
    with _CACHE_LOCK:
        cached = _GRAPH_CACHE.get(cache_key)
        if cached and (now_mono - cached[0]) < CACHE_TTL_SECONDS:
            return cached[1]

    now = utc_now()
    cutoff = now - TIME_RANGE_DELTAS[time_range]

    base_filters = [
        Incident.institution_id == institution_id,
        Incident.created_at >= cutoff,
    ]
    if department_id:
        base_filters.append(Incident.department_id == department_id)
    if severity:
        base_filters.append(Incident.severity == severity)
    if status_filter:
        base_filters.append(Incident.status == status_filter)

    total_matching = int(
        db.scalar(select(func.count(Incident.id)).where(*base_filters)) or 0
    )

    rows = list(
        db.scalars(
            select(Incident)
            .options(selectinload(Incident.department))
            .where(*base_filters)
            .order_by(Incident.created_at.desc())
            .limit(MAX_CANDIDATE_INCIDENTS)
        ).all()
    )

    # Ensure single-incident neighborhood inspection includes target if it exists in institution
    if include_incident_id and all(r.id != include_incident_id for r in rows):
        target_row = db.scalar(
            select(Incident)
            .options(selectinload(Incident.department))
            .where(
                Incident.id == include_incident_id,
                Incident.institution_id == institution_id,
            )
        )
        if target_row is not None:
            rows.append(target_row)

    truncated_reasons: list[str] = []
    if total_matching > MAX_CANDIDATE_INCIDENTS:
        truncated_reasons.append(
            f"Candidate analysis capped at the most recent {MAX_CANDIDATE_INCIDENTS} of {total_matching} matching incidents."
        )

    records = [_build_candidate_record(row) for row in rows]
    by_id = {rec.id: rec for rec in records}

    msg_similarities = _compute_bounded_message_similarities(records)
    raw_pair_map = _evaluate_candidate_pairs(records, msg_similarities)

    # Filter pairs by requested confidence threshold.
    min_rank = 1 if min_confidence == "all" else _CONFIDENCE_RANK[min_confidence]
    pair_map = {
        k: v for k, v in raw_pair_map.items() if _CONFIDENCE_RANK[v.confidence] >= min_rank
    }

    pattern_groups = _build_message_pattern_groups(records, pair_map)
    campaigns_with_members = _group_potential_campaigns(
        institution_id=institution_id,
        records=records,
        pair_map=pair_map,
    )

    # Identify incident -> shared domains & pattern memberships
    domain_members: dict[str, list[str]] = defaultdict(list)
    for rec in records:
        if rec.is_benign_low_risk:
            continue
        for h in rec.host_keys:
            domain_members[h].append(rec.id)

    shared_hosts = {h: sorted(ids) for h, ids in domain_members.items() if len(ids) >= 2}

    # Build lookup of peers, campaigns, and pattern terms per incident
    peers_by_inc: dict[str, list[RelatedIncidentBrief]] = defaultdict(list)
    for (id_a, id_b), pair in pair_map.items():
        rec_a = by_id[id_a]
        rec_b = by_id[id_b]
        indicators: list[str] = []
        for u in pair.shared_url_keys[:2]:
            p = normalize_url_safely(u)
            indicators.append(p.display_url if p else u)
        for h in pair.shared_host_keys[:2]:
            if h not in indicators:
                indicators.append(h)
        if pair.shared_terms:
            indicators.append(f"Terms: {', '.join(pair.shared_terms[:3])}")

        peers_by_inc[id_a].append(
            RelatedIncidentBrief(
                incident_id=rec_b.id,
                reference=rec_b.reference,
                type=rec_b.type,
                category=rec_b.category,
                severity=rec_b.severity,
                status=rec_b.status,
                ai_risk_score=rec_b.ai_risk_score,
                department_name=rec_b.department_name,
                created_at=rec_b.created_at,
                confidence=pair.confidence,
                relationship_score=pair.score,
                shared_indicators=indicators,
                explanation=pair.explanation,
                evidence=pair.evidence,
            )
        )
        peers_by_inc[id_b].append(
            RelatedIncidentBrief(
                incident_id=rec_a.id,
                reference=rec_a.reference,
                type=rec_a.type,
                category=rec_a.category,
                severity=rec_a.severity,
                status=rec_a.status,
                ai_risk_score=rec_a.ai_risk_score,
                department_name=rec_a.department_name,
                created_at=rec_a.created_at,
                confidence=pair.confidence,
                relationship_score=pair.score,
                shared_indicators=indicators,
                explanation=pair.explanation,
                evidence=pair.evidence,
            )
        )

    for inc_id in peers_by_inc:
        peers_by_inc[inc_id].sort(key=lambda p: p.relationship_score, reverse=True)

    campaigns_by_inc: dict[str, list[CampaignDetail]] = defaultdict(list)
    for camp, m_ids in campaigns_with_members:
        for mid in m_ids:
            campaigns_by_inc[mid].append(camp)

    patterns_by_inc: dict[str, list[str]] = defaultdict(list)
    for _pid, _plabel, terms, m_ids, _expl in pattern_groups:
        for mid in m_ids:
            patterns_by_inc[mid].extend(terms)

    # Correlated incident IDs participate in >=1 qualifying relationship, shared domain, pattern, or campaign
    correlated_ids: set[str] = set(peers_by_inc.keys())
    for ids in shared_hosts.values():
        correlated_ids.update(ids)
    for _pid, _plabel, _terms, m_ids, _expl in pattern_groups:
        correlated_ids.update(m_ids)
    for _camp, m_ids in campaigns_with_members:
        correlated_ids.update(m_ids)

    # Determine visible incidents (respecting optional search query without dropping 1-hop context)
    visible_inc_ids: set[str] = set(correlated_ids)
    if norm_search:
        q = norm_search.lower()
        matched_ids: set[str] = set()
        for rec in records:
            if (
                q in rec.reference.lower()
                or any(q in h.lower() for h in rec.host_keys)
                or any(q in u.display_url.lower() for u in rec.urls)
                or (rec.department_name and q in rec.department_name.lower())
                or any(q in c.title.lower() for c in campaigns_by_inc.get(rec.id, []))
            ):
                matched_ids.add(rec.id)
        expanded: set[str] = set(matched_ids)
        for mid in matched_ids:
            for peer in peers_by_inc.get(mid, []):
                expanded.add(peer.incident_id)
            for camp in campaigns_by_inc.get(mid, []):
                for ref_item in camp.related_incidents:
                    expanded.add(ref_item.id)
        visible_inc_ids = expanded
    elif include_incident_id and include_incident_id in by_id:
        visible_inc_ids.add(include_incident_id)

    # Sort correlated incidents by priority so node/edge caps preserve highest-value clusters first
    ordered_visible_incs = sorted(
        (by_id[iid] for iid in visible_inc_ids if iid in by_id),
        key=lambda r: (
            len(peers_by_inc.get(r.id, [])),
            _SEVERITY_RANK[r.severity],
            r.ai_risk_score or 0,
            r.created_at,
        ),
        reverse=True,
    )

    isolated_details = [
        _to_incident_node_detail(
            rec,
            peer_links=[],
            camp_details=[],
            pattern_terms=[],
        )
        for rec in records
        if rec.id not in correlated_ids
    ][:50]

    # Assemble typed nodes & edges carefully under MAX_VISIBLE_NODES and MAX_VISIBLE_EDGES
    nodes: dict[str, GraphNode] = {}
    edges: list[GraphEdge] = []
    seen_edge_ids: set[str] = set()

    def _add_node(node: GraphNode) -> bool:
        if node.id in nodes:
            return True
        if len(nodes) >= MAX_VISIBLE_NODES:
            if f"Visible node count limited to {MAX_VISIBLE_NODES} nodes." not in truncated_reasons:
                truncated_reasons.append(f"Visible node count limited to {MAX_VISIBLE_NODES} nodes.")
            return False
        nodes[node.id] = node
        return True

    def _add_edge(edge: GraphEdge) -> bool:
        if edge.id in seen_edge_ids:
            return True
        if edge.source not in nodes or edge.target not in nodes:
            return False
        if len(edges) >= MAX_VISIBLE_EDGES:
            if f"Visible relationship edges limited to {MAX_VISIBLE_EDGES}." not in truncated_reasons:
                truncated_reasons.append(f"Visible relationship edges limited to {MAX_VISIBLE_EDGES}.")
            return False
        seen_edge_ids.add(edge.id)
        edges.append(edge)
        return True

    # 1. Add Campaign nodes first (high visual hierarchy anchors)
    visible_campaigns: list[CampaignDetail] = []
    for camp, m_ids in campaigns_with_members:
        if not (set(m_ids) & visible_inc_ids):
            continue
        visible_campaigns.append(camp)
        _add_node(
            GraphNode(
                id=camp.id,
                type="potential_campaign",
                label=camp.title,
                subtitle=f"Potential campaign · {camp.incident_count} reports",
                importance=min(10, 5 + camp.incident_count),
                campaign=camp,
            )
        )

    # 2. Add Shared Domain nodes relevant to visible incidents
    visible_domains: dict[str, DomainNodeDetail] = {}
    for host_key, member_ids in sorted(
        shared_hosts.items(), key=lambda x: len(x[1]), reverse=True
    ):
        scoped_ids = [mid for mid in member_ids if mid in visible_inc_ids]
        if len(scoped_ids) < 2:
            continue
        m_recs = [by_id[mid] for mid in scoped_ids]
        dept_names = sorted({m.department_name for m in m_recs if m.department_name})
        sample_urls = sorted(
            {
                u.display_url
                for m in m_recs
                for u in m.urls
                if u.hostname_key == host_key
            }
        )[:6]
        highest_risk = max((m.ai_risk_score for m in m_recs if m.ai_risk_score is not None), default=None)
        dom_detail = DomainNodeDetail(
            hostname=host_key,
            incident_count=len(m_recs),
            highest_risk_score=highest_risk,
            department_names=dept_names,
            earliest_report_at=min(m.created_at for m in m_recs),
            latest_report_at=max(m.created_at for m in m_recs),
            sanitized_urls=sample_urls,
            related_incidents=[
                DomainIncidentRef(
                    id=m.id,
                    reference=m.reference,
                    severity=m.severity,
                    status=m.status,
                    ai_risk_score=m.ai_risk_score,
                    department_name=m.department_name,
                    created_at=m.created_at,
                    sanitized_url=next(
                        (u.display_url for u in m.urls if u.hostname_key == host_key),
                        None,
                    ),
                )
                for m in sorted(m_recs, key=lambda x: x.created_at, reverse=True)
            ],
        )
        dom_node_id = f"dom:{host_key}"
        if _add_node(
            GraphNode(
                id=dom_node_id,
                type="domain",
                label=host_key,
                subtitle=f"{len(m_recs)} incidents",
                importance=min(9, 4 + len(m_recs)),
                domain=dom_detail,
            )
        ):
            visible_domains[host_key] = dom_detail

    # 3. Add Shared Message Pattern nodes relevant to visible incidents
    visible_patterns: list[tuple[str, str, list[str], list[str], str]] = []
    for pat_id, pat_label, terms, member_ids, pat_expl in pattern_groups:
        scoped_ids = [mid for mid in member_ids if mid in visible_inc_ids]
        if len(scoped_ids) < 2:
            continue
        m_recs = [by_id[mid] for mid in scoped_ids]
        dept_names = sorted({m.department_name for m in m_recs if m.department_name})
        pat_detail = MessagePatternNodeDetail(
            pattern_id=pat_id,
            label=pat_label,
            key_terms=terms,
            incident_count=len(m_recs),
            department_names=dept_names,
            earliest_report_at=min(m.created_at for m in m_recs),
            latest_report_at=max(m.created_at for m in m_recs),
            explanation=pat_expl,
            related_incidents=[
                DomainIncidentRef(
                    id=m.id,
                    reference=m.reference,
                    severity=m.severity,
                    status=m.status,
                    ai_risk_score=m.ai_risk_score,
                    department_name=m.department_name,
                    created_at=m.created_at,
                    sanitized_url=m.urls[0].display_url if m.urls else None,
                )
                for m in sorted(m_recs, key=lambda x: x.created_at, reverse=True)
            ],
        )
        if _add_node(
            GraphNode(
                id=pat_id,
                type="message_pattern",
                label=pat_label,
                subtitle=f"{len(m_recs)} reports · {', '.join(terms[:2])}",
                importance=min(8, 3 + len(m_recs)),
                message_pattern=pat_detail,
            )
        ):
            visible_patterns.append((pat_id, pat_label, terms, scoped_ids, pat_expl))

    # 4. Add Incident nodes and Department nodes
    dept_inc_map: dict[str, list[_CandidateRecord]] = defaultdict(list)
    visible_inc_node_ids: set[str] = set()
    for rec in ordered_visible_incs:
        inc_node_id = f"inc:{rec.id}"
        detail = _to_incident_node_detail(
            rec,
            peer_links=peers_by_inc.get(rec.id, []),
            camp_details=campaigns_by_inc.get(rec.id, []),
            pattern_terms=patterns_by_inc.get(rec.id, []),
        )
        importance = min(9, 3 + _SEVERITY_RANK[rec.severity] + min(2, len(detail.related_incidents)))
        if _add_node(
            GraphNode(
                id=inc_node_id,
                type="incident",
                label=rec.reference,
                subtitle=f"{rec.severity.value} · {rec.department_name or 'General'}",
                importance=importance,
                incident=detail,
            )
        ):
            visible_inc_node_ids.add(rec.id)
            if rec.department_id and rec.department_name:
                dept_inc_map[rec.department_id].append(rec)

    for dept_id, d_recs in sorted(
        dept_inc_map.items(), key=lambda x: len(x[1]), reverse=True
    ):
        dept_name = d_recs[0].department_name or "Department"
        dept_camp_ids = {
            c.id for r in d_recs for c in campaigns_by_inc.get(r.id, [])
        }
        highest_sev = max(d_recs, key=lambda r: _SEVERITY_RANK[r.severity]).severity
        highest_risk = max((r.ai_risk_score for r in d_recs if r.ai_risk_score is not None), default=None)
        dept_detail = DepartmentNodeDetail(
            id=dept_id,
            name=dept_name,
            incident_count=len(d_recs),
            highest_severity=highest_sev,
            highest_risk_score=highest_risk,
            campaign_count=len(dept_camp_ids),
            related_incidents=[
                DomainIncidentRef(
                    id=r.id,
                    reference=r.reference,
                    severity=r.severity,
                    status=r.status,
                    ai_risk_score=r.ai_risk_score,
                    department_name=r.department_name,
                    created_at=r.created_at,
                    sanitized_url=r.urls[0].display_url if r.urls else None,
                )
                for r in sorted(d_recs, key=lambda x: x.created_at, reverse=True)
            ],
        )
        _add_node(
            GraphNode(
                id=f"dept:{dept_id}",
                type="department",
                label=dept_name,
                subtitle=f"{len(d_recs)} related incidents",
                importance=min(8, 3 + len(d_recs)),
                department=dept_detail,
            )
        )

    # 5. Wire Edges in priority order: URL/Domain -> Campaign -> Message Pattern -> Department
    # Precompute whether a (inc, host) has an identical-URL peer overlap to pick shares_url vs shares_domain cleanly.
    inc_host_has_exact_url_match: set[tuple[str, str]] = set()
    for (id_a, id_b), pair in pair_map.items():
        for u_key in pair.shared_url_keys:
            parsed = normalize_url_safely(u_key)
            if parsed:
                inc_host_has_exact_url_match.add((id_a, parsed.hostname_key))
                inc_host_has_exact_url_match.add((id_b, parsed.hostname_key))

    for host_key in visible_domains:
        dom_node_id = f"dom:{host_key}"
        for inc_id in shared_hosts.get(host_key, []):
            if inc_id not in visible_inc_node_ids:
                continue
            rec = by_id[inc_id]
            exact_url = (inc_id, host_key) in inc_host_has_exact_url_match
            matching_peers = [
                p for p in peers_by_inc.get(inc_id, []) if host_key in " ".join(p.shared_indicators)
            ]
            edge_conf: CorrelationConfidence = "high" if exact_url else (
                matching_peers[0].confidence if matching_peers else "medium"
            )
            edge_score = WEIGHT_IDENTICAL_URL if exact_url else WEIGHT_SAME_HOST
            sample_disp = next(
                (u.display_url for u in rec.urls if u.hostname_key == host_key),
                host_key,
            )
            explanation = (
                f"{rec.reference} shares the identical normalized URL ({sample_disp}) with other institution reports."
                if exact_url
                else f"{rec.reference} references the shared reported hostname {host_key}."
            )
            ev = EvidenceItem(
                code="IDENTICAL_URL" if exact_url else "SAME_HOST",
                strength="strong" if exact_url else "supporting",
                weight=edge_score,
                explanation=explanation,
                indicator_value=sample_disp,
            )
            _add_edge(
                GraphEdge(
                    id=f"edge:inc:{inc_id}->dom:{host_key}",
                    source=f"inc:{inc_id}",
                    target=dom_node_id,
                    type="shares_url" if exact_url else "shares_domain",
                    label="Shares reported URL" if exact_url else "Shares reported domain",
                    confidence=edge_conf,
                    score=edge_score,
                    explanation=explanation,
                    evidence=[ev],
                )
            )

    for camp in visible_campaigns:
        for ref_item in camp.related_incidents:
            if ref_item.id not in visible_inc_node_ids:
                continue
            _add_edge(
                GraphEdge(
                    id=f"edge:inc:{ref_item.id}->camp:{camp.id}",
                    source=f"inc:{ref_item.id}",
                    target=camp.id,
                    type="associated_with_campaign",
                    label="Associated with potential campaign",
                    confidence="high" if camp.investigation_priority == "high" else "medium",
                    score=70 if camp.investigation_priority == "high" else 50,
                    explanation=f"{ref_item.reference} is grouped into {camp.title} ({camp.evidence_summary})",
                    evidence=camp.relationship_evidence[:2],
                )
            )

    for pat_id, pat_label, terms, member_ids, pat_expl in visible_patterns:
        for inc_id in member_ids:
            if inc_id not in visible_inc_node_ids:
                continue
            rec = by_id[inc_id]
            top_peer = next(
                (p for p in peers_by_inc.get(inc_id, []) if any(ev.code == "HIGH_MESSAGE_SIMILARITY" for ev in p.evidence)),
                None,
            )
            score_val = top_peer.relationship_score if top_peer else WEIGHT_SIMILAR_MSG_MODERATE
            _add_edge(
                GraphEdge(
                    id=f"edge:inc:{inc_id}->{pat_id}",
                    source=f"inc:{inc_id}",
                    target=pat_id,
                    type="similar_message",
                    label="Similar reported message",
                    confidence=top_peer.confidence if top_peer else "medium",
                    score=score_val,
                    explanation=f"{rec.reference} matches message pattern '{pat_label}' ({pat_expl})",
                    evidence=[
                        EvidenceItem(
                            code="HIGH_MESSAGE_SIMILARITY",
                            strength="supporting",
                            weight=score_val,
                            explanation=pat_expl,
                            indicator_value=", ".join(terms[:3]),
                        )
                    ],
                )
            )

    for dept_id, d_recs in dept_inc_map.items():
        dept_node_id = f"dept:{dept_id}"
        for rec in d_recs:
            _add_edge(
                GraphEdge(
                    id=f"edge:inc:{rec.id}->dept:{dept_id}",
                    source=f"inc:{rec.id}",
                    target=dept_node_id,
                    type="belongs_to_department",
                    label="Belongs to department",
                    confidence="medium",
                    score=10,
                    explanation=(
                        f"{rec.reference} was reported under the {rec.department_name} department "
                        "(contextual grouping; department alone is never sufficient for correlation)."
                    ),
                    evidence=[
                        EvidenceItem(
                            code="STRUCTURAL_MEMBERSHIP",
                            strength="structural",
                            weight=0,
                            explanation="Same department alone does not create threat correlation.",
                            indicator_value=rec.department_name,
                        )
                    ],
                )
            )

    visible_related_count = len(visible_inc_node_ids & correlated_ids)
    shared_indicator_count = len(visible_domains) + len(visible_patterns)
    affected_dept_count = len(dept_inc_map)

    summary = ThreatGraphSummary(
        related_incidents=visible_related_count,
        shared_indicators=shared_indicator_count,
        potential_campaigns=len(visible_campaigns),
        affected_departments=affected_dept_count,
        total_matching_incidents=total_matching,
        isolated_incidents=max(0, len(records) - len(correlated_ids)),
        candidate_limit=MAX_CANDIDATE_INCIDENTS,
        node_limit=MAX_VISIBLE_NODES,
        edge_limit=MAX_VISIBLE_EDGES,
        truncated_reasons=truncated_reasons,
        disclaimer=CORRELATION_DISCLAIMER,
    )

    result = ThreatGraphResponse(
        nodes=list(nodes.values()),
        edges=edges,
        campaigns=visible_campaigns,
        isolated_incidents=isolated_details,
        summary=summary,
        filters=ThreatGraphFilters(
            time_range=time_range,
            department_id=department_id,
            severity=severity,
            status=status_filter,
            min_confidence=min_confidence,
            search=norm_search or None,
        ),
        generated_at=now,
        truncated=bool(truncated_reasons),
        total_matching_incidents=total_matching,
    )

    with _CACHE_LOCK:
        if len(_GRAPH_CACHE) >= CACHE_MAX_ENTRIES:
            oldest_key = min(_GRAPH_CACHE.items(), key=lambda kv: kv[1][0])[0]
            _GRAPH_CACHE.pop(oldest_key, None)
        _GRAPH_CACHE[cache_key] = (now_mono, result)

    return result


def get_threat_graph_summary(
    db: Session,
    *,
    institution_id: str,
    time_range: TimeRangeOption = "30d",
    department_id: str | None = None,
    severity: IncidentSeverity | None = None,
    status_filter: IncidentStatus | None = None,
    min_confidence: GraphMinConfidenceFilter = "all",
) -> ThreatGraphSummaryResponse:
    """Return compact filtered graph metrics and top potential campaigns."""
    graph = build_threat_graph(
        db,
        institution_id=institution_id,
        time_range=time_range,
        department_id=department_id,
        severity=severity,
        status_filter=status_filter,
        min_confidence=min_confidence,
    )
    return ThreatGraphSummaryResponse(
        summary=graph.summary,
        top_campaigns=graph.campaigns[:5],
        filters=graph.filters,
        generated_at=graph.generated_at,
    )


def get_incident_correlation(
    db: Session,
    *,
    incident_id: str,
    institution_scope: str,
    time_range: TimeRangeOption = "90d",
) -> IncidentCorrelationResponse:
    """Return structured correlation evidence for one institution-scoped incident (reusable by M5)."""
    inc = require_institution_record(
        db.scalar(
            select(Incident)
            .options(selectinload(Incident.department))
            .where(Incident.id == incident_id)
        ),
        institution_scope,
        detail="Incident not found.",
    )
    graph = build_threat_graph(
        db,
        institution_id=inc.institution_id,
        time_range=time_range,
        include_incident_id=inc.id,
    )

    inc_node = next(
        (n for n in graph.nodes if n.id == f"inc:{inc.id}" and n.incident is not None),
        None,
    )
    if inc_node is not None and inc_node.incident is not None:
        inc_detail = inc_node.incident
    else:
        rec = _build_candidate_record(inc)
        inc_detail = _to_incident_node_detail(
            rec, peer_links=[], camp_details=[], pattern_terms=[]
        )

    shared_doms = [
        n.domain
        for n in graph.nodes
        if n.type == "domain"
        and n.domain is not None
        and any(r.id == inc.id for r in n.domain.related_incidents)
    ]
    shared_pats = [
        n.message_pattern
        for n in graph.nodes
        if n.type == "message_pattern"
        and n.message_pattern is not None
        and any(r.id == inc.id for r in n.message_pattern.related_incidents)
    ]
    associated_camps = [
        camp
        for camp in graph.campaigns
        if any(r.id == inc.id for r in camp.related_incidents)
    ]

    return IncidentCorrelationResponse(
        incident=inc_detail,
        direct_relationships=inc_detail.related_incidents,
        shared_domains=shared_doms,
        shared_patterns=shared_pats,
        associated_campaigns=associated_camps,
        limitations=CORRELATION_DISCLAIMER,
        generated_at=graph.generated_at,
    )


def get_campaign_correlation(
    db: Session,
    *,
    campaign_id: str,
    institution_scope: str,
    time_range: TimeRangeOption = "30d",
) -> CampaignCorrelationResponse:
    """Return detailed explainable evidence for one institution-scoped potential campaign."""
    graph = build_threat_graph(
        db,
        institution_id=institution_scope,
        time_range=time_range,
    )
    campaign = next((c for c in graph.campaigns if c.id == campaign_id), None)
    if campaign is None and time_range != "90d":
        graph = build_threat_graph(
            db,
            institution_id=institution_scope,
            time_range="90d",
        )
        campaign = next((c for c in graph.campaigns if c.id == campaign_id), None)

    if campaign is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Potential campaign not found.",
        )

    member_ids = {r.id for r in campaign.related_incidents}
    seen_pairs: set[tuple[str, str]] = set()
    pairwise_links: list[RelatedIncidentBrief] = []
    for node in graph.nodes:
        if node.type != "incident" or node.incident is None:
            continue
        if node.incident.id not in member_ids:
            continue
        for rel in node.incident.related_incidents:
            if rel.incident_id not in member_ids:
                continue
            pair_key = (
                (node.incident.id, rel.incident_id)
                if node.incident.id < rel.incident_id
                else (rel.incident_id, node.incident.id)
            )
            if pair_key in seen_pairs:
                continue
            seen_pairs.add(pair_key)
            pairwise_links.append(rel)

    pairwise_links.sort(key=lambda p: p.relationship_score, reverse=True)
    return CampaignCorrelationResponse(
        campaign=campaign,
        pairwise_links=pairwise_links,
        limitations=UNCERTAINTY_STATEMENT,
        generated_at=graph.generated_at,
    )
