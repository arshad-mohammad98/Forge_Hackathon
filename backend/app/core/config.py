"""Application settings loaded from environment variables and .env."""

from functools import lru_cache
import logging
import re
from urllib.parse import parse_qsl, quote, urlencode, urlsplit, urlunsplit
import warnings

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger(__name__)

PLACEHOLDER_SECRET_KEY = "replace-with-a-secure-random-secret-key"
PLACEHOLDER_SEED_PASSWORD = "replace-with-dev-seed-password"


def is_configured_contact_email(value: str) -> bool:
    """Return True when a configured contact mailbox is syntactically valid and non-placeholder."""
    cleaned = value.strip().lower()
    if not cleaned or "@" not in cleaned or "." not in cleaned.split("@", 1)[-1]:
        return False
    domain = cleaned.split("@", 1)[-1]
    placeholder_domains = (
        "example.com",
        "example.org",
        "example.net",
        "example.test",
    )
    if domain in placeholder_domains or domain.endswith(
        (".example.test", ".example", ".test", ".invalid", ".localhost")
    ):
        return False
    return "your-domain" not in domain and "placeholder" not in cleaned


def normalize_database_url(raw_url: str, *, ssl_mode: str = "") -> str:
    """Normalize PostgreSQL URLs for SQLAlchemy + psycopg v3 portability and TLS."""
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://") :]

    if not url.startswith("postgresql+psycopg://"):
        return url

    # Safely percent-encode unescaped special characters (such as '@' in a raw password)
    # before urlsplit / SQLAlchemy make_url parses userinfo vs host.
    scheme_prefix = "postgresql+psycopg://"
    rest = url[len(scheme_prefix) :]
    slash_idx = rest.find("/")
    auth_part = rest[:slash_idx] if slash_idx != -1 else rest
    tail_part = rest[slash_idx:] if slash_idx != -1 else ""
    if "@" in auth_part:
        userinfo, hostport = auth_part.rsplit("@", 1)
        if ":" in userinfo:
            user, raw_pw = userinfo.split(":", 1)
            safe_user = quote(re.sub(r"%(?![0-9A-Fa-f]{2})", "%25", user), safe="-_.~%")
            safe_pw = quote(re.sub(r"%(?![0-9A-Fa-f]{2})", "%25", raw_pw), safe="-_.~%")
            url = f"{scheme_prefix}{safe_user}:{safe_pw}@{hostport}{tail_part}"

    parsed = urlsplit(url)
    query_pairs = parse_qsl(parsed.query, keep_blank_values=True)
    has_sslmode = any(k.lower() == "sslmode" for k, _ in query_pairs)
    if has_sslmode:
        return url

    hostname = (parsed.hostname or "").lower()
    requested_mode = ssl_mode.strip()
    if not requested_mode and (
        hostname.endswith(".supabase.co") or hostname.endswith(".supabase.com")
    ):
        requested_mode = "require"

    if not requested_mode:
        return url

    query_pairs.append(("sslmode", requested_mode))
    return urlunsplit(
        (
            parsed.scheme,
            parsed.netloc,
            parsed.path,
            urlencode(query_pairs),
            parsed.fragment,
        )
    )


def parse_cors_origins(raw: str) -> list[str]:
    """Parse comma-separated CORS origins and forbid '*' when credentials are used."""
    origins: list[str] = []
    for chunk in raw.split(","):
        origin = chunk.strip().rstrip("/")
        if not origin:
            continue
        if origin == "*":
            raise ValueError(
                "CORS_ORIGINS cannot include '*' when allow_credentials=True."
            )
        if origin not in origins:
            origins.append(origin)
    return origins


