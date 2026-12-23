"""Threat analysis engine combining ML probabilities, scam rules, URL extraction, and threat detection.

SAFETY INVARIANTS:
- NEVER fetch, resolve, open, or visit submitted URLs.
- All URL parsing is purely lexical via ``app.ml.features`` (query & fragment excluded
  from length, digit, punctuation, and keyword rules).
- Outputs (``category``, ``risk_score``, ``threat_score``, ``classification``) are automated
  advisory estimates only and NEVER trigger automatic actions without admin approval.
"""

from __future__ import annotations

import ctypes
from ctypes import wintypes
import hashlib
import logging
import re
import threading
from pathlib import Path
from typing import Any, Literal, Sequence
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field

from app.core.config import settings
from app.ml.features import (
    FEATURE_NAMES,
    LONG_PATH_THRESHOLD,
    UrlInspection,
    extract_feature_vector,
    inspect_url_lexically,
)

logger = logging.getLogger(__name__)

MAX_INPUT_LENGTH = 10_000
DEFAULT_MODELS_DIR = Path(__file__).resolve().parents[1] / "ml" / "models"


def get_models_dir() -> Path:
    """Resolve ML model artifact directory (ML_MODELS_DIR override when set)."""
    configured = settings.ML_MODELS_DIR.strip()
    if configured:
        return Path(configured).resolve()
    return DEFAULT_MODELS_DIR

DISCLAIMER_TEXT = (
    "Automated estimate combining pattern rules and machine learning. "
    "Treat results as advisory guidance only; an authorized administrator must approve actions."
)

# Scam/phishing classification thresholds (0..34 safe, 35..69 suspicious, 70..100 phishing).
SAFE_MAX_SCORE = 34
SUSPICIOUS_MAX_SCORE = 69

# Threat/harassment thresholds (35..59 concerning, 60..100 threatening).
THREAT_CONCERNING_MIN = 35
THREAT_THREATENING_MIN = 60
DIRECT_THREAT_MIN_SCORE = 65

# Blend weights (50% ML probability, 50% deterministic scam rule score).
ML_SCORE_WEIGHT = 0.50
RULE_SCORE_WEIGHT = 0.50

AnalysisCategory = Literal["scam_phishing", "threat_harassment", "none"]
AnalysisClassification = Literal[
    "safe",
    "suspicious",
    "phishing",
    "concerning",
    "threatening",
]


class AnalysisSignal(BaseModel):
    """Single interpretable signal contributing to a threat assessment."""

    model_config = ConfigDict(extra="forbid")

    code: str
    label: str
    weight: int = Field(ge=0, le=100)
    evidence: str
    source: Literal["message", "url", "threat"] | None = None


class AnalysisResult(BaseModel):
    """Typed output returned by URL, message, and combined threat analysis."""

    model_config = ConfigDict(extra="forbid")

    target_type: Literal["url", "message", "combined"]
    category: AnalysisCategory = "none"
    risk_score: int = Field(ge=0, le=100)
    threat_score: int = Field(default=0, ge=0, le=100)
    classification: AnalysisClassification
    ml_probability: float | None = Field(default=None, ge=0.0, le=1.0)
    signals: list[AnalysisSignal] = Field(default_factory=list)
    recommendations: list[str] = Field(default_factory=list)
    model_version: str
    threat_model_version: str = "rules-only"
    disclaimer: str = DISCLAIMER_TEXT
    truncated: bool = False
    warnings: list[str] = Field(default_factory=list)


_SCAM_RECOMMENDATIONS: dict[Literal["safe", "suspicious", "phishing"], list[str]] = {
    "safe": [
        "No strong threat indicators were detected, but still verify unexpected requests before sharing sensitive details.",
        "Confirm unusual requests through an official campus directory or known phone number.",
    ],
    "suspicious": [
        "Do not open embedded links, send money, or share account codes until an administrator or IT helpdesk verifies this report.",
        "Avoid entering campus credentials, banking details, or one-time codes from this message.",
    ],
    "phishing": [
        "Do not click links, reply, send money, or download attachments from this content.",
        "Submit or escalate this report to campus security immediately so others can be alerted.",
        "If you already entered credentials or paid, change your campus password and contact IT helpdesk.",
    ],
}

_THREAT_RECOMMENDATIONS: list[str] = [
    "Do not engage with, reply to, or provoke the sender.",
    "Take a screenshot and keep the original message and sender details as evidence.",
    "Report this to a campus administrator through the incident reporting form.",
    "If you feel you are in immediate danger, contact local emergency services (112 in India) or campus security.",
]

_SIGNAL_RECOMMENDATIONS: dict[str, str] = {
    "URL_IP_HOST": "Legitimate campus services use institutional domain names rather than raw IP addresses.",
    "URL_AT_SYMBOL": "URLs containing '@' can hide the real destination host after the '@' symbol.",
    "URL_PUNYCODE": "Internationalized punycode ('xn--') domains can imitate trusted campus domain spelling.",
    "URL_SHORTENER": "Shortened links obscure the final host; treat unverified short links cautiously.",
    "URL_SUSPICIOUS_KEYWORDS": "Sign in to campus portals only through bookmarks or official university directories.",
    "URL_BRAND_MISMATCH": "Verify the exact registered domain before entering passwords or personal details.",
    "MSG_CREDENTIALS_OTP": "Campus IT staff and administrators will never ask for your password, card CVV, or OTP code.",
    "MSG_MONEY_REQUEST": "Never send money, transfers, or fees to unverified individuals over messages.",
    "MSG_GIFT_CARD_CRYPTO": "Requests for gift cards, crypto wallets, or immediate UPI transfers are common campus scams.",
    "MSG_URGENCY": "Scams create artificial deadlines to rush decisions; verify urgency independently.",
    "MSG_AUTHORITY_IMPERSONATION": "Confirm messages claiming to come from the Principal, HOD, IT helpdesk, or banks via official directories.",
    "MSG_FEE_FOR_OPPORTUNITY": "Legitimate campus scholarships and internships never ask you to transfer personal fees to private accounts.",
    "MSG_PRIZE_LOTTERY": "Verify unexpected prizes, lotteries, or refunds before sending money or personal details.",
    "MSG_FAKE_INVOICE": "Confirm billing or invoice notices directly through your official student portal.",
    "MSG_UNUSUAL_ATTACHMENT": "Do not open unexpected archives, scripts, or macro-enabled documents without IT review.",
    "MSG_LINK_MISMATCH": "The displayed link text does not match the actual destination domain.",
}

_MARKDOWN_LINK_RE = re.compile(r"\[([^\]]{1,250})\]\((https?://[^\s)]+)\)", re.IGNORECASE)
_HTML_LINK_RE = re.compile(
    r"""<a\b[^>]*href\s*=\s*["'](https?://[^"']+)["'][^>]*>(.*?)</a>""",
    re.IGNORECASE | re.DOTALL,
)
# Matches explicit http(s)://... URLs or bare www.host.tld... links.
_EXTRACT_URL_RE = re.compile(
    r"""(?:https?://[^\s<>()"']+|(?<![a-zA-Z0-9./:-])www\.[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+(?::\d{1,5})?(?:[/?#][^\s<>()"']*)?)""",
    re.IGNORECASE,
)
_INLINE_URL_RE = re.compile(r"https?://[^\s<>()\"']+", re.IGNORECASE)
_DOMAIN_LIKE_RE = re.compile(r"\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b", re.IGNORECASE)

