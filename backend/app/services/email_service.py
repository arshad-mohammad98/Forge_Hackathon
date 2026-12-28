"""Email delivery abstraction supporting dev console, Brevo HTTPS API, SMTP, and noop backends."""

from email.message import EmailMessage
import logging
import smtplib
import ssl
import threading
import time
from typing import Protocol
from urllib.parse import quote

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

PLACEHOLDER_BREVO_API_KEY = "your-brevo-api-key"
DEFAULT_BREVO_API_URL = "https://api.brevo.com/v3/smtp/email"

_brevo_client_lock = threading.Lock()
_brevo_shared_client: httpx.Client | None = None


def _get_shared_brevo_client(timeout_seconds: float) -> httpx.Client:
    """Reuse a keep-alive HTTPS client across Brevo dispatches to skip TLS re-handshakes."""
    global _brevo_shared_client
    with _brevo_client_lock:
        if _brevo_shared_client is None or _brevo_shared_client.is_closed:
            timeout = httpx.Timeout(
                connect=min(4.0, timeout_seconds),
                read=min(8.0, timeout_seconds),
                write=min(4.0, timeout_seconds),
                pool=min(4.0, timeout_seconds),
            )
            _brevo_shared_client = httpx.Client(
                timeout=timeout,
                limits=httpx.Limits(max_keepalive_connections=4, max_connections=10),
            )
        return _brevo_shared_client


def _recipient_domain(recipient_email: str) -> str:
    """Extract only the domain portion for safe logging without PII/tokens."""
    if "@" in recipient_email:
        return recipient_email.rsplit("@", 1)[-1].strip().lower()
    return "unknown"


def _verification_link(frontend_base_url: str, raw_token: str) -> str:
    base = frontend_base_url.rstrip("/")
    return f"{base}/verify-email?token={quote(raw_token, safe='')}"


def _password_reset_link(frontend_base_url: str, raw_token: str) -> str:
    base = frontend_base_url.rstrip("/")
    return f"{base}/reset-password?token={quote(raw_token, safe='')}"


def _verification_email_text(verification_link: str) -> str:
    ttl_hours = settings.EMAIL_VERIFICATION_TOKEN_TTL
    return (
        "Verify your email address to activate or advance your CampusGuard account:\n\n"
        f"{verification_link}\n\n"
        f"This link expires in {ttl_hours} hour{'s' if ttl_hours != 1 else ''}. "
        "If you did not create an account, ignore this email."
    )


def _password_reset_email_text(reset_link: str) -> str:
    ttl_minutes = settings.PASSWORD_RESET_TOKEN_TTL
    return (
        "A password reset was requested for your CampusGuard account.\n\n"
        f"Reset your password here:\n{reset_link}\n\n"
        f"This single-use link expires in {ttl_minutes} minutes. "
        "If you did not request a reset, you can safely ignore this email."
    )


def _account_status_email_content(
    frontend_base_url: str,
    *,
    full_name: str,
    approved: bool,
    reason: str | None = None,
) -> tuple[str, str]:
    decision = "approved" if approved else "rejected"
    subject = f"CampusGuard account {decision}"
    base = frontend_base_url.rstrip("/")
    lines = [
        f"Hello {full_name},",
        "",
        f"Your CampusGuard institutional account has been {decision}.",
    ]
    if approved:
        lines.append(f"Sign in here: {base}/login")
    if reason:
        lines.append(f"Reason: {reason}")
    return subject, "\n".join(lines)


class EmailService(Protocol):
    """Protocol for transactional email delivery backends."""

    def send_verification_email(self, recipient_email: str, raw_token: str) -> bool | None:
        """Deliver an email verification link to the user."""

    def send_password_reset_email(self, recipient_email: str, raw_token: str) -> bool | None:
        """Deliver a single-use password reset link to the user."""

    def send_account_status_email(
        self,
        recipient_email: str,
        *,
        full_name: str,
        approved: bool,
        reason: str | None = None,
    ) -> bool | None:
        """Notify a user when their pending account is approved or rejected."""


