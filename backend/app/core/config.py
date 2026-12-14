"""Application settings loaded from environment variables and .env."""

from functools import lru_cache

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

PLACEHOLDER_SECRET_KEY = "replace-with-a-secure-random-secret-key"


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
    EMAIL_BACKEND: str = "console"
    FRONTEND_URL: str = "http://localhost:3000"

    @property
    def APP_ENV(self) -> str:
        """Backward-compatible alias for ENV."""
        return self.ENV

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


def validate_runtime_security(cfg: Settings) -> None:
    """Fail fast on startup if production uses a missing or placeholder SECRET_KEY."""
    if cfg.ENV.strip().lower() == "production":
        key = cfg.SECRET_KEY.strip()
        if not key or key == PLACEHOLDER_SECRET_KEY:
            raise RuntimeError(
                "SECRET_KEY must be configured with a secure non-placeholder value "
                "when ENV=production."
            )


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()


settings = get_settings()