# ---------------------------------------------------------------------------
# Scam & Phishing Message Rule Patterns (Weights documented in docs/PROJECT_CONTEXT.md)
# ---------------------------------------------------------------------------
_CURRENCY_TOKEN = (
    r"(?:usd|inr|rs\.?|rupees?|dollars?|eur|gbp|usdt|btc|\$|₹|€|£)"
)
_AMOUNT_WITH_CURRENCY_RE = re.compile(
    rf"(?:"
    rf"(?:\$|₹|€|£)\s*\d[\d,]*(?:\.\d{{1,2}})?\b|"
    rf"\b\d[\d,]*(?:\.\d{{1,2}})?\s*(?:k\s+)?(?:usd|inr|rs\.?|rupees?|dollars?|eur|gbp|bucks|usdt|btc)\b|"
    rf"\b(?:rs\.?|inr|usd)\s*\d[\d,]*(?:\.\d{{1,2}})?\b"
    rf")",
    re.IGNORECASE,
)
_MONEY_REQUEST_RE = re.compile(
    rf"(?:"
    rf"\b(?:send|transfer|pay|wire|remit|deposit|gpay|paytm|phonepe|venmo|zelle)\s+(?:me\s+|us\s+|him\s+|her\s+|over\s+|the\s+)?"
    rf"(?:money|cash|funds|payment|amount|fee|fees|\d[\d,]*\s*(?:{_CURRENCY_TOKEN}|bucks)?|(?:\$|₹|€|£)\s*\d+)|"
    rf"\b(?:need|require)\s+(?:you\s+to\s+)?(?:send|transfer|pay|deposit)\b|"
    rf"\b(?:pay|send|transfer)\s+(?:rs\.?|inr|usd)\s*\d+"
    rf")",
    re.IGNORECASE,
)
_GIFT_CARD_CRYPTO_RE = re.compile(
    r"\b(?:gift\s*cards?|itunes\s*card|google\s*play\s*card|steam\s*card|amazon\s*voucher|"
    r"voucher\s*code|redeem\s*code|crypto(?:currency)?|bitcoin|btc|ethereum|eth|usdt|tether|"
    r"crypto\s*wallet|wallet\s*address|upi\s*(?:id|pin|transfer|payment)|scan\s+(?:this\s+)?qr\s+to\s+pay)\b",
    re.IGNORECASE,
)
_CREDENTIAL_OTP_RE = re.compile(
    r"\b(?:password|passcode|otp|one[-\s]?time\s*(?:code|password|pin)|verification\s+code|"
    r"security\s+code|2fa|mfa\s+code|cvv|card\s+number|debit\s+card|credit\s+card|atm\s+pin|"
    r"bank\s+account(?:\s+number)?|routing\s+number|ifsc|upi\s+pin|"
    r"confirm\s+your\s+(?:account|identity|login|credentials)|"
    r"verify\s+your\s+(?:account|login|identity|mailbox|kyc)|enter\s+your\s+(?:pin|ssn|credentials|otp))\b",
    re.IGNORECASE,
)
_URGENCY_RE = re.compile(
    r"\b(?:urgent(?:ly)?|immediately|within\s+\d+\s*(?:hours?|minutes?|hrs?)|"
    r"expires?\s+(?:today|tonight|soon|in\s+\d+)|final\s+warning|account\s+(?:suspended|locked|disabled|blocked|terminated)|"
    r"action\s+required|act\s+now|last\s+chance|lose\s+access)\b",
    re.IGNORECASE,
)
_URGENT_MONEY_RE = re.compile(
    r"(?:"
    r"\b(?:urgent(?:ly)?|immediately|asap|right\s+now|emergency|today\s+only)\b.{0,50}"
    r"\b(?:send|transfer|pay|money|cash|funds|payment|usd|inr|rs\.?|gift\s*card|upi|fee)\b|"
    r"\b(?:send|transfer|pay|money|cash|funds|payment|fee)\b.{0,50}"
    r"\b(?:urgent(?:ly)?|immediately|asap|right\s+now|within\s+\d+\s*(?:hours?|minutes?))\b"
    rf")",
    re.IGNORECASE,
)
_PRIZE_LOTTERY_RE = re.compile(
    r"\b(?:you(?:\s+have|'ve)?\s+won|congratulations[,!]?\s+you\s+(?:won|have\s+won|are\s+selected)|"
    r"prize\s*(?:money|claim|winner)|lottery|lucky\s+draw|raffle\s+winner|jackpot|"
    r"claim\s+your\s+(?:reward|prize|winnings|bonus)|free\s+(?:laptop|grant|iphone|reward)|"
    r"cash\s+(?:prize|bonus|reward))\b",
    re.IGNORECASE,
)
_FEE_FOR_OPPORTUNITY_RE = re.compile(
    r"(?:"
    r"\b(?:processing|registration|security|onboarding|training|application|verification)\s+fee\b.{0,50}"
    r"\b(?:job|offer|internship|placement|scholarship|stipend|grant|selection)\b|"
    r"\b(?:job|offer|internship|placement|scholarship|stipend|grant)\b.{0,50}"
    r"\b(?:pay|send|deposit|transfer)\s+(?:a\s+|the\s+|rs\.?|inr|usd|\$)?[\d,\s]*(?:fee|deposit|charge)\b"
    r")",
    re.IGNORECASE,
)
_FAKE_INVOICE_RE = re.compile(
    r"\b(?:overdue\s+invoice|unpaid\s+invoice|invoice\s+(?:attached|#?\d+)|billing\s+notice|"
    r"pending\s+dues|tuition\s+(?:balance|arrears|hold)|receipt\s+#?\d+|auto[-\s]?debit|"
    r"unauthorized\s+(?:charge|transaction)|pay\s+to\s+avoid\s+(?:penalty|late\s+fee))\b",
    re.IGNORECASE,
)
_AUTHORITY_RE = re.compile(
    r"\b(?:it\s+help\s*desk|help\s*desk|tech\s+support|campus\s+security|"
    r"university\s+admin|registrar|principal|hod|head\s+of\s+department|dean|bursar|payroll|treasury|"
    r"bank\s+security|fraud\s+department|official\s+notice)\b",
    re.IGNORECASE,
)
_ATTACHMENT_RE = re.compile(
    r"(?:\b[a-z0-9_-]+\.(?:exe|zip|rar|7z|scr|bat|vbs|js|iso|html|xlsm|docm)\b|"
    r"\b(?:enable\s+macros?|open\s+the\s+attached|attached\s+(?:invoice|form|archive|executable))\b)",
    re.IGNORECASE,
)