class ConsoleEmailService:
    """Development email backend writing verification links and alerts to stdout."""

    def __init__(self, frontend_base_url: str, app_env: str) -> None:
        self.frontend_base_url = frontend_base_url.rstrip("/")
        self.app_env = app_env.lower()

    def send_verification_email(self, recipient_email: str, raw_token: str) -> None:
        """Print verification link to server console in non-production dev mode."""
        if self.app_env == "production":
            raise RuntimeError(
                "ConsoleEmailService cannot print tokens when ENV=production."
            )

        verification_link = _verification_link(self.frontend_base_url, raw_token)

        # DEV-ONLY EXCEPTION to the "never log tokens" rule:
        # ConsoleEmailService prints the verification link and token ONLY in dev mode
        # when EMAIL_BACKEND=console so local developers and Swagger users can verify accounts.
        print(
            "\n--- [DEV EMAIL] Account Verification ---\n"
            f"To: {recipient_email}\n"
            f"Verification Link: {verification_link}\n"
            f"Verification Token: {raw_token}\n"
            f"Expires In: {settings.EMAIL_VERIFICATION_TOKEN_TTL} hours\n"
            "----------------------------------------",
            flush=True,
        )

    def send_password_reset_email(self, recipient_email: str, raw_token: str) -> None:
        """Print password reset link to server console in non-production dev mode."""
        if self.app_env == "production":
            raise RuntimeError(
                "ConsoleEmailService cannot print tokens when ENV=production."
            )

        reset_link = _password_reset_link(self.frontend_base_url, raw_token)

        # DEV-ONLY EXCEPTION to the "never log tokens" rule:
        # ConsoleEmailService prints the password reset link ONLY in dev mode
        # when EMAIL_BACKEND=console so local developers can test password resets.
        print(
            "\n--- [DEV EMAIL] Password Reset ---\n"
            f"To: {recipient_email}\n"
            f"Reset Link: {reset_link}\n"
            f"Reset Token: {raw_token}\n"
            f"Expires In: {settings.PASSWORD_RESET_TOKEN_TTL} minutes\n"
            "----------------------------------------",
            flush=True,
        )

    def send_account_status_email(
        self,
        recipient_email: str,
        *,
        full_name: str,
        approved: bool,
        reason: str | None = None,
    ) -> None:
        """Print approval/rejection notification email to console in dev mode."""
        decision = "Approved" if approved else "Rejected"
        reason_line = f"\nReason: {reason}" if reason else ""
        sign_in_line = (
            f"\nSign in Link: {self.frontend_base_url}/login" if approved else ""
        )
        print(
            f"\n--- [DEV EMAIL] Account {decision} ---\n"
            f"To: {recipient_email}\n"
            f"Hello {full_name}, your CampusGuard account has been {decision.lower()}."
            f"{sign_in_line}{reason_line}\n"
            "----------------------------------------",
            flush=True,
        )


