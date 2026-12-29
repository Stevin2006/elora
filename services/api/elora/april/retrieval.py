"""Hybrid retrieval. Authorisation is part of the SQL that produces candidates, not a filter applied afterwards."""
import re
import time
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from datetime import time as clock
from zoneinfo import ZoneInfo

from sqlalchemy import and_, exists, func, literal, or_, select, union_all
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from ..authz import event_visible, family_ids, message_visible, not_blocked, post_visible, story_visible
from ..errors import ApiError
from ..models import (
    DATED,
    Call,
    CallParticipant,
    CallTranscript,
    Comment,
    ConsentRecord,
    Conversation,
    ConversationMember,
    FamilyEvent,
    FamilyMembership,
    Memory,
    Message,
    Person,
    Post,
    PostAudience,
    PrivacySettings,
    SearchDocument,
    Story,
    TranscriptSegment,
)
from ..observability import RETRIEVAL_LATENCY
from ..security import now
from . import provider

D = SearchDocument


@dataclass(frozen=True)
class Scope:
    """`conversation_id` set means the answer will be read by a whole group, so only shared sources qualify."""

    user_id: uuid.UUID
    conversation_id: uuid.UUID | None = None


@dataclass
class Evidence:
    ref: str
    type: str
    id: uuid.UUID
    text: str
    when: datetime | None = None
    author_id: uuid.UUID | None = None
    author: str = ""
    kin: str = ""  # who the author is to the person asking, from the family graph
    title: str = ""
    to_id: uuid.UUID | None = None  # of a message in a one-to-one chat: who it was written to
    to: str = ""  # that person, or the name of the group it was written in
    link: str = ""
    inferred: bool = False
    score: float = 0


@dataclass
class Filters:
    since: datetime | None = None
    until: datetime | None = None
    author_ids: set[uuid.UUID] = field(default_factory=set)
    types: set[str] = field(default_factory=set)


def _ai_posts_ok(author):
    s = aliased(PrivacySettings)
    return exists().where(s.user_id == author, s.ai_use_posts.is_(True))


def _author_consents():
    m = aliased(ConversationMember)
    return exists().where(m.conversation_id == Message.conversation_id, m.user_id == Message.sender_id,
                          m.ai_consent.is_(True), m.left_at.is_(None))


def allowed_documents(scope: Scope, types: set[str] | None = None):
    """Subquery of (document id, author id) the reader is entitled to have April use."""
    me = scope.user_id
    if scope.conversation_id:
        return _group_documents(scope.conversation_id)
    c = aliased(ConsentRecord)
    parts = {
        "POST": select(D.id, Post.author_id.label("author")).join(Post, Post.id == D.source_id).where(
            D.source_type == "POST", post_visible(me), _ai_posts_ok(Post.author_id)),
        "COMMENT": select(D.id, Comment.author_id).join(Comment, Comment.id == D.source_id).join(
            Post, Post.id == Comment.post_id).where(
            D.source_type == "COMMENT", Comment.deleted_at.is_(None), post_visible(me),
            not_blocked(me, Comment.author_id), _ai_posts_ok(Comment.author_id)),
        "MESSAGE": select(D.id, Message.sender_id).join(Message, Message.id == D.source_id).where(
            D.source_type == "MESSAGE", Message.deleted_at.is_(None), message_visible(me), _author_consents(),
            not_blocked(me, Message.sender_id)),
        "STORY": select(D.id, Story.created_by).join(Story, Story.id == D.source_id).where(
            D.source_type == "STORY", story_visible(me)),
        "EVENT": select(D.id, FamilyEvent.created_by).join(FamilyEvent, FamilyEvent.id == D.source_id).where(
            D.source_type == "EVENT", event_visible(me)),
        "MEMORY": select(D.id, Memory.owner_user_id).join(Memory, Memory.id == D.source_id).where(
            D.source_type == "MEMORY", Memory.owner_user_id == me, Memory.status == "ACTIVE",
            or_(Memory.expires_at.is_(None), Memory.expires_at > now())),
        # A transcript line needs me on the call *and* that speaker's live AI memory consent for that call.
        "TRANSCRIPT": select(D.id, TranscriptSegment.speaker_id).join(
            TranscriptSegment, TranscriptSegment.id == D.source_id).join(
            CallTranscript, CallTranscript.id == TranscriptSegment.transcript_id).join(
            CallParticipant, and_(CallParticipant.call_id == CallTranscript.call_id, CallParticipant.user_id == me,
                                  CallParticipant.joined_at.is_not(None))).where(
            D.source_type == "TRANSCRIPT", not_blocked(me, TranscriptSegment.speaker_id),
            exists().where(c.subject_id == TranscriptSegment.speaker_id, c.scope == "AI_MEMORY",
                           c.context_id == CallTranscript.call_id, c.status == "ACTIVE")),
    }
    chosen = [q for k, q in parts.items() if not types or k in types]
    return union_all(*chosen).subquery()