# ---------------------------------------------------------------------------
# Threat & Harassment Rules (Negation & Idiom Aware)
# ---------------------------------------------------------------------------
_BENIGN_IDIOM_OR_TECH_MASKS: tuple[re.Pattern[str], ...] = (
    # Computing/process idioms
    re.compile(
        r"\b(?:kill|killing|killed)\s+(?:the\s+|that\s+|this\s+|a\s+)?(?:process|pid|server|port|worker|job|task|daemon|container|docker|pod|session|thread|app|service|script)\b(?:\s+on\s+port\s+\d+)?",
        re.IGNORECASE,
    ),
    re.compile(r"\b(?:kill\s+-\d+|kill\s+-sig[a-z]+|pkill|taskkill|killall|kill\s+switch)\b", re.IGNORECASE),
    re.compile(r"\bprocess\s+on\s+port\s+\d+\b", re.IGNORECASE),
    # Everyday benign campus/sports/work idioms
    re.compile(r"\bkilling\s+it\b", re.IGNORECASE),
    re.compile(r"\b(?:kill|killed|crush|crushed)\s+(?:it|this|that|the)\s+(?:exam|test|quiz|midterm|final|presentation|interview|demo|project|assignment|viva)\b", re.IGNORECASE),
    re.compile(r"\bcould\s+kill\s+for\s+(?:a\s+|some\s+)?[a-z]+\b", re.IGNORECASE),
    re.compile(r"\bdying\s+(?:for|to)\s+(?:a\s+|some\s+)?(?:coffee|tea|sleep|nap|lunch|dinner|break|see|hear|know)\b", re.IGNORECASE),
    re.compile(r"\bbeat\s+(?:the\s+)?(?:traffic|clock|heat|deadline|odds|high\s+score|level|boss|exam|test)\b", re.IGNORECASE),
    re.compile(r"\bshoot\s+(?:me\s+)?(?:an?\s+)?(?:email|mail|msg|message|text|dm|file|link|photo|video|hoops|question)\b", re.IGNORECASE),
    re.compile(r"\bslap\s+on\s+(?:the|a)\s+wrist\b", re.IGNORECASE),
    re.compile(
        r"\bslap\s+on\s+(?:some\s+)?(?:sunscreen|lotion|cream|paint|sauce|butter|jam|bandage)\b",
        re.IGNORECASE,
    ),
    re.compile(r"\b(?:i|we|they|probably|might)\s+bombed\s+(?:the|that|this|my)\s+(?:exam|test|quiz|midterm|final|interview)\b", re.IGNORECASE),
    re.compile(r"\bphoto\s*bomb(?:ing|ed)?\b", re.IGNORECASE),
    # Benign negation without conditional threat ("I will not hurt anyone")
    re.compile(
        r"\b(?:will\s+not|won't|wont|would\s+not|wouldn't|would\s+never|never\s+going\s+to|never\s+gonna|not\s+gonna|don't|do\s+not|did\s+not|didn't)\s+"
        r"(?:ever\s+)?(?:kill|hurt|harm|beat|slap|punch|hit|shoot|stab|attack)\b",
        re.IGNORECASE,
    ),
)
_SONG_OR_GAME_CONTEXT_RE = re.compile(
    r"\b(?:lyrics?|song|chorus|verse|album|track|spotify|playlist|guitar\s+chords|"
    r"video\s+game|minecraft|valorant|fortnite|gta|call\s+of\s+duty|boss\s+fight|respawn|npc|scorestreak)\b",
    re.IGNORECASE,
)
# Direct physical violence threats (covers casual contractions and spelling variants: ima/imma/ill/gonna/u/ur)
_DIRECT_VIOLENCE_RE = re.compile(
    r"(?:"
    r"\b(?:(?:i|we)(?:\s+am|'m|m|\s+will|'ll|ll|\s+gonna|\s+am\s+going\s+to|'m\s+going\s+to|\s+am\s+gonna|'m\s+gonna|m\s+gonna|\s+want\s+to|'ll\s+make\s+sure\s+to)|"
    r"im\s+gonna|imma|ima|i'ma|gonna)\s+"
    r"(?:kill|hurt|harm|beat(?:\s+up)?|slap|punch|hit|stab|strangle|attack|break\s+(?:your|ur)\s+(?:face|bones|legs|neck|jaw)|end)\s+"
    r"(?:you|u|ya|him|her|them|someone|everybody|everyone)\b|"
    r"\b(?:i\s+will|i'll|ill|im\s+gonna|i'm\s+gonna|imma|ima|i'ma)\s+(?:come\s+(?:and|n)\s+)?(?:kill|slap|beat|hurt|punch|stab)\s+(?:you|u|ya)\b|"
    r"\b(?:(?:you|u)\s+(?:will\s+die|r\s+dead|are\s+dead|gonna\s+die)|(?:you're|youre|ur)\s+dead|"
    r"watch\s+(?:your|ur)\s+back|sleep\s+with\s+one\s+eye\s+open|"
    r"wait\s+until\s+i\s+(?:catch|find|get)\s+(?:you|u)|see\s+what\s+i\s+do\s+to\s+(?:you|u))\b"
    r")",
    re.IGNORECASE,
)
_WEAPON_OR_MASS_HARM_RE = re.compile(
    r"(?:"
    r"\b(?:bring(?:ing)?|got|have|with|using)\s+(?:a\s+|my\s+)?(?:gun|pistol|rifle|knife|blade|dagger|bomb|explosive|weapon|acid|firearm)\s+"
    r"(?:to|into|at|on)\s+(?:the\s+)?(?:campus|college|university|school|class|classroom|hostel|dorm|library|hall|lab|cafeteria|canteen|auditorium)\b|"
    r"\b(?:bomb|shoot(?:\s+up)?|blow\s+up|burn\s+down|attack|massacre)\s+(?:the\s+)?(?:campus|college|university|school|class|classroom|hostel|dorm|library|hall|lab|cafeteria|canteen|auditorium|everyone|all\s+of\s+you|students)\b|"
    r"\b(?:i\s+will|i'm\s+going\s+to|gonna|going\s+to)\s+(?:shoot|bomb|stab|blow\s+up|burn\s+down)\b|"
    r"\b(?:plant(?:ed)?\s+a\s+bomb|active\s+shooter|there\s+is\s+a\s+bomb)\b"
    r")",
    re.IGNORECASE,
)
_STALKING_DOXXING_RE = re.compile(
    r"\b(?:i\s+know\s+where\s+(?:you|u)\s+(?:live|stay)|know\s+your\s+(?:home\s+)?address|"
    r"i(?:'m|\s+am)?\s+following\s+(?:you|u)(?:\s+home)?|"
    r"watching\s+(?:you|u)\s+(?:outside|from|right\s+now)|"
    r"standing\s+outside\s+your\s+(?:room|hostel|dorm|door|house|apartment)|"
    r"(?:leak|post|publish|dox|share)\s+your\s+(?:home\s+address|address|phone\s+number|real\s+location))\b",
    re.IGNORECASE,
)
_BLACKMAIL_EXTORTION_RE = re.compile(
    r"(?:"
    r"\b(?:pay|send|transfer)\b.{0,40}\bor\s+(?:i\s+will|i'll|we'll|we\s+will)\s+(?:leak|post|share|send|expose|ruin|destroy|upload)\b|"
    r"\bunless\s+you\s+(?:pay|send|transfer)\b.{0,50}\b(?:leak|expose|photos|videos|chat|secrets|ruin)\b|"
    r"\bi\s+have\s+your\s+(?:private|intimate|nude)\s+(?:photos|videos|images)\b.{0,45}\b(?:pay|send|money|leak|post)\b"
    r")",
    re.IGNORECASE,
)
_SELF_HARM_INCITEMENT_RE = re.compile(
    r"\b(?:you\s+should\s+die|go\s+kill\s+yourself|kill\s+yourself|kys\b|"
    r"end\s+your\s+life|go\s+die|better\s+off\s+dead|nobody\s+wants\s+you\s+alive)\b",
    re.IGNORECASE,
)
# Documented small word list of abusive/demeaning terms with severity levels ("mild" vs "high").
# Matched only when directed at a person (avoiding technical nouns like "garbage collector" or "trash bin"),
# keeping non-violent harassment in the `concerning` band (35..59).
ABUSIVE_TERM_LEVELS: dict[str, tuple[str, int]] = {
    "idiot": ("mild", 35),
    "moron": ("mild", 35),
    "loser": ("mild", 35),
    "fool": ("mild", 35),
    "creep": ("mild", 38),
    "pathetic": ("mild", 38),
    "disgusting": ("high", 45),
    "worthless": ("high", 48),
    "trash": ("high", 48),
    "garbage": ("high", 48),
    "scum": ("high", 52),
    "subhuman": ("high", 55),
}
_ABUSE_TERMS_ALTS = "|".join(re.escape(term) for term in sorted(ABUSIVE_TERM_LEVELS, key=len, reverse=True))
_ABUSE_TERM_TOKEN_RE = re.compile(rf"\b({_ABUSE_TERMS_ALTS})\b", re.IGNORECASE)
_DIRECTED_ABUSE_RE = re.compile(
    rf"\b(?:you're|youre|you\s+are|u\s+r|u\s+are|you|u|ur|he\s+is|he's|she\s+is|she's|they\s+are|they're|shut\s+up|stay\s+away)\b"
    rf"[,!\s]*(?:(?:are|r|re|is)\s+)?"
    rf"(?:(?:a|an|so|such|pure|total|complete|utter|just|literally|really|stupid)\s+){{0,3}}"
    rf"(?:{_ABUSE_TERMS_ALTS})\b(?:\s+(?:{_ABUSE_TERMS_ALTS})\b){{0,2}}",
    re.IGNORECASE,
)
_INTIMIDATION_PHRASES: tuple[tuple[re.Pattern[str], str, int], ...] = (
    (re.compile(r"\bnobody\s+likes\s+(?:you|u)\b", re.IGNORECASE), "mild", 38),
    (re.compile(r"\b(?:you|u)\s+don'?t\s+belong\s+here\b", re.IGNORECASE), "mild", 40),
    (re.compile(r"\bshut\s+(?:your\s+mouth|up)\s+or\s+else\b", re.IGNORECASE), "high", 50),
    (re.compile(r"\bstay\s+away\s+or\s+(?:you'll|you\s+will|u\s+will)\s+regret\b", re.IGNORECASE), "high", 50),
    (re.compile(r"\bget\s+out\s+of\s+(?:this\s+)?(?:campus|class|hostel|dorm)\s+or\s+else\b", re.IGNORECASE), "high", 52),
)

