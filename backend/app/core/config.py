"""Application settings loaded from environment variables and .env."""

from functools import lru_cache
import logging
import warnings

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger(__name__)

PLACEHOLDER_SECRET_KEY = "replace-with-a-secure-random-secret-key"
PLACEHOLDER_SEED_PASSWORD = "replace-with-dev-seed-password"


def normalize_database_url(raw_url: str) -> str:
    """Normalize PostgreSQL URLs for SQLAlchemy + psycopg v3 portability."""
    url = raw_url.strip()
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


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
    SECRET_KEY: str = ""
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"
    SEED_DEFAULT_PASSWORD: str = ""

    # Proxy, CORS, cookies, storage, ML paths, and public sharing configuration
    CORS_ORIGINS: str = "http://localhost:3000"
    COOKIE_SECURE: bool = False
    FRONTEND_BASE_URL: str = Field(
        default="http://localhost:3000",
        validation_alias=AliasChoices("FRONTEND_BASE_URL", "FRONTEND_URL"),
    )
    UPLOAD_DIR: str = ""
    ML_MODELS_DIR: str = ""
    ENABLE_TEST_ROUTES: bool = False
    SHARE_MODE: bool = False

    # Email delivery backend ("console", "smtp", or "noop")
    EMAIL_BACKEND: str = "console"
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = ""
    SMTP_STARTTLS: bool = True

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
        """Database URL normalized for SQLite or PostgreSQL (psycopg)."""
        return normalize_database_url(self.DATABASE_URL)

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
    """Validate security-critical startup settings and warn on unsafe sharing defaults."""
    parse_cors_origins(cfg.CORS_ORIGINS)

    if cfg.ENV.strip().lower() == "production":
        key = cfg.SECRET_KEY.strip()
        if not key or key == PLACEHOLDER_SECRET_KEY:
            raise RuntimeError(
                "SECRET_KEY must be configured with a secure non-placeholder value "
                "when ENV=production."
            )
        if cfg.EMAIL_BACKEND.strip().lower() == "console":
            msg = (
                "EMAIL_BACKEND=console is disabled when ENV=production so "
                "verification tokens cannot appear in logs; configure SMTP."
            )
            logger.warning(msg)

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