class Settings(BaseSettings):
    """Application configuration settings.

    Real secrets must live only in `.env` files, never hardcoded here.
    """

    ENV: str = Field(
        default="development",
        validation_alias=AliasChoices("ENV", "APP_ENV"),
    )
    DATABASE_URL: str = "sqlite:///./cyber_platform.db"
    DB_SSL_MODE: str = ""
    DB_POOL_SIZE: int = 5
    DB_MAX_OVERFLOW: int = 5
    DB_POOL_RECYCLE: int = 300
    # Optional dedicated URL for Supabase read-only connectivity verification without replacing DATABASE_URL.
    SUPABASE_DATABASE_URL: str = ""

    SECRET_KEY: str = ""
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"
    SEED_DEFAULT_PASSWORD: str = ""

    # Proxy, CORS, cookies, storage, ML paths, and public sharing configuration
    CORS_ORIGINS: str = "http://localhost:3000"
    COOKIE_SECURE: bool = False
    FORWARDED_ALLOW_IPS: str = "127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,::1"
    FRONTEND_BASE_URL: str = Field(
        default="http://localhost:3000",
        validation_alias=AliasChoices("FRONTEND_BASE_URL", "FRONTEND_URL"),
    )
    UPLOAD_DIR: str = ""
    ML_MODELS_DIR: str = ""
    REQUIRE_ML_MODELS: bool = False
    ENABLE_TEST_ROUTES: bool = False
    SHARE_MODE: bool = False

    # Attachment storage backend ("local" for dev, "supabase" for private cloud bucket)
    STORAGE_BACKEND: str = "local"
    SUPABASE_URL: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = Field(
        default="",
        validation_alias=AliasChoices(
            "SUPABASE_SERVICE_ROLE_KEY",
            "SUPABASE_SECRET_KEY",
        ),
    )
    SUPABASE_STORAGE_BUCKET: str = "incident-attachments"

    # Trusted ML artifact provisioning URLs & SHA-256 checksums
    ML_MODELS_BUCKET: str = "ml-models"
    ML_MODELS_RELEASE_PREFIX: str = ""
    ML_URL_MODEL_URL: str = ""
    ML_URL_MODEL_SHA256: str = ""
    ML_MESSAGE_MODEL_URL: str = ""
    ML_MESSAGE_MODEL_SHA256: str = ""
    ML_METRICS_URL: str = ""
    ML_METRICS_SHA256: str = ""

    # Email delivery backend ("console", "brevo", "smtp", or "noop")
    EMAIL_BACKEND: str = "console"
    BREVO_API_KEY: str = ""
    BREVO_SENDER_EMAIL: str = ""
    BREVO_SENDER_NAME: str = "CampusGuard"
    BREVO_API_URL: str = "https://api.brevo.com/v3/smtp/email"

    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = ""
    SMTP_STARTTLS: bool = True

    # Interactive Judge Demo Environment (strictly isolated, disabled by default)
    DEMO_MODE_ENABLED: bool = False
    DEMO_SESSION_TTL_MINUTES: int = Field(default=120, ge=5, le=720)
    DEMO_MAX_ACTIVE_WORKSPACES: int = Field(default=50, ge=1, le=500)
    DEMO_START_RATE_LIMIT: int = Field(default=30, ge=1, le=200)
    DEMO_START_RATE_WINDOW_SECONDS: int = Field(default=3600, ge=60, le=86400)
    DEMO_ALLOW_EXTERNAL_LLM: bool = False
    DEMO_ALLOW_ATTACHMENTS: bool = False

    # Persistent Hackathon Evaluation Signup (strictly student-only, disabled by default)
    EVALUATION_SIGNUP_ENABLED: bool = False
    EVALUATION_ALLOW_EXTERNAL_LLM: bool = False
    EVALUATION_ALLOW_ATTACHMENTS: bool = False

    # Default analytics reporting timezone (IANA timezone name)
    REPORTING_TIMEZONE: str = "Asia/Kolkata"

    # Verification & password reset token TTLs and resend cooldown
    EMAIL_VERIFICATION_TOKEN_TTL: int = Field(default=24, ge=1, le=168)  # hours
    PASSWORD_RESET_TOKEN_TTL: int = Field(default=30, ge=5, le=120)  # minutes
    RESEND_VERIFICATION_COOLDOWN_SECONDS: int = Field(default=60, ge=10, le=600)

    # Privacy, DPDP readiness retention windows, and Grievance Officer metadata
    PRIVACY_POLICY_VERSION: str = "dpdp-readiness-v1"
    PRIVACY_CONTACT_EMAIL: str = ""
    GRIEVANCE_OFFICER_NAME: str = "CampusGuard Privacy & Grievance Desk"
    GRIEVANCE_OFFICER_EMAIL: str = ""
    GRIEVANCE_RESPONSE_SLA_HOURS: int = Field(default=48, ge=1, le=720)
    RETENTION_LOGIN_HISTORY_DAYS: int = Field(default=90, ge=7, le=3650)
    RETENTION_SCAN_RESULTS_DAYS: int = Field(default=180, ge=7, le=3650)
    RETENTION_NOTIFICATIONS_DAYS: int = Field(default=90, ge=7, le=3650)
    RETENTION_REVOKED_TOKENS_DAYS: int = Field(default=30, ge=1, le=365)
    RETENTION_CLOSED_INCIDENTS_DAYS: int = Field(default=365, ge=30, le=3650)
    RETENTION_INVESTIGATIONS_DAYS: int = Field(default=365, ge=30, le=3650)

    @property
    def APP_ENV(self) -> str:
        """Backward-compatible alias for ENV."""
        return self.ENV

    @property
    def FRONTEND_URL(self) -> str:
        """Backward-compatible alias for FRONTEND_BASE_URL."""
        return self.FRONTEND_BASE_URL

    @property
    def normalized_database_url(self) -> str:
        """Database URL normalized for SQLite or PostgreSQL (psycopg + SSL)."""
        effective_ssl = self.DB_SSL_MODE.strip()
        if not effective_ssl and self.ENV.strip().lower() == "production":
            # Default to TLS in production unless explicitly overridden in DATABASE_URL.
            effective_ssl = "require"
        return normalize_database_url(self.DATABASE_URL, ssl_mode=effective_ssl)

    @property
    def cors_origins_list(self) -> list[str]:
        """Validated CORS origin list parsed from CORS_ORIGINS."""
        return parse_cors_origins(self.CORS_ORIGINS)

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