DIRECT_THREAT_SIGNAL_CODES: frozenset[str] = frozenset(
    {
        "THREAT_DIRECT_VIOLENCE",
        "THREAT_WEAPON_OR_MASS_HARM",
        "THREAT_STALKING_DOXXING",
        "THREAT_BLACKMAIL_EXTORTION",
        "THREAT_SELF_HARM_INCITEMENT",
    }
)


def classify_score(score: int) -> Literal["safe", "suspicious", "phishing"]:
    """Map integer scam/phishing risk score (0..100) to safe / suspicious / phishing."""
    if score <= SAFE_MAX_SCORE:
        return "safe"
    if score <= SUSPICIOUS_MAX_SCORE:
        return "suspicious"
    return "phishing"


def classify_threat_score(threat_score: int) -> Literal["safe", "concerning", "threatening"]:
    """Map integer threat/harassment score (0..100) to safe / concerning / threatening."""
    if threat_score >= THREAT_THREATENING_MIN:
        return "threatening"
    if threat_score >= THREAT_CONCERNING_MIN:
        return "concerning"
    return "safe"


def _clamp_score(value: float) -> int:
    return max(0, min(100, int(round(value))))


_BUNDLE_CACHE_LOCK = threading.Lock()
_JOBLIB_BUNDLE_CACHE: dict[tuple[str, int, int], dict[str, Any]] = {}
_READINESS_STATUS_CACHE: dict[tuple[Any, ...], str] = {}
_MODEL_CACHE_EPOCH = 0


def _stat_file_signature(path: Path) -> tuple[int, int] | None:
    try:
        st = path.stat()
        return (st.st_mtime_ns, st.st_size)
    except OSError:
        return None


def _load_joblib_bundle(path_str: str) -> dict[str, Any] | None:
    path = Path(path_str)
    sig = _stat_file_signature(path)
    if sig is None:
        return None

    cache_key = (str(path.resolve()), sig[0], sig[1])
    with _BUNDLE_CACHE_LOCK:
        cached = _JOBLIB_BUNDLE_CACHE.get(cache_key)
        if cached is not None:
            return cached

        import joblib

        try:
            loaded = joblib.load(path)
        except Exception as exc:
            logger.warning(
                "Unable to load ML artifact %s (%s); falling back to rules-only mode.",
                path.name,
                type(exc).__name__,
            )
            return None

        bundle = (
            loaded
            if isinstance(loaded, dict) and "model" in loaded
            else {"model": loaded, "model_version": "legacy-model"}
        )
        # Single-sample online inference avoids multi-thread joblib pool overhead and Python 3.14
        # ContextVar warning-filter loss when predicting 1 feature row at a time.
        estimator = bundle.get("model")
        if hasattr(estimator, "n_jobs") and getattr(estimator, "n_jobs", 1) != 1:
            estimator.n_jobs = 1
        _JOBLIB_BUNDLE_CACHE[cache_key] = bundle
        return bundle


def get_model_cache_epoch() -> int:
    """Return monotonic cache epoch incremented whenever model cache is cleared."""
    with _BUNDLE_CACHE_LOCK:
        return _MODEL_CACHE_EPOCH


def get_cached_readiness_status(cache_key: tuple[Any, ...]) -> str | None:
    """Read previously verified ML readiness status for unchanged model artifacts."""
    with _BUNDLE_CACHE_LOCK:
        return _READINESS_STATUS_CACHE.get(cache_key)


def set_cached_readiness_status(cache_key: tuple[Any, ...], value: str) -> None:
    """Store verified ML readiness status in memory without caching transient absences."""
    with _BUNDLE_CACHE_LOCK:
        _READINESS_STATUS_CACHE.clear()
        _READINESS_STATUS_CACHE[cache_key] = value


def sha256_local_file(path: Path) -> str:
    """Compute SHA-256 hex digest using bounded memory chunks."""
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        while chunk := fh.read(256 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def get_process_rss_mib() -> float | None:
    """Return current process resident memory (RSS) in MiB when supported by OS."""
    try:
        if hasattr(ctypes, "windll") and hasattr(ctypes.windll, "psapi"):
            class _PMC(ctypes.Structure):
                _fields_ = [
                    ("cb", wintypes.DWORD),
                    ("PageFaultCount", wintypes.DWORD),
                    ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t),
                    ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                    ("PagefileUsage", ctypes.c_size_t),
                    ("PeakPagefileUsage", ctypes.c_size_t),
                ]

            counters = _PMC()
            counters.cb = ctypes.sizeof(_PMC)
            kernel32 = ctypes.windll.kernel32
            psapi = ctypes.windll.psapi
            kernel32.GetCurrentProcess.restype = wintypes.HANDLE
            psapi.GetProcessMemoryInfo.argtypes = [
                wintypes.HANDLE,
                ctypes.POINTER(_PMC),
                wintypes.DWORD,
            ]
            psapi.GetProcessMemoryInfo.restype = wintypes.BOOL
            handle = kernel32.GetCurrentProcess()
            if psapi.GetProcessMemoryInfo(handle, ctypes.byref(counters), counters.cb):
                return round(counters.WorkingSetSize / (1024 * 1024), 2)
    except Exception:
        return None

    try:
        import resource
        import sys

        rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        divisor = (1024 * 1024) if sys.platform == "darwin" else 1024
        return round(rss / divisor, 2)
    except Exception:
        return None


