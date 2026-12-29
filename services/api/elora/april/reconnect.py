"""April Reconnect: notices a tense exchange by itself, then helps one person think it through, privately.

Detection runs after a direct chat goes quiet. It needs the reader's opt-in, reads only authors who let April read
that chat, and checks both at the moment of use. It never runs on silence and never suggests contact when anything
sounds unsafe.
"""
import re
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import timedelta

from sqlalchemy import exists, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from ..authz import is_blocked, message_visible
from ..errors import ApiError
from ..infra import redis_client
from ..models import (
    AprilMessage,
    AprilSession,
    ConflictSignal,
    Conversation,
    ConversationMember,
    Message,
    Person,
    PrivacySettings,
    UserProfile,
)
from ..notify import nudge
from ..security import now
from . import briefing, memory, orchestrator, prompts, provider
from .retrieval import _author_consents

QUIET = timedelta(minutes=5)  # a chat has settled once nobody has written for this long
REST = timedelta(days=3)  # at most one check-in about the same person in this time
CUES = [("HURTFUL_WORDS", 0.5, r"\b(shut up|hate you|stupid|useless|selfish|you never|you always)\b"),
        ("FRUSTRATION", 0.45, r"\b(fed up|sick of|leave me alone|whatever|forget it|not talking)\b"),
        ("MISUNDERSTANDING", 0.4, r"\b(that'?s not what i (said|meant)|you don'?t understand|misunderst\w+)\b")]
KIND, QUOTE = re.compile(r"KIND:\W*([A-Z_]+)"), re.compile(r"QUOTE:\s*(.+)")
# Any of these stops reconciliation suggestions entirely.
UNSAFE = re.compile(r"\b(hit(s|ting)? me|beat(s|ing)? me|hurts? me|threaten\w*|abus\w+|violen\w+|afraid of (him|her|them)|"
                    r"scared of (him|her|them)|stalk\w*|kill|no contact|restraining|forced me|molest\w*|suicid\w*|"
                    r"end my life|harm myself)\b", re.I)
SAFE_REPLY = ("Thank you for telling me. Your safety matters more than keeping any relationship, and you don't owe anyone "
              "contact. I won't suggest reconnecting. If you're in danger now, call 112. In India you can also reach the "
              "women's helpline on 181, Childline on 1098, or Tele-MANAS on 14416 for emotional support at any hour. "
              "Is there someone you trust who could be with you?")


# ---------------------------------------------------------------- after a chat settles
async def wants_look(db: AsyncSession, conversation_id: uuid.UUID) -> bool:
    """Whether anyone in this chat has asked April to help with it, so most messages queue nothing."""
    m = ConversationMember
    return bool(await db.scalar(select(exists().where(
        m.conversation_id == conversation_id, m.left_at.is_(None), m.ai_consent.is_(True)))))


async def settled(db: AsyncSession, conversation_id: uuid.UUID) -> None:
    conv = await db.get(Conversation, conversation_id)
    if not conv or not conv.last_message_at or conv.last_message_at > now() - QUIET:
        return  # still talking: the job queued by the latest message will look instead
    if conv.type != "DIRECT":  # plans only: a group is no place to look for tension between two people
        for me in list(await db.scalars(select(ConversationMember.user_id).where(
                ConversationMember.conversation_id == conv.id, ConversationMember.left_at.is_(None),
                ConversationMember.ai_consent.is_(True)))):
            await _learn(db, conv, me)
            await db.commit()
        return
    pair = [uuid.UUID(u) for u in conv.direct_key.split(":")]
    for me, other in (pair, pair[::-1]):
        if await is_blocked(db, me, other):
            continue
        await _notice(db, conv, me, other)
        await db.commit()
        await _learn(db, conv, me)
        await db.commit()


async def readable(db: AsyncSession, me: uuid.UUID, conversation_id: uuid.UUID, days: int, limit: int) -> list[Message]:
    """Oldest first, and only what this person can see from authors who let April read this chat."""
    return list(await db.scalars(select(Message).where(
        Message.conversation_id == conversation_id, message_visible(me), _author_consents(),
        Message.deleted_at.is_(None), Message.kind == "TEXT", Message.body != "",
        Message.created_at > now() - timedelta(days=days)).order_by(Message.seq.desc()).limit(limit)))[::-1]


