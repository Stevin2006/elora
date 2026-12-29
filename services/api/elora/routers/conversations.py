import uuid
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Query
from pydantic import Field, model_validator
from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert

from .. import translation
from ..april import provider
from ..authz import (
    can_contact,
    member_ids,
    message_visible,
    relatives,
    require_family,
    require_member,
    translation_allowed,
)
from ..consent import share_style, style_grants
from ..deps import DB, Me
from ..errors import forbidden, invalid, not_found
from ..infra import audit, enqueue, publish, redis_client
from ..messaging import direct_conversation, post_message
from ..models import (
    Conversation,
    ConversationMember,
    FamilyMembership,
    MediaAsset,
    Message,
    MessageAttachment,
    MessageTranslation,
    PollVote,
    PrivacySettings,
    User,
    UserProfile,
)
from ..security import now
from ..views import MediaView, Model, Ok, UserCard, kin_lookup, media_view, user_cards
from . import rehearsal_voice
from .posts import ReactionCount, ReactionIn, reactions_for, set_reaction
from .users import is_minor

router = APIRouter(tags=["messages"])


class DirectIn(Model):
    user_id: uuid.UUID


class GroupIn(Model):
    title: str = Field(min_length=1, max_length=80)
    family_id: uuid.UUID
    member_ids: list[uuid.UUID] = Field(min_length=1, max_length=100)


class MemberView(Model):
    user: UserCard
    role: str
    online: bool
    ai_consent: bool = Field(description="This person lets April read what they write here")
    call_consent: bool = Field(description="This person's side of calls here is written down for April")


class ConversationView(Model):
    id: uuid.UUID
    type: Literal["DIRECT", "FAMILY", "GROUP"]
    title: str
    family_id: uuid.UUID | None
    members: list[MemberView]
    my_role: str
    my_ai_consent: bool
    my_call_consent: bool
    muted: bool
    my_style_shared: bool | None = Field(description="The other person may rehearse with a partner who borrows how I write. "
                                                     "Empty where that isn't possible: groups, friends, under 18")
    my_auto_translate_text: bool = Field(description="Messages from others here are translated for me by themselves")
    my_auto_translate_voice: bool = Field(description="The same for voice messages")
    ask_translation: bool = Field(description="Ask me once whether what I write may be translated: someone here uses another "
                                  "language and I haven't answered yet")
    april_enabled: bool
    unread: int
    last_message: str | None
    last_message_at: datetime | None
    last_seq: int


class Poll(Model):
    question: str = Field(min_length=1, max_length=200)
    options: list[str] = Field(min_length=2, max_length=8)


class MessageIn(Model):
    client_id: str = Field(min_length=8, max_length=64, description="Idempotency key chosen by the client")
    body: str = Field("", max_length=8000)
    media_ids: list[uuid.UUID] = Field(default=[], max_length=10)
    voice: bool = False
    reply_to_id: uuid.UUID | None = None
    poll: Poll | None = None

    @model_validator(mode="after")
    def _content(self):
        if not self.body.strip() and not self.media_ids and not self.poll:
            raise ValueError("Write a message or attach something")
        return self


class ReplyPreview(Model):
    id: uuid.UUID
    sender_name: str
    body: str


class PollView(Model):
    question: str
    options: list[str]
    votes: list[int]
    my_vote: int | None


class TranslationView(Model):
    language: str
    source_language: str
    text: str
    transcript: str = Field(description="What was said, for a voice message")
    audio: MediaView | None
    copied_voice: bool = Field(description="The audio is an AI copy of the sender's voice, not a stock one")


class MessageView(Model):
    id: uuid.UUID
    conversation_id: uuid.UUID
    seq: int
    client_id: str | None
    kind: str
    sender: UserCard | None
    mine: bool
    body: str
    data: dict
    media: list[MediaView]
    translation: TranslationView | None = Field(description="In the reader's language, if it was in another")
    reply_to: ReplyPreview | None
    poll: PollView | None
    reactions: list[ReactionCount]
    my_reaction: str | None
    status: Literal["sent", "delivered", "read"] | None
    pinned: bool
    edited: bool
    deleted: bool
    created_at: datetime


