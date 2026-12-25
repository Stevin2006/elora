import uuid
from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter
from pydantic import Field
from sqlalchemy import delete, select

from ..april import briefing, index, provider
from ..authz import require_member, require_person
from ..deps import DB, Me
from ..errors import not_found
from ..infra import enqueue
from ..models import Memory, MemorySource, Person
from ..security import now
from ..views import Model, Ok

router = APIRouter(prefix="/memories", tags=["memories"])
Kind = Literal["LIFE_UPDATE", "EVENT", "COMMITMENT", "FOLLOW_UP", "PREFERENCE", "PERSONAL_MILESTONE", "FAMILY_STORY",
               "HEALTH_UPDATE", "UNRESOLVED_TOPIC", "IMPORTANT_DISCUSSION"]


class SourceView(Model):
    source_type: str
    source_id: uuid.UUID
    source_timestamp: datetime
    excerpt: str


class MemoryView(Model):
    id: uuid.UUID
    memory_type: str
    content: str
    people: list[str]
    importance_score: float
    extraction_confidence: float
    event_date: date | None
    follow_up_date: date | None
    status: str
    created_at: datetime
    expires_at: datetime | None
    sources: list[SourceView]


class MemoryIn(Model):
    memory_type: Kind = "FOLLOW_UP"
    content: str = Field(min_length=1, max_length=600)
    person_ids: list[uuid.UUID] = Field(default=[], max_length=10)
    event_date: date | None = None
    follow_up_date: date | None = None


class MemoryPatch(Model):
    content: str | None = Field(None, min_length=1, max_length=600)
    follow_up_date: date | None = None
    status: Literal["ACTIVE", "RESOLVED", "OUTDATED", "DISPUTED"] | None = None


class ExtractIn(Model):
    conversation_id: uuid.UUID


async def _present(db: DB, rows: list[Memory]) -> list[MemoryView]:
    names = dict((await db.execute(select(Person.id, Person.display_name).where(
        Person.id.in_({p for m in rows for p in m.related_person_ids})))).all())
    src: dict[uuid.UUID, list[SourceView]] = {}
    for s in await db.scalars(select(MemorySource).where(MemorySource.memory_id.in_([m.id for m in rows]))):
        src.setdefault(s.memory_id, []).append(SourceView.model_validate(s))
    return [MemoryView(id=m.id, memory_type=m.memory_type, content=m.content, importance_score=m.importance_score,
                       people=[names[p] for p in m.related_person_ids if p in names], status=m.status,
                       extraction_confidence=m.extraction_confidence, event_date=m.event_date,
                       follow_up_date=m.follow_up_date, created_at=m.created_at, expires_at=m.expires_at,
                       sources=src.get(m.id, [])) for m in rows]


@router.get("", response_model=list[MemoryView])
async def list_memories(me: Me, db: DB, status: Literal["ACTIVE", "RESOLVED", "OUTDATED", "DISPUTED"] = "ACTIVE"):
    return await _present(db, list(await db.scalars(select(Memory).where(
        Memory.owner_user_id == me.id, Memory.status == status).order_by(Memory.created_at.desc()).limit(200))))


@router.post("", response_model=MemoryView, status_code=201)
async def add_memory(body: MemoryIn, me: Me, db: DB):
    for p in body.person_ids:
        await require_person(db, me.id, p)
    data = body.model_dump(exclude={"person_ids"})
    m = Memory(id=uuid.uuid4(), owner_user_id=me.id, related_person_ids=body.person_ids, status="ACTIVE",
               extraction_confidence=1.0, importance_score=0.7, created_at=now(), **data)
    db.add(m)
    await db.flush()
    db.add(MemorySource(memory_id=m.id, source_type="MANUAL", source_id=m.id, source_timestamp=now()))
    await enqueue(db, "index", {"type": "MEMORY", "id": m.id})
    await db.commit()
    await briefing.touch(me.id)
    return (await _present(db, [m]))[0]


async def _own(db: DB, me: Me, memory_id: uuid.UUID) -> Memory:
    m = await db.get(Memory, memory_id)
    if not m or m.owner_user_id != me.id:
        raise not_found("Memory")
    return m


@router.patch("/{memory_id}", response_model=MemoryView)
async def edit(memory_id: uuid.UUID, body: MemoryPatch, me: Me, db: DB):
    m = await _own(db, me, memory_id)
    data = body.model_dump(exclude_unset=True)
    if data.get("content"):
        m.content, m.extraction_confidence = data["content"], 1.0  # corrected by its owner, so no longer inferred
    if "follow_up_date" in data:
        m.follow_up_date = data["follow_up_date"]
    if data.get("status"):
        m.status = data["status"]
    await index.index(db, "MEMORY", m.id) if m.status != "ACTIVE" else await enqueue(
        db, "index", {"type": "MEMORY", "id": m.id})
    await db.commit()
    await briefing.touch(me.id)
    return (await _present(db, [m]))[0]


@router.delete("/{memory_id}", response_model=Ok)
async def remove(memory_id: uuid.UUID, me: Me, db: DB):
    await _own(db, me, memory_id)
    await index.remove(db, "MEMORY", memory_id)
    await db.execute(delete(Memory).where(Memory.id == memory_id))
    await db.commit()
    await briefing.touch(me.id)
    return Ok()


@router.post("/extract", response_model=Ok, status_code=202)
async def extract(body: ExtractIn, me: Me, db: DB):
    """Ask April to note follow-ups from a chat, using only messages from people who allow it."""
    provider.require()
    await provider.spend(me.id)
    await require_member(db, me.id, body.conversation_id)
    await enqueue(db, "memory.conversation", {"user_id": me.id, "conversation_id": body.conversation_id})
    await db.commit()
    return Ok()
