"""Consent checks. Every purpose is its own scope; none implies another."""
import uuid

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from .infra import audit, enqueue
from .models import ConsentRecord
from .security import now

CALL_SCOPES = ("AUDIO_RECORDING", "TRANSCRIPTION", "AI_MEMORY", "HEALTH_MEMORY")
VOICE_SCOPES = ("VOICE_ARCHIVE", "VOICE_CLONING", "VOICE_LEGACY", "VOICE_SIMULATION", "BEHAVIORAL_SIMULATION")
LANGUAGE_SCOPES = ("CHAT_TRANSLATION", "VOICE_TRANSLATION")


async def active(db: AsyncSession, subject: uuid.UUID, scope: str, *, context_id: uuid.UUID | None = None,
                 recipient: uuid.UUID | None = None) -> ConsentRecord | None:
    """The live grant, or None. Read from the database each time so revocation is immediate."""
    q = select(ConsentRecord).where(
        ConsentRecord.subject_id == subject, ConsentRecord.scope == scope, ConsentRecord.status == "ACTIVE",
        ConsentRecord.revoked_at.is_(None), or_(ConsentRecord.expires_at.is_(None), ConsentRecord.expires_at > now()))
    if context_id:
        q = q.where(ConsentRecord.context_id == context_id)
    if recipient:
        q = q.where(ConsentRecord.recipient_ids.contains([recipient]))
    return await db.scalar(q.order_by(ConsentRecord.issued_at.desc()).limit(1))


async def revoke(db: AsyncSession, record: ConsentRecord, actor: uuid.UUID | None, status: str = "REVOKED") -> None:
    """Ends the grant now and queues removal of everything derived from it."""
    if record.status not in ("ACTIVE", "PENDING"):
        return
    record.status, record.revoked_at = status, now()
    audit(db, actor, "consent.revoke", "consent", record.id, scope=record.scope)
    await enqueue(db, "consent.revoked", {"consent_id": record.id}, dedupe=f"consent-revoked:{record.id}")