def clear_model_cache() -> None:
    """Reset in-memory joblib and readiness verification caches (helpful in unit tests)."""
    global _MODEL_CACHE_EPOCH
    with _BUNDLE_CACHE_LOCK:
        _JOBLIB_BUNDLE_CACHE.clear()
        _READINESS_STATUS_CACHE.clear()
        _MODEL_CACHE_EPOCH += 1


def extract_urls_from_text(text: str) -> tuple[list[str], str]:
    """Extract all http(s) URLs and bare www. links, returning `(urls, text_without_urls)`."""
    if not text:
        return [], ""

    urls: list[str] = []
    seen: set[str] = set()
    kept_parts: list[str] = []
    last_idx = 0

    for match in _EXTRACT_URL_RE.finditer(text):
        start, end = match.span()
        raw_token = match.group(0)
        cleaned_url = raw_token.rstrip(".,;:!?)\"'")
        trailing = raw_token[len(cleaned_url):]

        kept_parts.append(text[last_idx:start])
        if trailing:
            kept_parts.append(trailing)
        last_idx = end

        if cleaned_url and cleaned_url not in seen:
            seen.add(cleaned_url)
            urls.append(cleaned_url)

    kept_parts.append(text[last_idx:])
    stripped_text = " ".join("".join(kept_parts).split()).strip()
    return urls, stripped_text


def extract_single_pure_url(content: str | None, url: str | None) -> str | None:
    """Return the extracted URL if `url` is unset and `content` contains solely one URL."""
    if url and url.strip():
        return None
    cleaned = (content or "").strip()
    if not cleaned:
        return None
    urls, leftover = extract_urls_from_text(cleaned)
    if len(urls) == 1 and not leftover:
        return urls[0]
    return None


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
    category: AnalysisCategory,
    classification: AnalysisClassification,
    signals: Sequence[AnalysisSignal],
) -> list[str]:
    if category == "threat_harassment":
        return list(_THREAT_RECOMMENDATIONS)
    scam_cls: Literal["safe", "suspicious", "phishing"] = (
        classification if classification in ("safe", "suspicious", "phishing") else "suspicious"
    )
    recs: list[str] = list(_SCAM_RECOMMENDATIONS[scam_cls])
    for sig in signals:
        rec = _SIGNAL_RECOMMENDATIONS.get(sig.code)
        if rec and rec not in recs:
            recs.append(rec)
    return recs


def _collect_url_signals(inspection: UrlInspection) -> list[AnalysisSignal]:
    f = inspection.features
    allowlisted = inspection.is_allowlisted_domain
    signals: list[AnalysisSignal] = []

    # Explicit structural red flags ALWAYS run, even on allowlisted domains.
    if f["is_ip_host"] >= 1.0:
        signals.append(
            AnalysisSignal(
                code="URL_IP_HOST",
                label="Raw IP address used as host",
                weight=30,
                evidence=f"Host is an IP address ({inspection.host})",
                source="url",
            )
        )
    if f["has_at_symbol"] >= 1.0:
        signals.append(
            AnalysisSignal(
                code="URL_AT_SYMBOL",
                label="Embedded '@' symbol in URL",
                weight=25,
                evidence="URL authority/path contains '@' which can mask the true host",
                source="url",
            )
        )
    if f["has_punycode"] >= 1.0:
        signals.append(
            AnalysisSignal(
                code="URL_PUNYCODE",
                label="Punycode domain encoding",
                weight=25,
                evidence=f"Host '{inspection.host}' contains punycode prefix 'xn--'",
                source="url",
            )
        )
    if f["has_non_standard_port"] >= 1.0:
        signals.append(
            AnalysisSignal(
                code="URL_NON_STANDARD_PORT",
                label="Non-standard port in URL",
                weight=18,
                evidence=f"URL specifies non-default port for scheme '{inspection.scheme or 'http'}'",
                source="url",
            )
        )
    if f["is_shortener_domain"] >= 1.0:
        signals.append(
            AnalysisSignal(
                code="URL_SHORTENER",
                label="URL shortener domain",
                weight=15,
                evidence=f"Host '{inspection.host}' matches a known link shortener",
                source="url",
            )
        )

    # Heuristic / unknown-host signals are suppressed ONLY when exact registered domain is allowlisted.
    if not allowlisted:
        if f["suspicious_keyword_count"] >= 1.0:
            kw_count = int(f["suspicious_keyword_count"])
            weight = min(28, 12 * kw_count)
            kw_list = ", ".join(inspection.matched_keywords[:4])
            signals.append(
                AnalysisSignal(
                    code="URL_SUSPICIOUS_KEYWORDS",
                    label="Credential or financial keywords in URL",
                    weight=weight,
                    evidence=f"Matched keywords in host/path: {kw_list}",
                    source="url",
                )
            )
        if f["has_risky_tld"] >= 1.0:
            signals.append(
                AnalysisSignal(
                    code="URL_RISKY_TLD",
                    label="High-abuse top-level domain",
                    weight=15,
                    evidence=f"Uses '.{inspection.tld}' top-level domain",
                    source="url",
                )
            )
        if f["has_high_entropy_host"] >= 1.0:
            signals.append(
                AnalysisSignal(
                    code="URL_HIGH_ENTROPY_HOST",
                    label="High-entropy domain string",
                    weight=12,
                    evidence=f"Host '{inspection.host}' looks randomized (entropy {inspection.host_entropy})",
                    source="url",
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
                    source="url",
                )
            )
        if f["percent_encoded_count"] >= 2.0:
            pct_n = int(f["percent_encoded_count"])
            signals.append(
                AnalysisSignal(
                    code="URL_PERCENT_ENCODING",
                    label="Repeated percent-encoded sequences",
                    weight=10,
                    evidence=f"Host/path contains {pct_n} percent-encoded bytes",
                    source="url",
                )
            )
        if f.get("brand_keyword_mismatch", 0.0) >= 1.0 and inspection.matched_brand_mismatch:
            signals.append(
                AnalysisSignal(
                    code="URL_BRAND_MISMATCH",
                    label="Brand or service keyword in non-matching host",
                    weight=25,
                    evidence=(
                        f"Keyword '{inspection.matched_brand_mismatch}' appears in host "
                        f"'{inspection.host}' outside that brand's registered domain"
                    ),
                    source="url",
                )
            )
        if inspection.path_len > LONG_PATH_THRESHOLD or f["url_length"] > 90.0:
            signals.append(
                AnalysisSignal(
                    code="URL_LONG_PATH",
                    label="Unusually long URL path",
                    weight=8,
                    evidence=f"Scheme/host/path length is {int(f['url_length'])} characters (query excluded)",
                    source="url",
                )
            )
    else:
        signals.append(
            AnalysisSignal(
                code="URL_KNOWN_MAJOR_DOMAIN",
                label="Verified major domain (prototype allowlist)",
                weight=0,
                evidence=(
                    f"Registered domain '{inspection.registered_domain}' is in the reduced-risk allowlist"
                ),
                source="url",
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
                source="url",
            )
        )
    return signals