async def names(db: AsyncSession, ids) -> dict:
    return dict((await db.execute(select(UserProfile.user_id, UserProfile.display_name).where(
        UserProfile.user_id.in_(ids)))).all())


async def _notice(db: AsyncSession, conv: Conversation, me: uuid.UUID, other: uuid.UUID) -> None:
    own = await db.get(PrivacySettings, me)
    person = await db.scalar(select(Person.id).where(Person.user_id == other))
    if not own or not own.conflict_checkins or not person:
        return
    if await db.scalar(select(ConflictSignal.id).where(
            ConflictSignal.user_id == me, ConflictSignal.person_id == person,
            ConflictSignal.created_at > now() - REST).limit(1)):
        return
    lines = await readable(db, me, conv.id, 1, 40)
    if not lines or any(UNSAFE.search(m.body) for m in lines):
        return
    r, key = redis_client(), f"looked:{me}:{conv.id}"
    if lines[-1].seq <= int(await r.get(key) or 0):
        return  # nothing new since April last looked
    found = await _judge(db, me, lines)
    await r.set(key, lines[-1].seq, ex=2 * 86_400)
    if not found:
        return
    kind, confidence, source = found
    sid = await db.scalar(insert(ConflictSignal).values(
        id=uuid.uuid4(), user_id=me, person_id=person, kind=kind, confidence=confidence, source_message_id=source)
        .on_conflict_do_nothing().returning(ConflictSignal.id))
    if sid:
        await tell(db, me, person, sid)


async def _judge(db: AsyncSession, me: uuid.UUID, lines: list[Message]) -> tuple[str, float, uuid.UUID] | None:
    if provider.enabled() and len(lines) > 1:
        try:
            await provider.spend(me)
        except ApiError:  # today's budget is used up: the wording check below still works
            pass
        else:
            who = await names(db, {m.sender_id for m in lines})
            text = "\n".join(f"{who.get(m.sender_id, 'Someone')}: {m.body[:500]}" for m in lines)
            sure = 0.8
            try:
                sure = 1 - (await provider.decide(text, prompts.MOOD, prompts.MOODS))["CALM"]
            except ApiError:  # the reading below still works alone
                pass
            if sure < 0.5:
                return None
            # Both must see it, so one model's slip doesn't make trouble between two people.
            r = await provider.chat([{"role": "system", "content": prompts.TENSION}, {"role": "user", "content": text}],
                                    max_tokens=300, temperature=0.1, direct=True)
            kind = (KIND.findall(r) or ["CALM"])[-1]
            if kind not in prompts.TENSIONS:
                return None
            # The quote must really occur; otherwise the model made it up.
            quote = " ".join((QUOTE.findall(r) or [""])[-1].split()).strip(" *\"'“”").casefold()
            hit = next((m for m in reversed(lines) if quote and quote in " ".join(m.body.split()).casefold()), None)
            return (kind, round(sure, 2), hit.id) if hit else None
    for m in reversed(lines):
        for kind, conf, pat in CUES:
            if re.search(pat, m.body, re.I):
                return kind, conf, m.id
    return None


async def tell(db: AsyncSession, me: uuid.UUID, person: uuid.UUID, signal: uuid.UUID) -> bool:
    """Names nobody, because it can show on a lock screen. Quiet hours and daily limits apply; hourly() tries again."""
    return await nudge(db, me, person, "RECONNECT", "April is checking in on you", "Only you can see this.",
                       f"/reconnect?signal={signal}", f"reconnect:{signal}")


async def tell_waiting(db: AsyncSession, me: uuid.UUID) -> None:
    own = await db.get(PrivacySettings, me)
    if own and own.conflict_checkins:
        for s in list(await db.scalars(select(ConflictSignal).where(
                ConflictSignal.user_id == me, ConflictSignal.status == "OPEN", ConflictSignal.created_at > now() - REST))):
            await tell(db, me, s.person_id, s.id)


