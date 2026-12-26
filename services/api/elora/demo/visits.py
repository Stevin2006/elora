"""Trying Elora without an account. Each visitor gets a private copy of the invented family for a day.

A copy is separate from everything else: every account in it carries the same `demo_id`, `authz.profile_visible` keeps
demo and real accounts apart, and `deps.OwnAccount` closes what could reach outside, such as invitations.
"""
import uuid
from datetime import datetime, timedelta

from sqlalchemy import and_, delete, or_, select, union
from sqlalchemy.ext.asyncio import AsyncSession

from .. import storage
from ..april import index
from ..config import get_settings
from ..errors import ApiError
from ..infra import DEMO, enqueue, rate_limit, redis_client
from ..models import (
    ConsentRecord,
    Conversation,
    ConversationMember,
    FamilyEvent,
    FamilyMembership,
    FamilyNetwork,
    MediaAsset,
    Memory,
    Message,
    Person,
    Post,
    SearchDocument,
    Story,
    TranscriptSegment,
    User,
)
from ..security import now
from ..usernames import suggest
from .family import IST, Seed

VISITOR = "ananya"


async def start(db: AsyncSession, ip: str) -> tuple[User, datetime]:
    """Builds a copy and returns the account the visitor uses, with the time it ends. The caller commits."""
    st = get_settings()
    if not st.demo_visits_per_day:
        raise ApiError(404, "demo_off", "The demo isn't open on this server")
    await rate_limit(f"demo:ip:{ip}", 10, 3600)
    key, r = f"demo-visits:{datetime.now(IST).date()}", redis_client()
    n = await r.incr(key)
    if n == 1:
        await r.expire(key, 100_000)
    if n > st.demo_visits_per_day:
        raise ApiError(429, "demo_full", "Many people have tried the demo today, so it's closed until tomorrow. "
                                         "You can still create your own account.")
    DEMO.set(True)
    demo_id = uuid.uuid4()
    # Nobody can sign in to these: there is no password, and mail to .invalid goes nowhere.
    seed = Seed(db, demo_id=demo_id, email=lambda k: f"{k}.{demo_id.hex}@demo.invalid", username=suggest)
    try:
        await seed.build()
    except Exception:
        await storage.delete(*[k + end for k, _ in seed.pictures for end in ("", "-thumb")])
        raise
    await enqueue(db, "demo.index", {"demo_id": demo_id, "docs": seed.docs})
    user = await db.get(User, seed.u[VISITOR])
    await db.refresh(user, ["created_at"])
    return user, user.created_at + timedelta(hours=st.demo_hours)


async def index_copy(db: AsyncSession, p: dict) -> None:
    await index.index_many(db, [(kind, uuid.UUID(sid)) for kind, sid in p["docs"]])


async def delete_old(db: AsyncSession) -> None:
    old = select(User.demo_id).where(User.demo_id.is_not(None), User.created_at < now() - timedelta(
        hours=get_settings().demo_hours)).distinct()
    for demo_id in list(await db.scalars(old)):
        await enqueue(db, "demo.delete", {"demo_id": demo_id}, dedupe=f"demo.delete:{demo_id}")
    await db.commit()


async def delete_copy(db: AsyncSession, p: dict) -> None:
    await remove(db, list(await db.scalars(select(User.id).where(User.demo_id == uuid.UUID(p["demo_id"])))))


async def remove(db: AsyncSession, users: list[uuid.UUID]) -> None:
    """Deletes these accounts and all they made, families included. Only for invented people: a real person's account goes
    through `account.delete`, which leaves the family standing."""
    if not users:
        return
    fams = list(await db.scalars(select(FamilyNetwork.id).where(FamilyNetwork.created_by.in_(users))))
    persons = list(await db.scalars(select(Person.id).where(or_(
        Person.user_id.in_(users),
        and_(Person.user_id.is_(None), Person.id.in_(select(FamilyMembership.person_id).where(
            FamilyMembership.family_network_id.in_(fams))))))))
    files = [k for row in await db.execute(select(MediaAsset.object_key, MediaAsset.thumb_key).where(
        MediaAsset.owner_id.in_(users))) for k in row]
    files += list(await db.scalars(select(ConsentRecord.artifact_key).where(ConsentRecord.subject_id.in_(users))))
    # On a development server the shared accounts may have joined someone else's family. That family's chat stays.
    chats = select(Conversation.id).where(or_(
        Conversation.created_by.in_(users), Conversation.family_network_id.in_(fams),
        and_(Conversation.type == "DIRECT", Conversation.id.in_(select(ConversationMember.conversation_id).where(
            ConversationMember.user_id.in_(users))))))
    made = union(select(Post.id).where(Post.author_id.in_(users)),
                 select(Message.id).where(or_(Message.conversation_id.in_(chats), Message.sender_id.in_(users))),
                 select(Story.id).where(Story.family_network_id.in_(fams)),
                 select(FamilyEvent.id).where(FamilyEvent.family_network_id.in_(fams)),
                 select(Memory.id).where(Memory.owner_user_id.in_(users)),
                 select(TranscriptSegment.id).where(TranscriptSegment.speaker_id.in_(users)))
    # Files first: if storage is down the rows still say what is left, and the job tries again.
    await storage.delete(*files)
    for f in fams:
        await enqueue(db, "graph.sync", {"kind": "family", "id": f})
    for i in persons:
        await enqueue(db, "graph.sync", {"kind": "person", "id": i})
    await db.execute(delete(SearchDocument).where(SearchDocument.source_id.in_(made)))
    await db.execute(delete(Conversation).where(Conversation.id.in_(chats)))
    await db.execute(delete(FamilyNetwork).where(FamilyNetwork.id.in_(fams)))
    await db.execute(delete(Person).where(Person.id.in_(persons)))
    await db.execute(delete(User).where(User.id.in_(users)))
