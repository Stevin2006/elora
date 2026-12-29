"""What might be worth asking about before a call. Private to the caller, dismissible, never in the way."""
import json
import uuid
from datetime import datetime, timedelta

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..authz import event_visible, person_visible, post_visible, require_person
from ..infra import redis_client
from ..kinship.labels import english
from ..models import (
    Call,
    CallParticipant,
    FamilyEvent,
    Memory,
    Message,
    Person,
    PersonPreference,
    Post,
    PrivacySettings,
)
from ..observability import CACHE
from ..security import now
from . import retrieval

TTL = 900


class BriefItem(BaseModel):
    kind: str  # COMMITMENT FOLLOW_UP POST EVENT BIRTHDAY MESSAGE ...
    text: str
    link: str
    source_id: uuid.UUID
    when: datetime | None = None
    inferred: bool = False
    score: float = 0


class Briefing(BaseModel):
    person_id: uuid.UUID
    person_name: str
    relationship: str | None
    last_talked_at: datetime | None
    items: list[BriefItem]
    enabled: bool = True


async def touch(*user_ids) -> None:
    """Invalidate every cached briefing that depends on these users."""
    r = redis_client()
    async with r.pipeline(transaction=False) as p:
        for u in {u for u in user_ids if u}:
            p.incr(f"briefver:{u}")
        await p.execute()


# Short lines of April's own, in the reader's language. Not yet read by a native speaker.
WORDS = {
    "en-IN": {"today": "Their birthday is today", "tomorrow": "Their birthday is tomorrow",
              "days": "Their birthday is in {n} days", "soon": "{title} is coming up", "posted": "Posted"},
    "ta-IN": {"today": "இன்று பிறந்தநாள்", "tomorrow": "நாளை பிறந்தநாள்", "days": "பிறந்தநாளுக்கு இன்னும் {n} நாட்கள்",
              "soon": "விரைவில்: {title}", "posted": "பதிவு"},
    "ml-IN": {"today": "ഇന്ന് പിറന്നാൾ", "tomorrow": "നാളെ പിറന്നാൾ", "days": "പിറന്നാളിന് ഇനി {n} ദിവസം",
              "soon": "ഉടൻ: {title}", "posted": "പോസ്റ്റ്"},
    "hi-IN": {"today": "आज जन्मदिन है", "tomorrow": "कल जन्मदिन है", "days": "जन्मदिन में {n} दिन बाकी",
              "soon": "जल्द ही: {title}", "posted": "पोस्ट"},
}


async def build(db: AsyncSession, me: uuid.UUID, person_id: uuid.UUID, *, fresh: bool = False) -> Briefing:
    person = await require_person(db, me, person_id)  # permission first, even on a cache hit
    pref = await db.get(PersonPreference, (me, person_id))
    if pref and not pref.briefings:
        return Briefing(person_id=person_id, person_name=person.display_name, relationship=None, last_talked_at=None,
                        items=[], enabled=False)
    r = redis_client()
    vers = await r.mget(f"briefver:{me}", f"briefver:{person.user_id}")
    key = f"brief:{me}:{person_id}:{vers[0]}:{vers[1]}"
    if not fresh and (hit := await r.get(key)):
        CACHE.labels("briefing", "hit").inc()
        return Briefing(**json.loads(hit))
    CACHE.labels("briefing", "miss").inc()
    b = await _compute(db, me, person)
    await r.set(key, b.model_dump_json(), ex=TTL)
    return b