def _group_documents(conversation_id: uuid.UUID):
    """Only what every current member can already see: this chat, and the family's own posts and events."""
    m = aliased(ConversationMember)
    seen_by_all = select(func.max(m.visible_from_seq)).where(
        m.conversation_id == conversation_id, m.left_at.is_(None)).scalar_subquery()
    fam = select(Conversation.family_network_id).where(Conversation.id == conversation_id).scalar_subquery()
    return union_all(
        select(D.id, Message.sender_id.label("author")).join(Message, Message.id == D.source_id).where(
            D.source_type == "MESSAGE", Message.conversation_id == conversation_id, Message.deleted_at.is_(None),
            Message.seq > seen_by_all, _author_consents()),
        select(D.id, Post.author_id).join(Post, Post.id == D.source_id).where(
            D.source_type == "POST", Post.deleted_at.is_(None), _ai_posts_ok(Post.author_id),
            exists().where(PostAudience.post_id == Post.id, PostAudience.family_network_id == fam)),
        select(D.id, FamilyEvent.created_by).join(FamilyEvent, FamilyEvent.id == D.source_id).where(
            D.source_type == "EVENT", FamilyEvent.family_network_id == fam),
    ).subquery()


STOP = set("a an the is are was were be to of in on for and or my our your me i we you he she they it what who when "
           "where which how did do does has have had about with from at this that last week month today yesterday "
           "happened tell show any anyone family recently recent new next there her his him them their us say says said ask "
           "asked talk talked please would could should can will just not no yes if so but as up out over".split())


def terms(q: str) -> list[str]:
    return [t for t in re.findall(r"[^\W_]+", q.casefold()) if t not in STOP and len(t) > 1][:12]


async def search(db: AsyncSession, scope: Scope, query: str, f: Filters | None = None, limit: int = 12
                 ) -> list[Evidence]:
    """Dense + lexical + fuzzy ranks fused with reciprocal rank fusion (k = 60)."""
    started = time.perf_counter()
    f = f or Filters()
    allowed = allowed_documents(scope, f.types or None)
    base = select(D.id).join(allowed, allowed.c.id == D.id)
    if f.since:
        base = base.where(D.source_timestamp >= f.since)
    if f.until:
        base = base.where(D.source_timestamp < f.until)
    if f.author_ids:
        base = base.where(list(allowed.c)[1].in_(f.author_ids))  # (document, author), named by the first branch
    words = terms(query)
    rankings: list[list[uuid.UUID]] = []
    if words:
        tsq = func.to_tsquery("simple", " | ".join(f"{w}:*" for w in words))
        rankings.append(list(await db.scalars(base.where(D.tsv.op("@@")(tsq)).order_by(
            func.ts_rank_cd(D.tsv, tsq).desc()).limit(40))))
        # Trigrams catch transliteration variants such as "Deepavali" and "Dipavali".
        phrase = " ".join(words)
        sim = func.word_similarity(literal(phrase), D.content)
        rankings.append(list(await db.scalars(base.where(sim > 0.35).order_by(sim.desc()).limit(20))))
    if provider.enabled():
        try:
            vec = (await provider.embed([query], query=True))[0]
            dist = D.embedding.cosine_distance(vec)
            rankings.append(list(await db.scalars(base.where(D.embedding.is_not(None), dist < 0.75)
                                                  .order_by(dist).limit(40))))
        except ApiError:
            pass  # lexical results still answer
    if (f.since or f.author_ids or f.types) and not any(rankings):
        rankings.append(list(await db.scalars(base.order_by(D.source_timestamp.desc()).limit(limit))))
    scores: dict[uuid.UUID, float] = {}
    for r in rankings:
        for i, doc in enumerate(r):
            scores[doc] = scores.get(doc, 0) + 1 / (60 + i)
    top = sorted(scores, key=scores.get, reverse=True)[:limit]
    out = await hydrate(db, scope, await _with_replies(db, allowed, top), scores)
    RETRIEVAL_LATENCY.observe(time.perf_counter() - started)
    return out