class MessagePage(Model):
    items: list[MessageView]
    has_more: bool


class SettingsIn(Model):
    ai_consent: bool | None = None
    call_consent: bool | None = None
    style_shared: bool | None = Field(None, description="One-to-one chats only: let them rehearse with how I write")
    muted: bool | None = None
    auto_translate_text: bool | None = Field(None, description="Only for this chat; other chats keep my general choice")
    auto_translate_voice: bool | None = None
    april_enabled: bool | None = Field(None, description="Admins only: let members summon @April")


class EditIn(Model):
    body: str = Field(min_length=1, max_length=8000)


class VoteIn(Model):
    option: int = Field(ge=0, le=7)


class MembersIn(Model):
    user_ids: list[uuid.UUID] = Field(min_length=1, max_length=50)


async def online(db: DB, ids) -> set[uuid.UUID]:
    ids = list(ids)
    if not ids:
        return set()
    flags = await redis_client().mget([f"presence:{i}" for i in ids])
    shown = set(await db.scalars(select(PrivacySettings.user_id).where(PrivacySettings.user_id.in_(ids),
                                                                       PrivacySettings.show_presence)))
    return {i for i, f in zip(ids, flags, strict=True) if f and i in shown}


async def present_conversations(db: DB, me: uuid.UUID, convs: list[Conversation]) -> list[ConversationView]:
    ids = [c.id for c in convs]
    members: dict[uuid.UUID, list[ConversationMember]] = {}
    for m in await db.scalars(select(ConversationMember).where(ConversationMember.conversation_id.in_(ids))):
        # In a direct chat keep showing the other person even if they left it.
        members.setdefault(m.conversation_id, []).append(m)
    everyone = {m.user_id for ms in members.values() for m in ms}
    cards = await user_cards(db, everyone, await kin_lookup(db, me))
    on = await online(db, everyone)
    last = {m.conversation_id: m for m in await db.scalars(select(Message).join(
        Conversation, (Conversation.id == Message.conversation_id) & (Conversation.last_seq == Message.seq)).where(
        Conversation.id.in_(ids), message_visible(me)))}
    said = await translations(db, me, [m.id for m in last.values()])
    text_on, voice_on = (await db.execute(select(UserProfile.auto_translate_text, UserProfile.auto_translate_voice)
                                          .where(UserProfile.user_id == me))).one()
    spoken = dict((await db.execute(select(UserProfile.user_id, UserProfile.communication_language).where(
        UserProfile.user_id.in_(everyone | {me})))).all())
    allowed = {r for c in await style_grants(db, me) for r in c.recipient_ids}
    direct = {m.user_id for c in convs if c.type == "DIRECT" for m in members[c.id]} - {me}
    can_share = set() if not direct or is_minor((await db.get(User, me)).birth_date) else await relatives(db, me, direct)
    asking = provider.enabled() and not await translation.answered(db, me)
    out = []
    for c in convs:
        mine = next(m for m in members[c.id] if m.user_id == me)
        active = [m for m in members[c.id] if (m.left_at is None or c.type == "DIRECT") and m.user_id in cards]
        other = next((m for m in active if m.user_id != me), None)
        unread = await db.scalar(select(func.count()).where(
            Message.conversation_id == c.id, Message.seq > max(mine.last_read_seq, mine.visible_from_seq),
            Message.sender_id.is_distinct_from(me), Message.deleted_at.is_(None)))
        lm = last.get(c.id)
        title = c.title or (cards[other.user_id].name if other else "Former member")
        out.append(ConversationView(
            id=c.id, type=c.type, title=title, family_id=c.family_network_id, my_role=mine.role,
            my_ai_consent=mine.ai_consent, my_call_consent=mine.call_consent, muted=mine.muted, april_enabled=c.april_enabled, unread=unread,
            my_style_shared=other.user_id in allowed if c.type == "DIRECT" and other and other.user_id in can_share | allowed
            else None,
            my_auto_translate_text=text_on if mine.auto_translate_text is None else mine.auto_translate_text,
            my_auto_translate_voice=voice_on if mine.auto_translate_voice is None else mine.auto_translate_voice,
            ask_translation=asking and any(m.left_at is None and spoken.get(m.user_id) != spoken[me] for m in active),
            last_message=_preview(lm, cards, me, said.get(lm.id)) if lm else None, last_message_at=c.last_message_at, last_seq=c.last_seq,
            members=[MemberView(user=cards[m.user_id], role=m.role, online=m.user_id in on, ai_consent=m.ai_consent,
                                call_consent=m.call_consent)
                     for m in active]))
    return out


