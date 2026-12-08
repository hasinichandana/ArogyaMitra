"""SMTP email delivery service for password reset emails without logging secret tokens."""

from dataclasses import dataclass
from email.message import EmailMessage
import logging
import smtplib
import ssl

from app.core.config import get_settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class EmailDeliveryResult:
    """Structured delivery outcome returned to callers."""

    configured: bool
    sent: bool
    detail: str


class EmailService:
    """Thin SMTP client configured via environment variables."""

    @staticmethod
    def is_configured() -> bool:
        settings = get_settings()
        return bool(
            settings.SMTP_HOST.strip()
            and settings.SMTP_PORT > 0
            and (settings.SMTP_FROM_EMAIL.strip() or settings.SMTP_USERNAME.strip())
        )

    @staticmethod
    def send_password_reset_email(
        recipient_email: str,
        recipient_name: str,
        reset_token: str,
        expires_minutes: int,
    ) -> EmailDeliveryResult:
        """Send password reset email via configured SMTP server; never log reset_token."""
        settings = get_settings()
        if not EmailService.is_configured():
            logger.info("Password reset requested, but SMTP delivery is not configured.")
            return EmailDeliveryResult(
                configured=False,
                sent=False,
                detail=(
                    "SMTP email delivery is not configured yet. Configure SMTP_HOST, SMTP_PORT, "
                    "SMTP_USERNAME, SMTP_PASSWORD, and SMTP_FROM_EMAIL in backend .env."
                ),
            )

        sender = settings.SMTP_FROM_EMAIL.strip() or settings.SMTP_USERNAME.strip()
        frontend_base = (settings.FRONTEND_URL or "http://localhost:5173").rstrip("/")
        reset_url = f"{frontend_base}/reset-password?token={reset_token}"

        msg = EmailMessage()
        msg["Subject"] = "ArogyaMitra Password Reset Request"
        msg["From"] = sender
        msg["To"] = recipient_email
        msg.set_content(
            f"Hi {recipient_name or 'there'},\n\n"
            "We received a request to reset your ArogyaMitra password.\n"
            f"Open this link within {expires_minutes} minutes to choose a new password:\n"
            f"{reset_url}\n\n"
            "If you did not request a password reset, you can safely ignore this email.\n"
        )

        try:
            with smtplib.SMTP(settings.SMTP_HOST.strip(), settings.SMTP_PORT, timeout=15) as server:
                if settings.SMTP_USE_TLS:
                    server.starttls(context=ssl.create_default_context())
                if settings.SMTP_USERNAME.strip() and settings.SMTP_PASSWORD:
                    server.login(settings.SMTP_USERNAME.strip(), settings.SMTP_PASSWORD)
                server.send_message(msg)
            return EmailDeliveryResult(
                configured=True,
                sent=True,
                detail="Password reset email sent.",
            )
        except Exception as exc:
            logger.warning("SMTP password reset delivery failed: %s", type(exc).__name__)
            return EmailDeliveryResult(
                configured=True,
                sent=False,
                detail="Failed to send password reset email via configured SMTP server.",
            )
