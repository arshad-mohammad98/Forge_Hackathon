"""Email delivery abstraction with a dev-only console backend."""

from typing import Protocol
from urllib.parse import quote

from app.core.config import settings


class EmailService(Protocol):
    """Protocol for transactional email delivery backends."""

    def send_verification_email(self, recipient_email: str, raw_token: str) -> None:
        """Deliver an email verification link to the user."""


class ConsoleEmailService:
    """Development email backend writing verification links to stdout."""

    def __init__(self, frontend_url: str, app_env: str) -> None:
        self.frontend_url = frontend_url.rstrip("/")
        self.app_env = app_env.lower()

    def send_verification_email(self, recipient_email: str, raw_token: str) -> None:
        """Print verification link to server console in non-production dev mode."""
        if self.app_env == "production":
            raise RuntimeError(
                "ConsoleEmailService cannot print tokens when APP_ENV=production."
            )

        verification_link = (
            f"{self.frontend_url}/verify-email?token={quote(raw_token, safe='')}"
        )

        # DEV-ONLY EXCEPTION to the "never log tokens" rule:
        # ConsoleEmailService prints the verification link and token ONLY in dev mode
        # when EMAIL_BACKEND=console so local developers and Swagger users can verify accounts.
        print(
            "\n--- [DEV EMAIL] Account Verification ---\n"
            f"To: {recipient_email}\n"
            f"Verification Link: {verification_link}\n"
            f"Verification Token: {raw_token}\n"
            "----------------------------------------",
            flush=True,
        )


class NoopEmailService:
    """Fallback silent backend when console printing is disabled."""

    def send_verification_email(self, recipient_email: str, raw_token: str) -> None:
        """No-op placeholder for non-console environments until SMTP/API provider is wired."""
        return None


def get_email_service() -> EmailService:
    """Return configured EmailService instance based on EMAIL_BACKEND."""
    if settings.EMAIL_BACKEND.lower() == "console":
        return ConsoleEmailService(
            frontend_url=settings.FRONTEND_URL,
            app_env=settings.APP_ENV,
        )
    return NoopEmailService()