def _preview(m: Message, cards, me, said: TranslationView | None = None) -> str:
    if m.deleted_at:
        text = "Message deleted"
    else:
        body = said.text if said else m.body
        text = {"MEDIA": body or "Photo or file", "VOICE": "Voice message", "POLL": "Poll: " + m.body,
                "REHEARSAL": "Rehearsal request",
                "CALL": m.body}.get(m.kind, body)
    who = "You" if m.sender_id == me else "April" if m.kind == "APRIL" else \
        cards[m.sender_id].name.split()[0] if m.sender_id in cards else None
    return (f"{who}: {text}" if who and m.kind not in ("SYSTEM", "CALL") else text)[:140]


async def translations(db: DB, me: uuid.UUID, ids) -> dict[uuid.UUID, TranslationView]:
    """What others wrote, in this reader's language, as long as each author still allows it."""
    rows = await db.execute(select(MessageTranslation, MediaAsset).join(
        Message, Message.id == MessageTranslation.message_id).join(
        UserProfile, (UserProfile.user_id == me) & (UserProfile.communication_language == MessageTranslation.language))
        .outerjoin(MediaAsset, (MediaAsset.id == MessageTranslation.media_id) & (
            (MessageTranslation.voice == "STOCK") | translation_allowed(voice=True)))
        .where(MessageTranslation.message_id.in_(ids), MessageTranslation.text != "", Message.sender_id != me,
               Message.deleted_at.is_(None), message_visible(me), translation_allowed(), translation.wanted()))
    return {t.message_id: TranslationView(
        language=t.language, source_language=t.source_language, text=t.text, transcript=t.transcript,
        audio=media_view(a) if a else None, copied_voice=bool(a) and t.voice == "CLONED") for t, a in rows}


async def present_messages(db: DB, me: uuid.UUID, conv: Conversation, rows: list[Message]) -> list[MessageView]:
    if not rows:
        return []
    ids = [m.id for m in rows]
    media: dict[uuid.UUID, list[MediaView]] = {}
    for mid, a in await db.execute(select(MessageAttachment.message_id, MediaAsset).join(
            MediaAsset, MediaAsset.id == MessageAttachment.media_id).where(MessageAttachment.message_id.in_(ids))
            .order_by(MessageAttachment.position)):
        media.setdefault(mid, []).append(media_view(a))
    replies = {m.id: m for m in await db.scalars(select(Message).where(
        Message.id.in_({m.reply_to_id for m in rows if m.reply_to_id}), message_visible(me)))}
    cards = await user_cards(db, {m.sender_id for m in rows} | {m.sender_id for m in replies.values()},
                             await kin_lookup(db, me))
    counts, mine = await reactions_for(db, me, "MESSAGE", ids)
    said, asked = await translations(db, me, ids), await rehearsal_voice.states(db, rows)
    votes: dict[uuid.UUID, list[PollVote]] = {}
    for v in await db.scalars(select(PollVote).where(PollVote.message_id.in_(ids))):
        votes.setdefault(v.message_id, []).append(v)
    others = (await db.execute(select(ConversationMember, PrivacySettings.read_receipts).join(
        PrivacySettings, PrivacySettings.user_id == ConversationMember.user_id).where(
        ConversationMember.conversation_id == conv.id, ConversationMember.user_id != me,
        ConversationMember.left_at.is_(None)))).all()
    i_share = await db.scalar(select(PrivacySettings.read_receipts).where(PrivacySettings.user_id == me))
    delivered = min((m.last_delivered_seq for m, _ in others), default=0)
    read = min((m.last_read_seq if shares and i_share else 0 for m, shares in others), default=0)

    def name(uid) -> str:
        return cards[uid].name if uid in cards else "April" if uid is None else "Former member"

    out = []
    for m in rows:
        gone = m.deleted_at is not None
        r = replies.get(m.reply_to_id)
        poll = None
        if m.kind == "POLL" and not gone:
            vs = votes.get(m.id, [])
            poll = PollView(question=m.body, options=m.data["options"],
                            votes=[sum(v.option == i for v in vs) for i in range(len(m.data["options"]))],
                            my_vote=next((v.option for v in vs if v.user_id == me), None))
        out.append(MessageView(
            id=m.id, conversation_id=m.conversation_id, seq=m.seq, client_id=m.client_id if m.sender_id == me else None,
            kind=m.kind, sender=cards.get(m.sender_id), mine=m.sender_id == me, body="" if gone else m.body,
            data={} if gone else asked.get(m.id, m.data), media=[] if gone else media.get(m.id, []),
            translation=said.get(m.id),
            reply_to=ReplyPreview(id=r.id, sender_name=name(r.sender_id),
                                  body="Message deleted" if r.deleted_at else r.body[:120]) if r else None,
            poll=poll, reactions=counts.get(m.id, []), my_reaction=mine.get(m.id),
            status=None if m.sender_id != me else "read" if m.seq <= read else
            "delivered" if m.seq <= delivered else "sent",
            pinned=m.pinned_at is not None, edited=m.edited_at is not None, deleted=gone, created_at=m.created_at))
    return out