async def _compute(db: AsyncSession, me: uuid.UUID, person) -> Briefing:
    from ..views import kin_lookup
    kin = await kin_lookup(db, me)
    said = WORDS.get(kin.language, WORDS["en-IN"])
    rels = kin.graph.relationships(kin.me, person.id, limit=1) if kin.me else []
    today = now().date()
    items: list[BriefItem] = []
    base = {"COMMITMENT": 0.95, "FOLLOW_UP": 0.9, "UNRESOLVED_TOPIC": 0.6, "HEALTH_UPDATE": 0.8, "EVENT": 0.8,
            "PERSONAL_MILESTONE": 0.75, "LIFE_UPDATE": 0.65}
    for m in await db.scalars(select(Memory).where(
            Memory.owner_user_id == me, Memory.status == "ACTIVE", Memory.related_person_ids.contains([person.id]),
            (Memory.expires_at.is_(None)) | (Memory.expires_at > now()))):
        if m.extraction_confidence < 1 and retrieval.says_kinship(m.content):
            continue
        age = max((now() - m.created_at).days, 0)
        due = m.follow_up_date or m.event_date
        near = 0.35 if due and abs((due - today).days) <= 7 else 0
        score = base.get(m.memory_type, 0.4) * (0.5 + m.importance_score / 2) * m.extraction_confidence \
            * max(0.4, 1 - age / 120) + near
        items.append(BriefItem(kind=m.memory_type, text=m.content, link="/memories", source_id=m.id, when=m.created_at,
                               inferred=m.extraction_confidence < 1, score=score))
    if person.user_id:
        ok = await db.scalar(select(PrivacySettings.ai_use_posts).where(PrivacySettings.user_id == person.user_id))
        if ok:
            for p in await db.scalars(select(Post).where(
                    post_visible(me), Post.author_id == person.user_id, Post.created_at > now() - timedelta(days=21),
                    Post.body != "").order_by(Post.created_at.desc()).limit(3)):
                days = (now() - p.created_at).days
                big = p.type in ("ANNOUNCEMENT", "MILESTONE")
                items.append(BriefItem(kind="POST", text=f"{said['posted']}: “{p.body[:140]}”", link=f"/posts/{p.id}",
                                       source_id=p.id, when=p.created_at, score=(0.7 if big else 0.5) * (1 - days / 42)))
        shared = await retrieval.shared_family_ids(db, me, person.user_id)
        for e in await db.scalars(select(FamilyEvent).where(
                event_visible(me), FamilyEvent.family_network_id.in_(shared), FamilyEvent.starts_at > now(),
                FamilyEvent.starts_at < now() + timedelta(days=30)).order_by(FamilyEvent.starts_at).limit(2)):
            days = (e.starts_at - now()).days
            items.append(BriefItem(kind="EVENT", text=said["soon"].format(title=e.title), link="/events", source_id=e.id,
                                   when=e.starts_at, score=0.7 - days / 100))
    if person.birth_date and not person.is_deceased:
        from ..routers.events import next_occurrence
        away = (next_occurrence(person.birth_date, today) - today).days
        if away <= 14:
            text = said["today"] if away == 0 else said["tomorrow"] if away == 1 else said["days"].format(n=away)
            items.append(BriefItem(kind="BIRTHDAY", text=text, link="/events", source_id=person.id, score=1.1 - away / 50))
    items.sort(key=lambda i: i.score, reverse=True)
    return Briefing(person_id=person.id, person_name=person.display_name,
                    relationship=english(rels[0]) if rels else None, items=items[:5],
                    last_talked_at=await _last_talk(db, me, person.user_id))


async def _last_talk(db: AsyncSession, me: uuid.UUID, other: uuid.UUID | None) -> datetime | None:
    if not other:
        return None
    from ..messaging import direct_key
    from ..models import Conversation
    msg = await db.scalar(select(Message.created_at).join(Conversation, Conversation.id == Message.conversation_id).where(
        Conversation.direct_key == direct_key(me, other), Message.sender_id.is_not(None)).order_by(
        Message.seq.desc()).limit(1))
    a, b = CallParticipant.__table__.alias(), CallParticipant.__table__.alias()
    call = await db.scalar(select(Call.started_at).join(a, a.c.call_id == Call.id).join(b, b.c.call_id == Call.id).where(
        a.c.user_id == me, b.c.user_id == other, a.c.joined_at.is_not(None), b.c.joined_at.is_not(None))
        .order_by(Call.started_at.desc()).limit(1))
    return max((x for x in (msg, call) if x), default=None)


async def near(db: AsyncSession, me: uuid.UUID, limit: int) -> list[tuple[int, uuid.UUID]]:
    """Living relatives with an account, closest kin first, without anyone this person muted."""
    from ..views import kin_lookup
    kin = await kin_lookup(db, me)
    if not kin.me:
        return []
    muted = select(PersonPreference.person_id).where(
        PersonPreference.user_id == me, (PersonPreference.nudges.is_(False)) | (PersonPreference.briefings.is_(False)))
    found = []
    for pid in await db.scalars(select(Person.id).where(
            person_visible(me), Person.id.in_(list(kin.people)), Person.user_id.is_not(None), Person.user_id != me,
            Person.is_deceased.is_(False), Person.id.not_in(muted))):
        paths = kin.graph.relationships(kin.me, pid, limit=1)
        found.append((len(paths[0].path) if paths else 9, str(pid), pid))  # not on the tree yet: after closer kin
    return [(steps, pid) for steps, _, pid in sorted(found)[:limit]]


async def circle(db: AsyncSession, me: uuid.UUID, limit: int = 9) -> list[tuple[uuid.UUID, datetime | None]]:
    """The closest relatives with when each was last talked to, most recent first."""
    rows = []
    for _, pid in await near(db, me, limit):
        person = await db.get(Person, pid)
        rows.append((pid, await _last_talk(db, me, person.user_id)))
    return sorted(rows, key=lambda r: r[1].timestamp() if r[1] else 0, reverse=True)


async def suggest(db: AsyncSession, me: uuid.UUID) -> Briefing | None:
    """The one relative it would be nicest to call now. Nobody, if the user turned suggestions off."""
    own = await db.get(PrivacySettings, me)
    if not own or not own.reminders_enabled:
        return None
    best: tuple[float, Briefing] | None = None
    for steps, pid in await near(db, me, 8):
        b = await build(db, me, pid)
        days = (now() - b.last_talked_at).total_seconds() / 86400 if b.last_talked_at else 30
        score = (b.items[0].score if b.items else 0) + min(days / 30, 1) * 0.3 + 0.4 / steps - (0.6 if days < 0.5 else 0)
        if best is None or score > best[0]:
            best = (score, b)
    return best[1] if best else None