async def _learn(db: AsyncSession, conv: Conversation, me: uuid.UUID) -> None:
    """Notes plans, promises and news for someone who switched April on in this chat."""
    if not provider.enabled() or not await db.scalar(select(ConversationMember.ai_consent).where(
            ConversationMember.conversation_id == conv.id, ConversationMember.user_id == me,
            ConversationMember.left_at.is_(None))):
        return
    r, key = redis_client(), f"learned:{me}:{conv.id}"
    seen = int(await r.get(key) or 0)
    lines = [m for m in await readable(db, me, conv.id, 2, 60) if m.seq > seen]
    if len(lines) < 3 and not any(memory.WHEN.search(m.body) for m in lines):
        return  # one line is enough when it may be a plan: "dinner at ours on Sunday"
    try:
        await provider.spend(me)
    except ApiError:
        return
    if await memory.extract(db, me, [(m.sender_id, m.body) for m in lines], source_type="MESSAGE",
                            source_id=lines[-1].id, at=lines[-1].created_at,
                            tense=conv.type == "DIRECT" and bool(await _judge(db, me, lines))):
        await briefing.touch(me)
    await r.set(key, lines[-1].seq, ex=30 * 86_400)


# ---------------------------------------------------------------- the private talk, typed or spoken
@dataclass
class Talk:
    messages: list[dict] = field(default_factory=list)
    unsafe: bool = False
    blocked: bool = False


async def prepare(db: AsyncSession, me: uuid.UUID, session_id: uuid.UUID, text: str, person_id: uuid.UUID | None,
                  extra: str = "") -> Talk:
    past = list(await db.scalars(select(AprilMessage).where(AprilMessage.session_id == session_id)
                                 .order_by(AprilMessage.created_at)))
    t = Talk(unsafe=bool(UNSAFE.search(text)) or any(m.meta.get("safety") for m in past))
    other = await db.scalar(select(Person.user_id).where(Person.id == person_id)) if person_id else None
    t.blocked = bool(other and await is_blocked(db, me, other))
    if t.unsafe:
        return t
    p = await db.get(UserProfile, me)
    system = prompts.RECONNECT.format(name=p.display_name, language=orchestrator.LANG[p.communication_language])
    system += prompts.everyday(provider.written_in(text), p.communication_language)
    if t.blocked:
        system += "\nThe user has blocked this person. Respect that: do not suggest contact, a call or a message."
    elif other and (chat := await _recent(db, me, other)):
        system += prompts.RECONNECT_CHAT + chat
    t.messages = [{"role": "system", "content": system + extra}, *[
        {"role": "user" if m.role == "USER" else "assistant", "content": m.body} for m in past[-12:]],
        {"role": "user", "content": text}]
    return t


async def _recent(db: AsyncSession, me: uuid.UUID, other: uuid.UUID) -> str:
    from ..messaging import direct_key
    cid = await db.scalar(select(Conversation.id).where(Conversation.direct_key == direct_key(me, other)))
    lines = await readable(db, me, cid, 7, 30) if cid else []
    who = await names(db, {m.sender_id for m in lines})
    return "\n".join(f"- {who.get(m.sender_id, 'Someone')}: {m.body[:300]}" for m in lines)


async def stream(t: Talk, *, direct: bool = False) -> AsyncIterator[str]:
    if t.unsafe:
        yield SAFE_REPLY
        return
    async for d in provider.chat_stream(t.messages, direct=direct, temperature=0.5):
        yield d


async def said(db: AsyncSession, me: uuid.UUID, session_id: uuid.UUID) -> list[AprilMessage] | None:
    """What this person wrote in their own private talk, or None if it isn't theirs."""
    s = await db.get(AprilSession, session_id)
    if not s or s.user_id != me or s.mode != "RECONNECT":
        return None
    return list(await db.scalars(select(AprilMessage).where(
        AprilMessage.session_id == s.id, AprilMessage.role == "USER").order_by(AprilMessage.created_at)))