@router.get("/conversations", response_model=list[ConversationView])
async def list_conversations(me: Me, db: DB):
    convs = list(await db.scalars(select(Conversation).join(
        ConversationMember, ConversationMember.conversation_id == Conversation.id).where(
        ConversationMember.user_id == me.id, ConversationMember.left_at.is_(None))
        .order_by(Conversation.last_message_at.desc().nulls_last())))
    return await present_conversations(db, me.id, convs)


@router.post("/conversations/direct", response_model=ConversationView)
async def open_direct(body: DirectIn, me: Me, db: DB):
    if body.user_id == me.id:
        raise invalid("Choose someone else to message")
    # Being related across networks isn't enough: a shared family or a friendship is what allows contact.
    if not await can_contact(db, me.id, body.user_id):
        raise not_found("Person")
    conv = await direct_conversation(db, me.id, body.user_id)
    await db.commit()
    return (await present_conversations(db, me.id, [conv]))[0]


@router.post("/conversations/groups", response_model=ConversationView, status_code=201)
async def create_group(body: GroupIn, me: Me, db: DB):
    await require_family(db, me.id, body.family_id)
    wanted = set(body.member_ids) - {me.id}
    await _all_in_family(db, body.family_id, wanted)
    conv = Conversation(id=uuid.uuid4(), type="GROUP", title=body.title.strip(), family_network_id=body.family_id,
                        created_by=me.id)
    db.add(conv)
    await db.flush()
    db.add(ConversationMember(conversation_id=conv.id, user_id=me.id, role="ADMIN"))
    db.add_all([ConversationMember(conversation_id=conv.id, user_id=u) for u in wanted])
    await db.commit()
    await publish([me.id, *wanted], "conversations.changed", {})
    return (await present_conversations(db, me.id, [conv]))[0]


async def _all_in_family(db: DB, family_id, ids: set[uuid.UUID]) -> None:
    ok = set(await db.scalars(select(FamilyMembership.user_id).where(
        FamilyMembership.family_network_id == family_id, FamilyMembership.status == "ACTIVE",
        FamilyMembership.user_id.in_(ids))))
    if ok != ids:
        raise invalid("Everyone in a group needs to be a member of this family")


@router.get("/conversations/{conversation_id}", response_model=ConversationView)
async def get_conversation(conversation_id: uuid.UUID, me: Me, db: DB):
    conv, _ = await require_member(db, me.id, conversation_id)
    return (await present_conversations(db, me.id, [conv]))[0]


async def is_admin(db: DB, me: uuid.UUID, conv: Conversation, member: ConversationMember) -> bool:
    if conv.type == "FAMILY":
        return (await require_family(db, me, conv.family_network_id)).role == "ADMIN"
    return conv.type == "DIRECT" or member.role == "ADMIN"


