"""Keeps `search_documents` in step with its sources. Re-reads the source each time, so replays are harmless."""
import hashlib
import uuid

from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import distinct_on, insert
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import get_settings
from ..models import (
    CallTranscript,
    Comment,
    ConversationMember,
    FamilyEvent,
    MediaAsset,
    Memory,
    MemorySource,
    Message,
    Post,
    PostMedia,
    SearchDocument,
    Story,
    TranscriptSegment,
)
from . import provider


async def _content(db: AsyncSession, kind: str, sid: uuid.UUID):
    """(text, timestamp), or None when this source may not be indexed."""
    if kind == "POST":
        p = await db.get(Post, sid)
        if not p or p.deleted_at:
            return None
        notes = await db.scalars(select(MediaAsset.description).join(PostMedia, PostMedia.media_id == MediaAsset.id)
                                 .where(PostMedia.post_id == sid, MediaAsset.description != ""))
        text = " ".join([p.body, *(f"[Photo: {n}]" for n in notes)]).strip()
        return (text, p.created_at) if text else None
    if kind == "COMMENT":
        c = await db.get(Comment, sid)
        return (c.body, c.created_at) if c and not c.deleted_at else None
    if kind == "MESSAGE":
        m = await db.get(Message, sid)
        if not m or m.deleted_at or not m.sender_id or not m.body or m.kind not in ("TEXT", "MEDIA", "EVENT", "POLL"):
            return None
        member = await db.get(ConversationMember, (m.conversation_id, m.sender_id))
        return (m.body, m.created_at) if member and member.ai_consent else None
    if kind == "STORY":
        s = await db.get(Story, sid)
        return (f"{s.title}\n{s.original_text}", s.created_at) if s and not s.deleted_at else None
    if kind == "EVENT":
        e = await db.get(FamilyEvent, sid)
        return (f"{e.title}. {e.description} {e.location}".strip(), e.created_at) if e else None
    if kind == "MEMORY":
        m = await db.get(Memory, sid)
        return (m.content, m.created_at) if m and m.status == "ACTIVE" else None
    if kind == "TRANSCRIPT":
        row = (await db.execute(select(TranscriptSegment, CallTranscript).join(
            CallTranscript, CallTranscript.id == TranscriptSegment.transcript_id).where(
            TranscriptSegment.id == sid))).first()
        return (row[0].text, row[1].created_at) if row else None
    return None


async def index(db: AsyncSession, kind: str, sid: uuid.UUID) -> None:
    found = await _content(db, kind, sid)
    if not found:
        await remove(db, kind, sid)
        return
    text, ts = found
    digest = hashlib.sha256(text.encode()).hexdigest()
    current = await db.scalar(select(SearchDocument).where(SearchDocument.source_type == kind,
                                                           SearchDocument.source_id == sid))
    model = get_settings().sarvam_embedding_model
    if current and current.content_hash == digest and (current.embedding_model == model or not provider.enabled()):
        return
    vector = (await provider.embed([text]))[0] if provider.enabled() else None
    values = {"content": text, "content_hash": digest, "source_timestamp": ts, "embedding": vector,
              "embedding_model": model if vector else None}
    await db.execute(insert(SearchDocument).values(id=uuid.uuid4(), source_type=kind, source_id=sid, **values)
                     .on_conflict_do_update(index_elements=["source_type", "source_id"], set_=values))


async def index_many(db: AsyncSession, docs: list[tuple[str, uuid.UUID]]) -> None:
    """Many new sources at once, for a copy of the invented family. Words are searchable straight away; a vector is taken
    from an equal text when there is one, so most copies cost no requests at all."""
    found = [(kind, sid, *got) for kind, sid in docs if (got := await _content(db, kind, sid))]
    rows = [(kind, sid, text, ts, hashlib.sha256(text.encode()).hexdigest()) for kind, sid, text, ts in found]
    model = get_settings().sarvam_embedding_model

    async def known(digests) -> dict:
        return dict((await db.execute(select(SearchDocument.content_hash, SearchDocument.embedding).ext(
            distinct_on(SearchDocument.content_hash)).where(SearchDocument.content_hash.in_(digests),
                                               SearchDocument.embedding_model == model))).all())
    have = await known({r[4] for r in rows})
    for kind, sid, text, ts, digest in rows:
        vector = have.get(digest)
        values = {"content": text, "content_hash": digest, "source_timestamp": ts, "embedding": vector,
                  "embedding_model": model if vector is not None else None}
        await db.execute(insert(SearchDocument).values(id=uuid.uuid4(), source_type=kind, source_id=sid, **values)
                         .on_conflict_do_update(index_elements=["source_type", "source_id"], set_=values))
    await db.commit()
    missing = list({r[4]: r[2] for r in rows if r[4] not in have}.items()) if provider.enabled() else []
    for i in range(0, len(missing), 32):
        part = missing[i:i + 32]
        for (digest, _), vector in zip(part, await provider.embed([t for _, t in part]), strict=True):
            await db.execute(update(SearchDocument).where(SearchDocument.content_hash == digest,
                                                          SearchDocument.embedding.is_(None)).values(
                embedding=vector, embedding_model=model))
        await db.commit()


async def remove(db: AsyncSession, kind: str, sid: uuid.UUID) -> None:
    await db.execute(delete(SearchDocument).where(SearchDocument.source_type == kind, SearchDocument.source_id == sid))


async def purge_source(db: AsyncSession, kind: str, sid: uuid.UUID) -> None:
    """Deleting a source also deletes its index row and any memory that rested only on it."""
    await remove(db, kind, sid)
    memory_ids = set(await db.scalars(select(MemorySource.memory_id).where(
        MemorySource.source_type == kind, MemorySource.source_id == sid)))
    await db.execute(delete(MemorySource).where(MemorySource.source_type == kind, MemorySource.source_id == sid))
    for mid in memory_ids:
        if not await db.scalar(select(MemorySource.id).where(MemorySource.memory_id == mid).limit(1)):
            await db.execute(delete(Memory).where(Memory.id == mid))
            await remove(db, "MEMORY", mid)