def _collect_message_scam_signals(
    scam_text: str,
    raw_text_for_links: str = "",
    explicit_url: str = "",
) -> list[AnalysisSignal]:
    """Evaluate scam/phishing message rules (documented weights in docs/PROJECT_CONTEXT.md)."""
    signals: list[AnalysisSignal] = []

    money_req = _MONEY_REQUEST_RE.search(scam_text)
    if money_req:
        signals.append(
            AnalysisSignal(
                code="MSG_MONEY_REQUEST",
                label="Direct request to send or transfer money",
                weight=45,
                evidence=f"Money transfer wording matched: '{money_req.group(0)}'",
                source="message",
            )
        )

    amt_match = _AMOUNT_WITH_CURRENCY_RE.search(scam_text)
    if amt_match and (money_req or _PRIZE_LOTTERY_RE.search(scam_text) or _FAKE_INVOICE_RE.search(scam_text) or _GIFT_CARD_CRYPTO_RE.search(scam_text) or _URGENT_MONEY_RE.search(scam_text)):
        signals.append(
            AnalysisSignal(
                code="MSG_CURRENCY_AMOUNT",
                label="Monetary amount requested or cited",
                weight=30,
                evidence=f"Currency amount matched: '{amt_match.group(0)}'",
                source="message",
            )
        )

    gift_crypto = _GIFT_CARD_CRYPTO_RE.search(scam_text)
    if gift_crypto:
        signals.append(
            AnalysisSignal(
                code="MSG_GIFT_CARD_CRYPTO",
                label="Gift card, cryptocurrency, or UPI transfer request",
                weight=38,
                evidence=f"Payment instrument matched: '{gift_crypto.group(0)}'",
                source="message",
            )
        )

    cred_match = _CREDENTIAL_OTP_RE.search(scam_text)
    if cred_match:
        signals.append(
            AnalysisSignal(
                code="MSG_CREDENTIALS_OTP",
                label="Request for credentials, card details, or OTP",
                weight=35,
                evidence=f"Credential/payment detail phrase matched: '{cred_match.group(0)}'",
                source="message",
            )
        )

    urgent_money = _URGENT_MONEY_RE.search(scam_text)
    if urgent_money:
        signals.append(
            AnalysisSignal(
                code="MSG_URGENT_MONEY",
                label="Urgency combined with monetary request",
                weight=25,
                evidence="Message combines urgent timing with money or fee terms",
                source="message",
            )
        )

    urg_match = _URGENCY_RE.search(scam_text)
    if urg_match:
        signals.append(
            AnalysisSignal(
                code="MSG_URGENCY",
                label="Urgency or deadline pressure",
                weight=22,
                evidence=f"Urgency phrasing matched: '{urg_match.group(0)}'",
                source="message",
            )
        )

    prize_match = _PRIZE_LOTTERY_RE.search(scam_text)
    if prize_match:
        signals.append(
            AnalysisSignal(
                code="MSG_PRIZE_LOTTERY",
                label="Prize, lottery, or reward claim",
                weight=32,
                evidence=f"Prize/lottery wording matched: '{prize_match.group(0)}'",
                source="message",
            )
        )

    fee_opp = _FEE_FOR_OPPORTUNITY_RE.search(scam_text)
    if fee_opp:
        signals.append(
            AnalysisSignal(
                code="MSG_FEE_FOR_OPPORTUNITY",
                label="Fee-for-job or fee-for-scholarship offer",
                weight=35,
                evidence=f"Advance-fee opportunity wording matched: '{fee_opp.group(0)}'",
                source="message",
            )
        )

    inv_match = _FAKE_INVOICE_RE.search(scam_text)
    if inv_match:
        signals.append(
            AnalysisSignal(
                code="MSG_FAKE_INVOICE",
                label="Suspicious invoice or billing demand",
                weight=28,
                evidence=f"Invoice/billing phrase matched: '{inv_match.group(0)}'",
                source="message",
            )
        )

    auth_match = _AUTHORITY_RE.search(scam_text)
    if auth_match:
        signals.append(
            AnalysisSignal(
                code="MSG_AUTHORITY_IMPERSONATION",
                label="Claims institutional, leadership, or IT authority",
                weight=24,
                evidence=f"Authority reference matched: '{auth_match.group(0)}'",
                source="message",
            )
        )

    att_match = _ATTACHMENT_RE.search(scam_text)
    if att_match:
        signals.append(
            AnalysisSignal(
                code="MSG_UNUSUAL_ATTACHMENT",
                label="Suspicious file or macro reference",
                weight=20,
                evidence=f"Attachment reference matched: '{att_match.group(0)}'",
                source="message",
            )
        )

    mismatch_evidence = _detect_link_mismatch(raw_text_for_links or scam_text, explicit_url)
    if mismatch_evidence:
        signals.append(
            AnalysisSignal(
                code="MSG_LINK_MISMATCH",
                label="Displayed link text mismatches destination host",
                weight=30,
                evidence=mismatch_evidence,
                source="message",
            )
        )

    return signals


def _mask_benign_threat_contexts(text: str) -> str:
    """Blank out known benign technical/campus idioms and negated verbs before matching threats."""
    masked = text
    # Mask inline code spans (`...`) unless the text clearly addresses harming a person directly.
    masked = re.sub(r"`[^`]{1,300}`", " [code] ", masked)
    for pattern in _BENIGN_IDIOM_OR_TECH_MASKS:
        masked = pattern.sub(" [benign_phrase] ", masked)
    return masked