@router.patch("/conversations/{conversation_id}/settings", response_model=ConversationView)
async def settings(conversation_id: uuid.UUID, body: SettingsIn, me: Me, db: DB):
    conv, member = await require_member(db, me.id, conversation_id)
    if body.april_enabled is not None:
        if conv.type == "DIRECT":
            raise invalid("April can only be added to family and group chats")
        if not await is_admin(db, me.id, conv, member):
            raise forbidden("Only a group admin can add April")
        conv.april_enabled = body.april_enabled
    if body.muted is not None:
        member.muted = body.muted
    switched_on = False
    for key in ("auto_translate_text", "auto_translate_voice"):
        if (on := getattr(body, key)) is not None:
            setattr(member, key, on)
            if on:
                switched_on = True
                await translation.forget_requests(db, me.id, key == "auto_translate_voice", conv.id)
    if switched_on:
        await enqueue(db, "messages.translate_recent", {"user_id": me.id, "conversation_id": conv.id})
    if body.call_consent is not None and body.call_consent != member.call_consent:
        member.call_consent = body.call_consent
        audit(db, me.id, "conversation.call_consent", "conversation", conv.id, granted=body.call_consent)
    if body.style_shared is not None:
        other = next((u for u in await member_ids(db, conv.id) if u != me.id), None) if conv.type == "DIRECT" else None
        if not other:
            raise invalid("This can only be allowed in a chat between two people")
        if body.style_shared and is_minor((await db.get(User, me.id)).birth_date):
            raise forbidden("Personalised rehearsal isn't available for people under 18")
        if body.style_shared and not await relatives(db, me.id, {other}):
            raise forbidden("This can only be allowed for someone in one of your families")
        await share_style(db, me.id, other, body.style_shared)
    if body.ai_consent is not None and body.ai_consent != member.ai_consent:
        member.ai_consent = body.ai_consent
        audit(db, me.id, "conversation.ai_consent", "conversation", conv.id, granted=body.ai_consent)
        await enqueue(db, "conversation.reindex", {"conversation_id": conv.id, "user_id": me.id})
    await db.commit()
    await publish(await member_ids(db, conv.id), "conversations.changed", {"conversation_id": conv.id})
    return (await present_conversations(db, me.id, [conv]))[0]


@router.post("/conversations/{conversation_id}/members", response_model=Ok)
async def add_members(conversation_id: uuid.UUID, body: MembersIn, me: Me, db: DB):
    conv, member = await require_member(db, me.id, conversation_id)
    if conv.type != "GROUP" or not await is_admin(db, me.id, conv, member):
        raise forbidden("Only a group admin can add people")
    await _all_in_family(db, conv.family_network_id, set(body.user_ids))
    for u in body.user_ids:
        await db.execute(insert(ConversationMember).values(
            conversation_id=conv.id, user_id=u, visible_from_seq=conv.last_seq, last_read_seq=conv.last_seq)
            .on_conflict_do_update(index_elements=["conversation_id", "user_id"],
                                   set_={"left_at": None, "visible_from_seq": conv.last_seq}))
    await db.commit()
    await publish(await member_ids(db, conv.id), "conversations.changed", {})
    return Ok()


@router.delete("/conversations/{conversation_id}/members/{user_id}", response_model=Ok)
async def remove_member(conversation_id: uuid.UUID, user_id: uuid.UUID, me: Me, db: DB):
    conv, member = await require_member(db, me.id, conversation_id)
    if conv.type != "GROUP":
        raise invalid("Leave the family itself to leave this chat")
    if user_id != me.id and member.role != "ADMIN":
        raise forbidden("Only a group admin can remove people")
    before = await member_ids(db, conv.id)
    await db.execute(update(ConversationMember).where(
        ConversationMember.conversation_id == conv.id, ConversationMember.user_id == user_id)
        .values(left_at=now(), ai_consent=False, call_consent=False, role="MEMBER"))
    left = list(await db.scalars(select(ConversationMember).where(
        ConversationMember.conversation_id == conv.id, ConversationMember.left_at.is_(None))
        .order_by(ConversationMember.joined_at)))
    if left and not any(m.role == "ADMIN" for m in left):
        left[0].role = "ADMIN"
    await db.commit()
    await publish(before, "conversations.changed", {})
    return Ok()


