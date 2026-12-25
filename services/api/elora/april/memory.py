"""Turns consented conversation into memories, privately for one owner, with provenance."""
import uuid
from datetime import date, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..consent import active
from ..infra import enqueue
from ..models import Memory, MemorySource, Person, UserProfile
from ..security import now
from . import prompts, provider

SENSITIVE_DAYS = 90
KINDS = set(prompts.EXTRACT_SCHEMA["properties"]["memories"]["items"]["properties"]["type"]["enum"])


def _date(raw) -> date | None:
    try:
        return date.fromisoformat(raw) if raw else None
    except (ValueError, TypeError):
        return None


async def extract(db: AsyncSession, owner: uuid.UUID, lines: list[tuple[uuid.UUID, str]], *, source_type: str,
                  source_id: uuid.UUID, at: datetime, call_id: uuid.UUID | None = None) -> int:
    """`lines` must already contain only speakers who consented. Returns how many memories were saved."""
    if not lines or not provider.enabled():
        return 0
    speakers = {s for s, _ in lines} | {owner}
    names = dict((await db.execute(select(UserProfile.user_id, UserProfile.display_name).where(
        UserProfile.user_id.in_(speakers)))).all())
    text = "\n".join(f"{names.get(s, 'Someone')}: {t}" for s, t in lines)[:24_000]
    data = await provider.chat_json([
        {"role": "system", "content": prompts.EXTRACT.format(owner=names[owner], date=at.date())},
        {"role": "user", "content": text}], prompts.EXTRACT_SCHEMA, max_tokens=2500, temperature=0.1)
    others = list(await db.scalars(select(Person.id).where(Person.user_id.in_(speakers - {owner}))))
    return await save(db, owner, data.get("memories", []), text, others, source_type=source_type, source_id=source_id,
                      at=at, call_id=call_id, speakers=speakers)


async def save(db: AsyncSession, owner, found: list[dict], transcript: str, people: list[uuid.UUID], *, source_type,
               source_id, at, call_id, speakers) -> int:
    kept = 0
    flat = " ".join(transcript.split()).casefold()
    for m in found[:20]:
        kind, content = m.get("type"), str(m.get("content", "")).strip()[:600]
        excerpt = " ".join(str(m.get("excerpt", "")).split())[:300]
        confidence = min(max(float(m.get("confidence") or 0), 0), 0.95)
        # The quote must really occur in the conversation; otherwise the model made it up.
        if kind not in KINDS or not content or confidence < 0.5 or not excerpt or excerpt.casefold() not in flat:
            continue
        expires = None
        if kind == "HEALTH_UPDATE":
            if not call_id or not all([await active(db, s, "HEALTH_MEMORY", context_id=call_id) for s in speakers]):
                continue
            expires = now() + timedelta(days=SENSITIVE_DAYS)
        twin = await db.scalar(select(Memory).where(
            Memory.owner_user_id == owner, Memory.memory_type == kind, Memory.status != "DELETED",
            func.similarity(Memory.content, content) > 0.6).limit(1))
        source = {"source_type": source_type, "source_id": source_id, "source_timestamp": at, "excerpt": excerpt}
        if twin:
            if not await db.scalar(select(MemorySource.id).where(MemorySource.memory_id == twin.id,
                                                                 MemorySource.source_id == source_id)):
                db.add(MemorySource(memory_id=twin.id, **source))
            continue
        consent = await active(db, owner, "AI_MEMORY", context_id=call_id) if call_id else None
        mem = Memory(id=uuid.uuid4(), owner_user_id=owner, related_person_ids=people, memory_type=kind, content=content,
                     importance_score=min(max(float(m.get("importance") or 0.5), 0), 1), status="ACTIVE",
                     extraction_confidence=confidence, event_date=_date(m.get("event_date")),
                     follow_up_date=_date(m.get("follow_up_date")), consent_id=consent.id if consent else None,
                     expires_at=expires)
        db.add(mem)
        await db.flush()
        db.add(MemorySource(memory_id=mem.id, **source))
        await enqueue(db, "index", {"type": "MEMORY", "id": mem.id})
        kept += 1
    return kept