async def _with_replies(db: AsyncSession, allowed, top: list[uuid.UUID]) -> list[uuid.UUID]:
    """"How is your knee?" is only useful with the answer that followed, which may not contain the word knee. For the best
    three lines of a chat or a call, the line before and the two after are added, through the same permission subquery
    as the search itself."""
    near, seg, after = aliased(Message), aliased(TranscriptSegment), aliased(TranscriptSegment)
    place = func.count(after.id)
    said = list(await db.execute(
        select(D.id, near.id).join(Message, Message.id == D.source_id).join(near, and_(
            near.conversation_id == Message.conversation_id, near.seq.between(Message.seq - 1, Message.seq + 2),
            near.created_at < Message.created_at + timedelta(hours=12),
            near.created_at > Message.created_at - timedelta(hours=12)))
        .where(D.source_type == "MESSAGE", D.id.in_(top)).order_by(near.seq)))
    spoken = list(await db.execute(
        select(D.id, seg.id).join(TranscriptSegment, TranscriptSegment.id == D.source_id)
        .join(seg, and_(seg.transcript_id == TranscriptSegment.transcript_id,
                        seg.start_ms >= TranscriptSegment.start_ms,
                        seg.start_ms < TranscriptSegment.start_ms + 60_000))
        .outerjoin(after, and_(after.transcript_id == seg.transcript_id, after.start_ms < seg.start_ms,
                               after.start_ms >= TranscriptSegment.start_ms))
        .where(D.source_type == "TRANSCRIPT", D.id.in_(top)).group_by(D.id, seg.id, seg.start_ms)
        .having(place <= 2).order_by(seg.start_ms)))
    beside: dict[uuid.UUID, list[uuid.UUID]] = {}
    for doc, line in said + spoken:
        beside.setdefault(doc, []).append(line)
    if not beside:
        return top
    docs = dict((await db.execute(select(D.source_id, D.id).join(allowed, allowed.c.id == D.id).where(
        D.source_type.in_(("MESSAGE", "TRANSCRIPT")),
        D.source_id.in_({x for lines in beside.values() for x in lines})))).all())
    out: list[uuid.UUID] = []
    left = 3
    for doc in top:
        if doc in out:
            continue
        lines = [docs[x] for x in beside.get(doc, []) if x in docs] if left else []
        left -= bool(lines)
        out += [x for x in lines or [doc] if x not in out]
    return out


async def hydrate(db: AsyncSession, scope: Scope, doc_ids: list[uuid.UUID], scores=None) -> list[Evidence]:
    docs = {d.id: d for d in await db.scalars(select(D).where(D.id.in_(doc_ids)))}
    out = []
    for did in doc_ids:
        if not (d := docs.get(did)):
            continue
        e = Evidence(ref="", type=d.source_type, id=d.source_id, text=d.content[:1200], when=d.source_timestamp,
                     score=(scores or {}).get(did, 0))
        if d.source_type == "POST":
            e.author_id, e.link = (await db.get(Post, d.source_id)).author_id, f"/posts/{d.source_id}"
        elif d.source_type == "COMMENT":
            c = await db.get(Comment, d.source_id)
            e.author_id, e.link = c.author_id, f"/posts/{c.post_id}"
        elif d.source_type == "MESSAGE":
            m = await db.get(Message, d.source_id)
            e.author_id, e.link = m.sender_id, f"/messages/{m.conversation_id}?seq={m.seq}"
            chat = await db.get(Conversation, m.conversation_id)
            if chat.type == "DIRECT":
                e.to_id = await db.scalar(select(ConversationMember.user_id).where(
                    ConversationMember.conversation_id == chat.id, ConversationMember.user_id != m.sender_id))
            else:
                e.to = f"the group chat {chat.title or ''}".strip()
        elif d.source_type == "STORY":
            s = await db.get(Story, d.source_id)
            teller = await db.get(Person, s.narrator_person_id) if s.narrator_person_id else None
            e.author_id, e.title, e.link = teller.user_id if teller else s.created_by, s.title, f"/heritage/{s.id}"
            e.author = teller.display_name if teller else ""
        elif d.source_type == "EVENT":
            ev = await db.get(FamilyEvent, d.source_id)
            e.title, e.when, e.link = ev.title, ev.starts_at, "/events"
        elif d.source_type == "MEMORY":
            mem = await db.get(Memory, d.source_id)
            if mem.extraction_confidence < 1 and says_kinship(mem.content):
                continue  # noted before such lines were refused
            e.inferred, e.link, e.title = mem.extraction_confidence < 1, "/memories", mem.memory_type
        else:
            seg = await db.get(TranscriptSegment, d.source_id)
            call = await db.scalar(select(Call).join(CallTranscript, CallTranscript.call_id == Call.id)
                                   .where(CallTranscript.id == seg.transcript_id))
            e.author_id, e.when, e.link = seg.speaker_id, call.started_at, f"/calls/{call.id}"
        out.append(e)
    return out