# ---------------------------------------------------------------- messages
@router.get("/conversations/{conversation_id}/messages", response_model=MessagePage)
async def messages(conversation_id: uuid.UUID, me: Me, db: DB, before_seq: int | None = None,
                   after_seq: int | None = Query(None, description="Catch up after a dropped connection"),
                   limit: int = Query(50, ge=1, le=200)):
    conv, _ = await require_member(db, me.id, conversation_id)
    q = select(Message).where(Message.conversation_id == conv.id, message_visible(me.id))
    if after_seq is not None:
        q = q.where(Message.seq > after_seq).order_by(Message.seq)
    else:
        q = q.order_by(Message.seq.desc())
        if before_seq is not None:
            q = q.where(Message.seq < before_seq)
    rows = list(await db.scalars(q.limit(limit + 1)))
    more, rows = len(rows) > limit, sorted(rows[:limit], key=lambda m: m.seq)
    return MessagePage(items=await present_messages(db, me.id, conv, rows), has_more=more)


@router.get("/conversations/{conversation_id}/search", response_model=list[MessageView])
async def search(conversation_id: uuid.UUID, me: Me, db: DB, q: str = Query(min_length=2, max_length=80)):
    conv, _ = await require_member(db, me.id, conversation_id)
    rows = list(await db.scalars(select(Message).where(
        Message.conversation_id == conv.id, message_visible(me.id), Message.deleted_at.is_(None),
        Message.body.icontains(q, autoescape=True)).order_by(Message.seq.desc()).limit(50)))
    return await present_messages(db, me.id, conv, rows)


@router.get("/conversations/{conversation_id}/pinned", response_model=list[MessageView])
async def pinned(conversation_id: uuid.UUID, me: Me, db: DB):
    conv, _ = await require_member(db, me.id, conversation_id)
    rows = list(await db.scalars(select(Message).where(
        Message.conversation_id == conv.id, message_visible(me.id), Message.pinned_at.is_not(None),
        Message.deleted_at.is_(None)).order_by(Message.pinned_at.desc())))
    return await present_messages(db, me.id, conv, rows)


@router.get("/conversations/{conversation_id}/media", response_model=list[MediaView])
async def shared_media(conversation_id: uuid.UUID, me: Me, db: DB):
    await require_member(db, me.id, conversation_id)
    return [media_view(m) for m in await db.scalars(select(MediaAsset).join(
        MessageAttachment, MessageAttachment.media_id == MediaAsset.id).join(
        Message, Message.id == MessageAttachment.message_id).where(
        Message.conversation_id == conversation_id, message_visible(me.id), Message.deleted_at.is_(None))
        .order_by(Message.seq.desc()).limit(100))]


@router.post("/conversations/{conversation_id}/messages", response_model=MessageView, status_code=201)
async def send(conversation_id: uuid.UUID, body: MessageIn, me: Me, db: DB):
    conv, _ = await require_member(db, me.id, conversation_id)
    kind = "POLL" if body.poll else "VOICE" if body.voice else "MEDIA" if body.media_ids else "TEXT"
    msg = await post_message(db, conv, me.id, body.poll.question if body.poll else body.body.strip(), kind=kind,
                             data={"options": body.poll.options} if body.poll else {}, media_ids=body.media_ids,
                             reply_to=body.reply_to_id, client_id=body.client_id)
    return (await present_messages(db, me.id, conv, [msg]))[0]


@router.post("/conversations/{conversation_id}/read", response_model=Ok)
async def mark_read(conversation_id: uuid.UUID, me: Me, db: DB, seq: int = Query(ge=0)):
    conv, _ = await require_member(db, me.id, conversation_id)
    await advance(db, me.id, conv, seq, read=True)
    return Ok()


async def advance(db: DB, user_id: uuid.UUID, conv: Conversation, seq: int, read: bool) -> None:
    seq = min(seq, conv.last_seq)
    values = {"last_delivered_seq": func.greatest(ConversationMember.last_delivered_seq, seq)}
    if read:
        values["last_read_seq"] = func.greatest(ConversationMember.last_read_seq, seq)
    await db.execute(update(ConversationMember).where(
        ConversationMember.conversation_id == conv.id, ConversationMember.user_id == user_id).values(**values))
    await db.commit()
    shares = await db.scalar(select(PrivacySettings.read_receipts).where(PrivacySettings.user_id == user_id))
    if not read or shares:
        await publish(await member_ids(db, conv.id), "receipt",
                      {"conversation_id": conv.id, "user_id": user_id, "seq": seq, "read": read})