def validate_runtime_security(cfg: Settings) -> None:
    """Validate security-critical startup settings and warn on unsafe defaults."""
    parse_cors_origins(cfg.CORS_ORIGINS)

    is_prod = cfg.ENV.strip().lower() == "production"
    email_backend = cfg.EMAIL_BACKEND.strip().lower()
    storage_backend = cfg.STORAGE_BACKEND.strip().lower()

    if is_prod:
        key = cfg.SECRET_KEY.strip()
        if not key or key == PLACEHOLDER_SECRET_KEY or len(key) < 32:
            raise RuntimeError(
                "SECRET_KEY must be configured with a strong non-placeholder secret "
                "(at least 32 characters) when ENV=production."
            )
        if cfg.FORWARDED_ALLOW_IPS.strip() == "*":
            raise RuntimeError(
                "FORWARDED_ALLOW_IPS='*' is unsafe in production; specify trusted proxy "
                "IPs or private VPC CIDRs instead."
            )
        if not cfg.COOKIE_SECURE:
            logger.warning(
                "ENV=production with COOKIE_SECURE=false; set COOKIE_SECURE=true behind HTTPS."
            )
        if not cfg.SHARE_MODE:
            logger.warning(
                "ENV=production with SHARE_MODE=false; set SHARE_MODE=true to disable API docs."
            )
        if email_backend == "console":
            logger.warning(
                "EMAIL_BACKEND=console is disabled when ENV=production so "
                "verification tokens cannot appear in logs; configure brevo or smtp."
            )
        elif email_backend == "smtp":
            logger.warning(
                "EMAIL_BACKEND=smtp may fail on Render Free outbound ports; "
                "EMAIL_BACKEND=brevo HTTPS API is recommended."
            )
        if storage_backend == "local":
            logger.warning(
                "STORAGE_BACKEND=local writes to ephemeral container disk; "
                "configure STORAGE_BACKEND=supabase for persistent attachments."
            )
        if not is_configured_contact_email(cfg.GRIEVANCE_OFFICER_EMAIL) or not is_configured_contact_email(
            cfg.PRIVACY_CONTACT_EMAIL
        ):
            logger.warning(
                "GRIEVANCE_OFFICER_EMAIL or PRIVACY_CONTACT_EMAIL is unset or placeholder; "
                "configure monitored grievance contact emails for production."
            )

    if email_backend == "brevo" and (
        not cfg.BREVO_API_KEY.strip() or not cfg.BREVO_SENDER_EMAIL.strip()
    ):
        logger.warning(
            "EMAIL_BACKEND=brevo requires BREVO_API_KEY and BREVO_SENDER_EMAIL."
        )

    if storage_backend == "supabase" and (
        not cfg.SUPABASE_URL.strip() or not cfg.SUPABASE_SERVICE_ROLE_KEY.strip()
    ):
        logger.warning(
            "STORAGE_BACKEND=supabase requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY."
        )

    if cfg.SHARE_MODE:
        seed_pw = cfg.SEED_DEFAULT_PASSWORD.strip()
        if not seed_pw or seed_pw == PLACEHOLDER_SEED_PASSWORD:
            msg = (
                "SHARE_MODE=true while SEED_DEFAULT_PASSWORD is unset or uses the "
                "placeholder value; set a non-placeholder password in backend/.env."
            )
            logger.warning(msg)
            warnings.warn(msg, UserWarning, stacklevel=2)


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()


settings = get_settings()