@dataclass
class Talk:
    """My one-to-one chat with somebody, as far as April may read it."""

    items: list[Evidence]
    mine: bool  # I let her read what I wrote there
    theirs: bool


async def chat_with(db: AsyncSession, scope: Scope, other: uuid.UUID, f: Filters | None = None, limit: int = 8) -> Talk | None:
    """The latest lines of that one chat, oldest first. None if there is no such chat. Looking in it, rather than searching
    for the name, is the only way to know what was said *to* someone: a name is mostly written in chats with others."""
    f = f or Filters()
    a, b = aliased(ConversationMember), aliased(ConversationMember)
    row = (await db.execute(select(Conversation.id, a.ai_consent, b.ai_consent).join(
        a, and_(a.conversation_id == Conversation.id, a.user_id == scope.user_id, a.left_at.is_(None))).join(
        b, and_(b.conversation_id == Conversation.id, b.user_id == other)).where(Conversation.type == "DIRECT").limit(1))).first()
    if not row or scope.conversation_id:
        return None
    allowed = allowed_documents(scope, {"MESSAGE"})
    q = select(D.id).join(allowed, allowed.c.id == D.id).join(Message, Message.id == D.source_id).where(
        Message.conversation_id == row[0])
    if f.since:
        q = q.where(Message.created_at >= f.since)
    if f.until:
        q = q.where(Message.created_at < f.until)
    ids = list(await db.scalars(q.order_by(Message.seq.desc()).limit(limit)))
    return Talk(await hydrate(db, scope, ids[::-1]), row[1], row[2])


# "Meera is your aunt", as a note: how people are related comes from the tree, never from what a model read in a chat.
_KIN = (r"(?:(?:grand|step|god)?(?:father|mother|son|daughter|parents?|child)|brother|sister|sibling|uncle|aunt(?:y|ie)?|cousin|"
        r"nephew|niece|husband|wife|spouse|mom|mum|dad|am+a|ap+a|pa+t+i|tha+tha+|m+a+m+[iy]+|m+a+m+a+|ath+ai|at+hai|ch?ith+i|ch?it+ap+a|peri[iy]+am+a|peri[iy]+ap+a|"
        r"mach+an|an+i|kolunth\w+)(?:-in-law)?")
_KINSHIP = re.compile(rf"\b(?:is|are|was|were|as)\s+(?:(?:your|his|her|their)\s+|\S+['’]s\s+)+(?:(?:own|elder|younger|maternal|paternal|real)\s+)*"
                      rf"[\"“']?{_KIN}[\"”']?\W*(?:$|not\b)|\bcalls?\s+\S+\s+[\"“']?{_KIN}\W*$|"
                      rf"\brelation(?:ship)?\b.{{0,60}}\b{_KIN}\b", re.I)


# "You prefer to call her Apo": from "apo" (then, so), which many Tamil sentences begin with. After that everyone was Apo.
_NICKNAME = re.compile(r"\b(?i:calls?|call(?:ed|ing)|nicknamed?|refers? to)\s+(?i:him|her|them|you)\s+(?i:as\s+|by\s+)?[\"“']?"
                       r"(?!(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|Tomorrow|Today|January|February|March|April|May|June|July|"
                       r"August|September|October|November|December)[A-Z\u0900-\u0d7f]\w*[\"”']?\W*$|\b(?i:nickname)\b")


def says_kinship(note: str) -> bool:
    """Who somebody is, or what they are called. The tree knows both, and a model reading a chat gets them wrong."""
    return bool(_KINSHIP.search(note.strip()) or _NICKNAME.search(note.strip()))


# Words that only begin or join a sentence, in English letters or Tamil script. A search for them finds any old message.
_FILLER = re.compile(r"(?<!\w)(?:ap+[ou]|ap+[ou]ram|sari+|seri+|ok+|okay|hm+|appadiya|அப்போ|அப்ப|அப்புறம்|சரி)(?!\w)", re.I)


def without_filler(question: str) -> str:
    return " ".join(_FILLER.sub(" ", question).split()) or question