async def _message(db: DB, me: uuid.UUID, message_id: uuid.UUID) -> tuple[Message, Conversation, ConversationMember]:
    m = await db.scalar(select(Message).where(Message.id == message_id, message_visible(me),
                                              Message.deleted_at.is_(None)))
    if not m:
        raise not_found("Message")
    conv, member = await require_member(db, me, m.conversation_id)
    return m, conv, member


async def _changed(db: DB, m: Message) -> None:
    await db.commit()
    await publish(await member_ids(db, m.conversation_id), "message.changed",
                  {"conversation_id": m.conversation_id, "message_id": m.id, "seq": m.seq})


@router.patch("/messages/{message_id}", response_model=MessageView)
async def edit(message_id: uuid.UUID, body: EditIn, me: Me, db: DB):
    m, conv, _ = await _message(db, me.id, message_id)
    if m.sender_id != me.id or m.kind not in ("TEXT", "MEDIA"):
        raise forbidden("You can only edit your own messages")
    m.body, m.edited_at = body.body.strip(), now()
    await enqueue(db, "index", {"type": "MESSAGE", "id": m.id})
    await translation.drop(db, MessageTranslation.message_id == m.id)  # only voice messages have audio, and they can't be edited
    await translation.queue(db, m)
    await _changed(db, m)
    return (await present_messages(db, me.id, conv, [m]))[0]


@router.post("/messages/{message_id}/translate", response_model=MessageView)
async def translate(message_id: uuid.UUID, me: Me, db: DB):
    """Translates one message for the person asking, whether or not they have messages translated by themselves."""
    m, conv, _ = await _message(db, me.id, message_id)
    cid = conv.id
    await translation.translate_now(db, m, me.id)
    m = await db.get(Message, message_id, populate_existing=True)
    return (await present_messages(db, me.id, await db.get(Conversation, cid), [m]))[0]


@router.delete("/messages/{message_id}", response_model=Ok)
async def delete_message(message_id: uuid.UUID, me: Me, db: DB):
    m, conv, member = await _message(db, me.id, message_id)
    if m.sender_id != me.id and (conv.type == "DIRECT" or not await is_admin(db, me.id, conv, member)):
        raise forbidden("You can only delete your own messages")
    m.deleted_at, m.body, m.data = now(), "", {}
    await enqueue(db, "purge", {"type": "MESSAGE", "id": m.id})
    if m.kind == "REHEARSAL":
        await rehearsal_voice.withdraw(db, m.id, me.id)
    await _changed(db, m)
    return Ok()


@router.put("/messages/{message_id}/reaction", response_model=Ok)
async def react(message_id: uuid.UUID, body: ReactionIn, me: Me, db: DB):
    m, *_ = await _message(db, me.id, message_id)
    await set_reaction(db, me.id, "MESSAGE", message_id, body.emoji)
    await _changed(db, m)
    return Ok()


@router.put("/messages/{message_id}/pinned", response_model=Ok)
async def pin(message_id: uuid.UUID, me: Me, db: DB, pinned: bool = True):
    m, *_ = await _message(db, me.id, message_id)
    m.pinned_at = now() if pinned else None
    await _changed(db, m)
    return Ok()


@router.put("/messages/{message_id}/vote", response_model=Ok)
async def vote(message_id: uuid.UUID, body: VoteIn, me: Me, db: DB):
    m, *_ = await _message(db, me.id, message_id)
    if m.kind != "POLL" or body.option >= len(m.data["options"]):
        raise invalid("That isn't an option in this poll")
    await db.execute(insert(PollVote).values(message_id=m.id, user_id=me.id, option=body.option)
                     .on_conflict_do_update(index_elements=["message_id", "user_id"], set_={"option": body.option}))
    await _changed(db, m)
    return Ok()


