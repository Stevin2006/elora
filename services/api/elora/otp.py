"""One-time codes behind a configurable delivery provider."""
import asyncio
import logging
import secrets
import smtplib
from datetime import timedelta
from email.message import EmailMessage

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from .config import get_settings
from .errors import invalid, unavailable
from .models import OtpChallenge
from .security import digest, now

log = logging.getLogger("elora.otp")


async def send(db: AsyncSession, identifier: str, purpose: str, deliver: bool = True) -> str | None:
    """Returns the code only for the development console provider."""
    await db.execute(update(OtpChallenge).where(
        OtpChallenge.identifier == identifier, OtpChallenge.purpose == purpose,
        OtpChallenge.consumed_at.is_(None)).values(consumed_at=now()))
    code = f"{secrets.randbelow(10**6):06d}"
    db.add(OtpChallenge(identifier=identifier, purpose=purpose, code_hash=digest(f"{identifier}:{purpose}:{code}"),
                        expires_at=now() + timedelta(minutes=10)))
    await db.commit()
    if not deliver:
        return None
    st = get_settings()
    if st.otp_provider == "console":
        log.info("development OTP issued")
        return code
    if st.otp_provider == "smtp" and "@" in identifier:
        msg = EmailMessage()
        msg["Subject"], msg["From"], msg["To"] = "Your Elora code", st.smtp_from, identifier
        msg.set_content(f"Your Elora code is {code}. It expires in 10 minutes. If you didn't ask for it, ignore this.")
        try:
            await asyncio.to_thread(_smtp, msg)
        except (OSError, smtplib.SMTPException) as exc:
            raise unavailable("We couldn't send the code. Please try again.", "otp_delivery_failed") from exc
        return None
    raise unavailable("Text message codes aren't set up on this server. Use email instead.", "sms_not_configured")


def _smtp(msg: EmailMessage) -> None:
    st = get_settings()
    with smtplib.SMTP(st.smtp_host, st.smtp_port, timeout=10) as server:
        if st.smtp_username:
            server.starttls()
            server.login(st.smtp_username, st.smtp_password)
        server.send_message(msg)


async def verify(db: AsyncSession, identifier: str, purpose: str, code: str) -> None:
    ch = await db.scalar(select(OtpChallenge).where(
        OtpChallenge.identifier == identifier, OtpChallenge.purpose == purpose, OtpChallenge.consumed_at.is_(None),
        OtpChallenge.expires_at > now()).order_by(OtpChallenge.created_at.desc()).limit(1).with_for_update())
    bad = invalid("That code isn't right or has expired. Request a new one.", "invalid_code")
    if not ch or ch.attempts >= 5:
        raise bad
    if not secrets.compare_digest(ch.code_hash, digest(f"{identifier}:{purpose}:{code}")):
        ch.attempts += 1
        await db.commit()
        raise bad
    ch.consumed_at = now()