class BrevoEmailService:
    """Transactional email backend using Brevo HTTPS API (port 443; Render Free compatible)."""

    def __init__(
        self,
        *,
        frontend_base_url: str,
        api_key: str,
        sender_email: str,
        sender_name: str = "CampusGuard",
        api_url: str = DEFAULT_BREVO_API_URL,
        timeout_seconds: float = 15.0,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self.frontend_base_url = frontend_base_url.rstrip("/")
        self.api_key = api_key.strip()
        self.sender_email = sender_email.strip()
        self.sender_name = sender_name.strip() or "CampusGuard"
        self.api_url = (api_url or DEFAULT_BREVO_API_URL).strip()
        self.timeout_seconds = timeout_seconds
        self._transport = transport

        if not self.api_key or self.api_key == PLACEHOLDER_BREVO_API_KEY:
            raise RuntimeError(
                "BREVO_API_KEY must be configured with a valid key when EMAIL_BACKEND=brevo."
            )
        if not self.sender_email:
            raise RuntimeError(
                "BREVO_SENDER_EMAIL must be configured when EMAIL_BACKEND=brevo."
            )

    def _deliver_https(
        self,
        *,
        recipient_email: str,
        subject: str,
        text_content: str,
        email_kind: str,
    ) -> bool:
        domain = _recipient_domain(recipient_email)
        headers = {
            "api-key": self.api_key,
            "accept": "application/json",
            "content-type": "application/json",
        }
        payload = {
            "sender": {
                "name": self.sender_name,
                "email": self.sender_email,
            },
            "to": [{"email": recipient_email}],
            "subject": subject,
            "textContent": text_content,
        }
        max_attempts = 2
        for attempt in range(max_attempts):
            try:
                if self._transport is not None:
                    with httpx.Client(
                        timeout=self.timeout_seconds,
                        transport=self._transport,
                    ) as client:
                        response = client.post(self.api_url, headers=headers, json=payload)
                else:
                    client = _get_shared_brevo_client(self.timeout_seconds)
                    response = client.post(self.api_url, headers=headers, json=payload)

                if response.status_code < 400:
                    return True
                if response.status_code >= 500 and attempt == 0:
                    time.sleep(0.3)
                    continue
                # Never log api_key, verification tokens/links, recipient PII, or provider bodies.
                logger.warning(
                    "Brevo delivery failed for %s email to domain '%s' (HTTP %d).",
                    email_kind,
                    domain,
                    response.status_code,
                )
                return False
            except httpx.HTTPError as exc:
                if attempt == 0:
                    time.sleep(0.3)
                    continue
                logger.warning(
                    "Brevo HTTPS request failed for %s email to domain '%s' (%s).",
                    email_kind,
                    domain,
                    type(exc).__name__,
                )
                return False
        return False

    def send_verification_email(self, recipient_email: str, raw_token: str) -> bool:
        """Deliver an account verification link via Brevo HTTPS API."""
        link = _verification_link(self.frontend_base_url, raw_token)
        return self._deliver_https(
            recipient_email=recipient_email,
            subject="Verify your CampusGuard email address",
            text_content=_verification_email_text(link),
            email_kind="verification",
        )

    def send_password_reset_email(self, recipient_email: str, raw_token: str) -> bool:
        """Deliver a single-use password reset link via Brevo HTTPS API."""
        link = _password_reset_link(self.frontend_base_url, raw_token)
        return self._deliver_https(
            recipient_email=recipient_email,
            subject="Reset your CampusGuard password",
            text_content=_password_reset_email_text(link),
            email_kind="password_reset",
        )

    def send_account_status_email(
        self,
        recipient_email: str,
        *,
        full_name: str,
        approved: bool,
        reason: str | None = None,
    ) -> bool:
        """Deliver account approval or rejection notice via Brevo HTTPS API."""
        decision = "approved" if approved else "rejected"
        subject, text_content = _account_status_email_content(
            self.frontend_base_url,
            full_name=full_name,
            approved=approved,
            reason=reason,
        )
        return self._deliver_https(
            recipient_email=recipient_email,
            subject=subject,
            text_content=text_content,
            email_kind=f"account_{decision}",
        )


class SMTPEmailService:
    """Real transactional email delivery backend using Python stdlib smtplib."""

    def __init__(
        self,
        *,
        frontend_base_url: str,
        host: str,
        port: int,
        user: str,
        password: str,
        from_address: str,
        starttls: bool = True,
        timeout_seconds: float = 15.0,
    ) -> None:
        self.frontend_base_url = frontend_base_url.rstrip("/")
        self.host = host.strip()
        self.port = port
        self.user = user.strip()
        self.password = password
        self.from_address = (from_address or self.user).strip()
        self.starttls = starttls
        self.timeout_seconds = timeout_seconds

        if not self.host:
            raise RuntimeError("SMTP_HOST must be configured when EMAIL_BACKEND=smtp.")
        if not self.from_address:
            raise RuntimeError("SMTP_FROM must be configured when EMAIL_BACKEND=smtp.")

    def _deliver_message(self, message: EmailMessage, email_kind: str) -> bool:
        recipient = str(message.get("To", ""))
        domain = _recipient_domain(recipient)
        context = ssl.create_default_context()
        try:
            if self.port == 465 and not self.starttls:
                with smtplib.SMTP_SSL(
                    self.host,
                    self.port,
                    timeout=self.timeout_seconds,
                    context=context,
                ) as server:
                    if self.user and self.password:
                        server.login(self.user, self.password)
                    server.send_message(message)
            else:
                with smtplib.SMTP(
                    self.host,
                    self.port,
                    timeout=self.timeout_seconds,
                ) as server:
                    server.ehlo()
                    if self.starttls:
                        server.starttls(context=context)
                        server.ehlo()
                    if self.user and self.password:
                        server.login(self.user, self.password)
                    server.send_message(message)
            return True
        except (smtplib.SMTPException, OSError) as exc:
            # Never log SMTP_PASSWORD, tokens, or verification URLs on delivery errors.
            logger.warning(
                "SMTP delivery failed for %s email to domain '%s' (%s).",
                email_kind,
                domain,
                type(exc).__name__,
            )
            return False

    def send_verification_email(self, recipient_email: str, raw_token: str) -> bool:
        """Send an account verification link generated from FRONTEND_BASE_URL."""
        link = _verification_link(self.frontend_base_url, raw_token)
        msg = EmailMessage()
        msg["Subject"] = "Verify your CampusGuard email address"
        msg["From"] = self.from_address
        msg["To"] = recipient_email
        msg.set_content(_verification_email_text(link))
        return self._deliver_message(msg, "verification")

    def send_password_reset_email(self, recipient_email: str, raw_token: str) -> bool:
        """Send a password reset link generated from FRONTEND_BASE_URL."""
        link = _password_reset_link(self.frontend_base_url, raw_token)
        msg = EmailMessage()
        msg["Subject"] = "Reset your CampusGuard password"
        msg["From"] = self.from_address
        msg["To"] = recipient_email
        msg.set_content(_password_reset_email_text(link))
        return self._deliver_message(msg, "password_reset")

    def send_account_status_email(
        self,
        recipient_email: str,
        *,
        full_name: str,
        approved: bool,
        reason: str | None = None,
    ) -> bool:
        """Send account approval or rejection notice with a FRONTEND_BASE_URL login link."""
        decision = "approved" if approved else "rejected"
        subject, text_content = _account_status_email_content(
            self.frontend_base_url,
            full_name=full_name,
            approved=approved,
            reason=reason,
        )
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = self.from_address
        msg["To"] = recipient_email
        msg.set_content(text_content)
        return self._deliver_message(msg, f"account_{decision}")


class NoopEmailService:
    """Fallback silent backend when console printing is disabled."""

    def send_verification_email(self, recipient_email: str, raw_token: str) -> None:
        """No-op placeholder for non-console environments until provider is wired."""
        return None

    def send_password_reset_email(self, recipient_email: str, raw_token: str) -> None:
        """No-op placeholder for non-console environments."""
        return None

    def send_account_status_email(
        self,
        recipient_email: str,
        *,
        full_name: str,
        approved: bool,
        reason: str | None = None,
    ) -> None:
        """No-op placeholder for non-console environments."""
        return None


def get_email_service() -> EmailService:
    """Return configured EmailService instance based on EMAIL_BACKEND."""
    backend = settings.EMAIL_BACKEND.strip().lower()
    is_prod = settings.ENV.strip().lower() == "production"
    if backend == "console":
        if is_prod:
            # Fail safely in production so verification tokens never print to stdout/logs.
            logger.warning(
                "Refusing ConsoleEmailService in production; falling back to NoopEmailService."
            )
            return NoopEmailService()
        return ConsoleEmailService(
            frontend_base_url=settings.FRONTEND_BASE_URL,
            app_env=settings.APP_ENV,
        )
    if backend == "brevo":
        return BrevoEmailService(
            frontend_base_url=settings.FRONTEND_BASE_URL,
            api_key=settings.BREVO_API_KEY,
            sender_email=settings.BREVO_SENDER_EMAIL,
            sender_name=settings.BREVO_SENDER_NAME,
            api_url=settings.BREVO_API_URL,
        )
    if backend == "smtp":
        return SMTPEmailService(
            frontend_base_url=settings.FRONTEND_BASE_URL,
            host=settings.SMTP_HOST,
            port=settings.SMTP_PORT,
            user=settings.SMTP_USER,
            password=settings.SMTP_PASSWORD,
            from_address=settings.SMTP_FROM,
            starttls=settings.SMTP_STARTTLS,
        )
    return NoopEmailService()