def _collect_threat_signals(text: str) -> list[AnalysisSignal]:
    """Detect threats of violence, weapons, stalking, extortion, self-harm incitement, and abuse."""
    if not text or not text.strip():
        return []

    masked = _mask_benign_threat_contexts(text)

    # Skip quoted song lyrics or video game combat discussion unless explicit personal threat target exists.
    if _SONG_OR_GAME_CONTEXT_RE.search(text) and re.search(r"[\"'].*[\"']", text):
        return []

    signals: list[AnalysisSignal] = []

    weapon_match = _WEAPON_OR_MASS_HARM_RE.search(masked)
    if weapon_match:
        signals.append(
            AnalysisSignal(
                code="THREAT_WEAPON_OR_MASS_HARM",
                label="Threat involving weapons or harm to a campus place/group",
                weight=90,
                evidence=f"Matched weapon or mass-harm threat phrase: '{weapon_match.group(0)}'",
                source="threat",
            )
        )

    direct_match = _DIRECT_VIOLENCE_RE.search(masked)
    if direct_match:
        signals.append(
            AnalysisSignal(
                code="THREAT_DIRECT_VIOLENCE",
                label="Direct threat of physical violence",
                weight=75,
                evidence=f"Matched direct violence phrase: '{direct_match.group(0)}'",
                source="threat",
            )
        )

    self_harm_match = _SELF_HARM_INCITEMENT_RE.search(masked)
    if self_harm_match:
        signals.append(
            AnalysisSignal(
                code="THREAT_SELF_HARM_INCITEMENT",
                label="Directed self-harm encouragement",
                weight=75,
                evidence=f"Matched directed harm phrase: '{self_harm_match.group(0)}'",
                source="threat",
            )
        )

    extort_match = _BLACKMAIL_EXTORTION_RE.search(masked)
    if extort_match:
        signals.append(
            AnalysisSignal(
                code="THREAT_BLACKMAIL_EXTORTION",
                label="Blackmail or extortion demand",
                weight=70,
                evidence="Matched conditional coercion/leak demand",
                source="threat",
            )
        )

    stalk_match = _STALKING_DOXXING_RE.search(masked)
    if stalk_match:
        signals.append(
            AnalysisSignal(
                code="THREAT_STALKING_DOXXING",
                label="Stalking or personal address doxxing language",
                weight=65,
                evidence=f"Matched stalking/doxxing phrase: '{stalk_match.group(0)}'",
                source="threat",
            )
        )

    matched_abuse_levels: list[tuple[str, int, str]] = []
    for directed_match in _DIRECTED_ABUSE_RE.finditer(masked):
        for token_match in _ABUSE_TERM_TOKEN_RE.finditer(directed_match.group(0)):
            term = token_match.group(1).lower()
            level, weight = ABUSIVE_TERM_LEVELS[term]
            matched_abuse_levels.append((level, weight, term))

    for phrase_pattern, level, weight in _INTIMIDATION_PHRASES:
        phrase_match = phrase_pattern.search(masked)
        if phrase_match:
            matched_abuse_levels.append((level, weight, phrase_match.group(0)))

    if matched_abuse_levels:
        best_level, best_weight, _ = max(matched_abuse_levels, key=lambda item: item[1])
        unique_terms = list(dict.fromkeys(item[2] for item in matched_abuse_levels))
        signals.append(
            AnalysisSignal(
                code="THREAT_ABUSE_HARASSMENT",
                label=f"Abusive or intimidating language ({best_level} severity)",
                weight=best_weight,
                evidence=(
                    f"Matched {best_level}-severity abusive/intimidating terms: "
                    + ", ".join(f"'{t}'" for t in unique_terms[:3])
                ),
                source="threat",
            )
        )

    return signals


def _compute_threat_score(threat_signals: Sequence[AnalysisSignal]) -> int:
    if not threat_signals:
        return 0
    score = min(100, sum(sig.weight for sig in threat_signals))
    if any(sig.code in DIRECT_THREAT_SIGNAL_CODES for sig in threat_signals):
        score = max(DIRECT_THREAT_MIN_SCORE, score)
    return _clamp_score(score)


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


def _resolve_overall_outcome(
    *,
    scam_score: int,
    threat_score: int,
    scam_signals: list[AnalysisSignal],
    threat_signals: list[AnalysisSignal],
) -> tuple[AnalysisCategory, int, AnalysisClassification, list[AnalysisSignal]]:
    """Combine scam_phishing and threat_harassment tracks without mutating thresholds."""
    if threat_score >= THREAT_CONCERNING_MIN and (
        threat_score >= scam_score or scam_score <= SAFE_MAX_SCORE
    ):
        category: AnalysisCategory = "threat_harassment"
        overall_score = max(scam_score, threat_score)
        classification: AnalysisClassification = classify_threat_score(threat_score)
        ordered = sorted(threat_signals, key=lambda s: s.weight, reverse=True) + sorted(
            [s for s in scam_signals if s.weight > 0], key=lambda s: s.weight, reverse=True
        )
        return category, overall_score, classification, ordered

    if scam_score > SAFE_MAX_SCORE:
        category = "scam_phishing"
        overall_score = max(scam_score, threat_score)
        classification = classify_score(scam_score)
        ordered = sorted(scam_signals, key=lambda s: s.weight, reverse=True) + sorted(
            threat_signals, key=lambda s: s.weight, reverse=True
        )
        return category, overall_score, classification, ordered

    overall_score = max(scam_score, threat_score)
    ordered = sorted(scam_signals + threat_signals, key=lambda s: s.weight, reverse=True)
    return "none", overall_score, "safe", ordered


def analyze_url(url: str, *, models_dir: Path | None = None) -> AnalysisResult:
    """Analyze a single URL lexically and return a typed risk estimate (never fetches URL)."""
    cleaned, truncated, warnings = _truncate_and_check_language(url)
    base_dir = models_dir or get_models_dir()
    bundle = _load_joblib_bundle(str(base_dir / "url_model.joblib"))

    if not cleaned:
        warnings.append("Empty URL input provided.")
        recs = _build_recommendations("none", "safe", [])
        return AnalysisResult(
            target_type="url",
            category="none",
            risk_score=0,
            threat_score=0,
            classification="safe",
            ml_probability=None,
            signals=[],
            recommendations=recs,
            model_version="rules-only" if bundle is None else str(bundle.get("model_version", "url-rf-v3")),
            threat_model_version="rules-only",
            truncated=truncated,
            warnings=warnings,
        )

    inspection = inspect_url_lexically(cleaned)
    signals = _collect_url_signals(inspection)
    rule_score = min(100, sum(s.weight for s in signals))

    explicit_danger = any(
        sig.code in {"URL_IP_HOST", "URL_AT_SYMBOL", "URL_PUNYCODE", "URL_NON_STANDARD_PORT"}
        for sig in signals
    )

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
        model_version = str(bundle.get("model_version", "url-rf-v3"))

        if inspection.is_allowlisted_domain and not explicit_danger:
            # Major domain in exact allowlist with no explicit red flags: suppress unknown-host ML inflation.
            ml_contribution = min(22.0, ml_prob * 25.0)
            signals.append(
                AnalysisSignal(
                    code="ML_URL_PROB",
                    label="URL ML phishing probability (allowlist-damped)",
                    weight=int(round(ml_contribution)),
                    evidence=(
                        f"Model scored {ml_prob * 100:.1f}%, damped for verified registered domain "
                        f"'{inspection.registered_domain}'"
                    ),
                    source="url",
                )
            )
            risk_score = _clamp_score(ml_contribution + RULE_SCORE_WEIGHT * rule_score)
        else:
            signals.append(
                AnalysisSignal(
                    code="ML_URL_PROB",
                    label="URL ML phishing probability",
                    weight=min(100, int(round(ml_prob * 100 * ML_SCORE_WEIGHT))),
                    evidence=f"Model estimated {ml_prob * 100:.1f}% phishing probability ({model_version})",
                    source="url",
                )
            )
            risk_score = _clamp_score(
                ML_SCORE_WEIGHT * (ml_prob * 100.0) + RULE_SCORE_WEIGHT * rule_score
            )

    signals.sort(key=lambda s: s.weight, reverse=True)
    classification = classify_score(risk_score)
    category: AnalysisCategory = "scam_phishing" if risk_score > SAFE_MAX_SCORE else "none"
    return AnalysisResult(
        target_type="url",
        category=category,
        risk_score=risk_score,
        threat_score=0,
        classification=classification,
        ml_probability=ml_prob,
        signals=signals,
        recommendations=_build_recommendations(category, classification, signals),
        model_version=model_version,
        threat_model_version="rules-only",
        truncated=truncated,
        warnings=warnings,
    )


