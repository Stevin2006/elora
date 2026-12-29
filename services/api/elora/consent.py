"""Consent checks. Every purpose is its own scope; none implies another."""
import uuid
from datetime import timedelta

from sqlalchemy import or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from .infra import audit, enqueue
from .models import ConsentRecord, SimulationSession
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


STYLE, STYLE_DAYS = "BEHAVIORAL_SIMULATION", 180


async def style_grants(db: AsyncSession, subject: uuid.UUID) -> list[ConsentRecord]:
    """Every live permission to rehearse with a partner who borrows how this person writes."""
    return list(await db.scalars(select(ConsentRecord).where(
        ConsentRecord.subject_id == subject, ConsentRecord.scope == STYLE, ConsentRecord.status == "ACTIVE",
        ConsentRecord.revoked_at.is_(None), or_(ConsentRecord.expires_at.is_(None), ConsentRecord.expires_at > now()))))


async def share_style(db: AsyncSession, me: uuid.UUID, other: uuid.UUID, on: bool) -> None:
    """Gives or takes back that permission for one person. Everyone else I allowed keeps theirs, with the same end date."""
    mine = [c for c in await style_grants(db, me) if other in c.recipient_ids]
    if on and not mine:
        db.add(ConsentRecord(subject_id=me, scope=STYLE, recipient_ids=[other], purposes=[STYLE], context_type="GENERAL",
                             expires_at=now() + timedelta(days=STYLE_DAYS)))
        audit(db, me, "consent.grant", "consent", scope=STYLE)
    for c in [] if on else mine:
        if rest := [r for r in c.recipient_ids if r != other]:
            kept = ConsentRecord(id=uuid.uuid4(), subject_id=me, scope=STYLE, recipient_ids=rest, purposes=c.purposes,
                                 context_type=c.context_type, issued_at=c.issued_at, expires_at=c.expires_at)
            db.add(kept)
            await db.flush()
            # Withdrawing ends the rehearsals that lean on a permission, and theirs shouldn't end.
            await db.execute(update(SimulationSession).where(SimulationSession.consent_id == c.id, SimulationSession.user_id != other)
                             .values(consent_id=kept.id))
        await revoke(db, c, me)