# ---------------------------------------------------------------- understanding the question
ROUTES: list[tuple[str, str]] = [
    ("RELATIONSHIP_QUERY", r"\b(how (am|is|are) .*related|related to|relationship (to|with|between)|who is|cousin of)\b"),
    ("EVENT_QUERY", r"\b(gathering|event|wedding|function|birthday|anniversary|when (is|are) (our|the|my))\b"),
    ("STORY_QUERY", r"\b(story|stories|tradition|childhood|recipe|used to|heritage)\b"),
    ("MEDIA_QUERY", r"\b(photo|photos|picture|pictures|video|videos)\b"),
    ("CALL_MEMORY_QUERY", r"\b(on the call|last call|our call|when we (spoke|talked)|promise|promised|follow.?up)\b"),
    ("MESSAGE_QUERY", r"\b(message|messages|chat|texted|did we decide|conversation|said in)\b"),
    ("POST_QUERY", r"\b(post|posted|announce|graduat|shared|happened|missed|news)"),
    ("PROFILE_QUERY", r"\b(how old|birth ?day of|born|language does)\b"),
]
TYPES = {"EVENT_QUERY": {"EVENT", "POST", "MESSAGE"}, "STORY_QUERY": {"STORY"}, "MEDIA_QUERY": {"POST"},
         "CALL_MEMORY_QUERY": {"TRANSCRIPT", "MEMORY"}, "MESSAGE_QUERY": {"MESSAGE"}, "POST_QUERY": {"POST", "COMMENT"}}


def route(q: str) -> str:
    hits = [name for name, pat in ROUTES if re.search(pat, q, re.I)]
    if len(hits) > 1 and hits[0] == "RELATIONSHIP_QUERY" and re.search(r"\brelated\b|relationship", q, re.I):
        return hits[0]
    if len(hits) == 1:
        return hits[0]
    return "MULTI_SOURCE_QUERY" if hits or terms(q) else "GENERAL_QUERY"


def time_window(q: str, tz: str) -> tuple[datetime | None, datetime | None]:
    zone = ZoneInfo(tz)
    today = datetime.now(zone).replace(hour=0, minute=0, second=0, microsecond=0)
    s = q.casefold()
    windows = [
        (r"\btoday\b", today, None), (r"\byesterday\b", today - timedelta(days=1), today),
        (r"\b(this|past|last) week\b", today - timedelta(days=7), None),
        (r"\b(this|past|last) month\b", today - timedelta(days=31), None),
        (r"\b(recent|recently|lately|missed)\b", today - timedelta(days=21), None),
        (r"\b(this|past) year\b", today - timedelta(days=365), None),
    ]
    for pat, a, b in windows:
        if re.search(pat, s):
            return a.astimezone(UTC), b.astimezone(UTC) if b else None
    return None, None


async def upcoming_events(db: AsyncSession, scope: Scope, limit: int = 5) -> list[Evidence]:
    q = select(FamilyEvent).where(FamilyEvent.starts_at > now() - timedelta(hours=6))
    if scope.conversation_id:
        q = q.where(FamilyEvent.family_network_id == select(Conversation.family_network_id).where(
            Conversation.id == scope.conversation_id).scalar_subquery())
    else:
        q = q.where(event_visible(scope.user_id))
    found = [Evidence(ref="", type="EVENT", id=e.id, text=f"{e.title}. {e.description}"
                      + (f" At {e.location}." if e.location else ""), title=e.title, when=e.starts_at, link="/events",
                      score=1) for e in await db.scalars(q.order_by(FamilyEvent.starts_at).limit(limit))]
    if not scope.conversation_id:  # my own plans are nobody else's business, so never in a group
        found += [Evidence(ref="", type="MEMORY", id=m.id, text=f"{m.content} (on your own calendar)", when=plan_start(m, IST),
                           title="PLAN", link="/events", score=1) for m in await my_plans(db, scope.user_id, limit)]
        found = sorted(found, key=lambda e: e.when)[:limit]
    return found


IST = ZoneInfo("Asia/Kolkata")


async def my_plans(db: AsyncSession, me: uuid.UUID, limit: int = 100) -> list[Memory]:
    """Dated things April noted for this person: their own calendar, which only they can see."""
    return list(await db.scalars(select(Memory).where(
        Memory.owner_user_id == me, Memory.status == "ACTIVE", Memory.memory_type.in_(DATED),
        Memory.event_date >= now().astimezone(IST).date(), Memory.calendar_answered.is_(False))
        .order_by(Memory.event_date, Memory.event_time.nulls_first()).limit(limit)))


def plan_start(m: Memory, zone: ZoneInfo) -> datetime:
    return datetime.combine(m.event_date, m.event_time or clock(9), zone)


async def shared_family_ids(db: AsyncSession, a: uuid.UUID, b: uuid.UUID) -> list[uuid.UUID]:
    return list(await db.scalars(select(FamilyMembership.family_network_id).where(
        FamilyMembership.user_id == b, FamilyMembership.status == "ACTIVE",
        FamilyMembership.family_network_id.in_(family_ids(a)))))