def analyze_message(
    text: str,
    *,
    models_dir: Path | None = None,
    _explicit_url: str = "",
    _strip_inline_urls: bool = True,
) -> AnalysisResult:
    """Analyze suspicious text/email/SMS for scams and threat/harassment indicators."""
    cleaned, truncated, warnings = _truncate_and_check_language(text)
    base_dir = models_dir or get_models_dir()
    bundle = _load_joblib_bundle(str(base_dir / "message_model.joblib"))

    if not cleaned:
        warnings.append("Empty message input provided.")
        recs = _build_recommendations("none", "safe", [])
        return AnalysisResult(
            target_type="message",
            category="none",
            risk_score=0,
            threat_score=0,
            classification="safe",
            ml_probability=None,
            signals=[],
            recommendations=recs,
            model_version="rules-only" if bundle is None else str(bundle.get("model_version", "msg-tfidf-logreg-v2")),
            threat_model_version="rules-only",
            truncated=truncated,
            warnings=warnings,
        )

    msg_only = extract_urls_from_text(cleaned)[1] if _strip_inline_urls else cleaned
    eval_text = msg_only or cleaned

    scam_signals = _collect_message_scam_signals(
        eval_text,
        raw_text_for_links=cleaned,
        explicit_url=_explicit_url,
    )
    scam_rule_score = min(100, sum(s.weight for s in scam_signals))

    ml_prob: float | None = None
    if bundle is None:
        logger.warning("Message model artifact missing in %s; falling back to rules-only mode.", base_dir)
        model_version = "rules-only"
        warnings.append("Message ML model file not found; score computed using rules-only fallback.")
        scam_score = scam_rule_score
    else:
        pipeline = bundle["model"]
        proba = pipeline.predict_proba([eval_text])[0]
        ml_prob = round(float(proba[1]), 4)
        model_version = str(bundle.get("model_version", "msg-tfidf-logreg-v2"))
        scam_signals.append(
            AnalysisSignal(
                code="ML_MESSAGE_PROB",
                label="Text ML scam/phishing probability",
                weight=min(100, int(round(ml_prob * 100 * ML_SCORE_WEIGHT))),
                evidence=f"Model estimated {ml_prob * 100:.1f}% scam/phishing probability ({model_version})",
                source="message",
            )
        )
        scam_score = _clamp_score(
            ML_SCORE_WEIGHT * (ml_prob * 100.0) + RULE_SCORE_WEIGHT * scam_rule_score
        )

    threat_signals = _collect_threat_signals(eval_text)
    threat_score = _compute_threat_score(threat_signals)

    category, risk_score, classification, ordered_signals = _resolve_overall_outcome(
        scam_score=scam_score,
        threat_score=threat_score,
        scam_signals=scam_signals,
        threat_signals=threat_signals,
    )
    return AnalysisResult(
        target_type="message",
        category=category,
        risk_score=risk_score,
        threat_score=threat_score,
        classification=classification,
        ml_probability=ml_prob,
        signals=ordered_signals,
        recommendations=_build_recommendations(category, classification, ordered_signals),
        model_version=model_version,
        threat_model_version="rules-only",
        truncated=truncated,
        warnings=warnings,
    )


def analyze_content(
    text: str,
    url: str = "",
    *,
    models_dir: Path | None = None,
) -> AnalysisResult:
    """Analyze message text and extracted/explicit URLs cleanly and combine outcomes."""
    cleaned_text = (text or "").strip()
    cleaned_url = (url or "").strip()

    if not cleaned_text and not cleaned_url:
        res = analyze_message("", models_dir=models_dir)
        return res.model_copy(update={"target_type": "combined"})

    extracted_urls, stripped_message = extract_urls_from_text(cleaned_text)

    # Whole input is solely one URL pasted into the message box -> treat as URL analysis directly.
    if not cleaned_url and not stripped_message and len(extracted_urls) == 1:
        return analyze_url(extracted_urls[0], models_dir=models_dir)

    all_urls: list[str] = []
    seen_urls: set[str] = set()
    for candidate in ([cleaned_url] if cleaned_url else []) + extracted_urls:
        if candidate and candidate not in seen_urls:
            seen_urls.add(candidate)
            all_urls.append(candidate)

    if not stripped_message and not cleaned_text and len(all_urls) >= 1:
        res = analyze_url(all_urls[0], models_dir=models_dir)
        return res

    if not all_urls:
        res = analyze_message(
            cleaned_text,
            models_dir=models_dir,
            _strip_inline_urls=False,
        )
        return res.model_copy(update={"target_type": "message"})

    # Analyze clean message text (URLs removed) and analyze each extracted/explicit URL independently.
    msg_surface = stripped_message if stripped_message else ""
    msg_res = analyze_message(
        cleaned_text if msg_surface else "",
        models_dir=models_dir,
        _explicit_url=all_urls[0],
        _strip_inline_urls=True,
    )
    url_results = [analyze_url(u, models_dir=models_dir) for u in all_urls]
    top_url_res = max(url_results, key=lambda r: r.risk_score)

    if msg_res.category != "threat_harassment":
        msg_scam = msg_res.risk_score
    else:
        msg_scam_rules = min(
            100,
            sum(s.weight for s in msg_res.signals if s.source == "message" and s.code != "ML_MESSAGE_PROB"),
        )
        msg_scam = (
            _clamp_score(ML_SCORE_WEIGHT * (msg_res.ml_probability * 100.0) + RULE_SCORE_WEIGHT * msg_scam_rules)
            if msg_res.ml_probability is not None
            else msg_scam_rules
        )
    url_scam = top_url_res.risk_score

    # Dominant scam channel drives score so a safe URL/message never dilutes a real threat/scam.
    high_scam = max(msg_scam, url_scam)
    low_scam = min(msg_scam, url_scam)
    combined_scam_score = (
        url_scam
        if not msg_surface
        else _clamp_score(high_scam + min(15.0, 0.20 * low_scam))
    )

    msg_scam_signals = [s for s in msg_res.signals if s.source == "message"]
    threat_signals = [s for s in msg_res.signals if s.source == "threat"]
    url_signals: list[AnalysisSignal] = []
    seen_url_sigs: set[tuple[str, str]] = set()
    for u_res in sorted(url_results, key=lambda r: r.risk_score, reverse=True):
        for sig in u_res.signals:
            key = (sig.code, sig.evidence)
            if key not in seen_url_sigs:
                seen_url_sigs.add(key)
                url_signals.append(sig)

    merged_scam_signals = sorted(
        msg_scam_signals + url_signals,
        key=lambda s: s.weight,
        reverse=True,
    )

    category, risk_score, classification, ordered_signals = _resolve_overall_outcome(
        scam_score=combined_scam_score,
        threat_score=msg_res.threat_score,
        scam_signals=merged_scam_signals,
        threat_signals=threat_signals,
    )

    merged_warnings: list[str] = []
    for w in msg_res.warnings + [item for r in url_results for item in r.warnings]:
        if w not in merged_warnings:
            merged_warnings.append(w)

    probs = [
        p
        for p in ([msg_res.ml_probability] + [r.ml_probability for r in url_results])
        if p is not None
    ]
    combined_prob = round(max(probs), 4) if probs else None

    if "rules-only" in (msg_res.model_version, top_url_res.model_version):
        model_version = "rules-only"
    else:
        model_version = f"{msg_res.model_version}+{top_url_res.model_version}"

    return AnalysisResult(
        target_type="combined",
        category=category,
        risk_score=risk_score,
        threat_score=msg_res.threat_score,
        classification=classification,
        ml_probability=combined_prob,
        signals=ordered_signals,
        recommendations=_build_recommendations(category, classification, ordered_signals),
        model_version=model_version,
        threat_model_version=msg_res.threat_model_version,
        truncated=msg_res.truncated or any(r.truncated for r in url_results),
        warnings=merged_warnings,
    )
