"""Message writes. Persist and commit first, broadcast second, so a delivered event always has a stored message."""
import re
import time
import uuid
from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from .authz import can_contact, member_ids
from .errors import forbidden, invalid, not_found
from .infra import enqueue, publish
from .models import Conversation, ConversationMember, MediaAsset, Message, MessageAttachment, UserProfile
from .observability import MESSAGE_LATENCY
from .security import now

APRIL_MENTION = re.compile(r"(^|\s)@april\b", re.I)


async def find_by_client_id(db: AsyncSession, sender: uuid.UUID, client_id: str) -> Message | None:
    return await db.scalar(select(Message).where(Message.sender_id == sender, Message.client_id == client_id))


async def post_message(db: AsyncSession, conv: Conversation, sender: uuid.UUID | None, body: str, *,
                       kind: str = "TEXT", data: dict | None = None, media_ids: list[uuid.UUID] | None = None,
                       reply_to: uuid.UUID | None = None, client_id: str | None = None,
                       message_id: uuid.UUID | None = None) -> Message:
    from . import translation
    from .april import reconnect
    started = time.perf_counter()
    if sender and conv.type == "DIRECT" and kind != "CALL":  # a call that already happened is still written down
        for other in await member_ids(db, conv.id):
            if other != sender and not await can_contact(db, sender, other):
                raise forbidden("You can't message this person. You need to be in a family together, or friends.")
    if sender and client_id and (existing := await find_by_client_id(db, sender, client_id)):
        if existing.conversation_id != conv.id:
            raise invalid("That message id was already used")
        return existing  # retry after a lost response
    if reply_to:
        r = await db.get(Message, reply_to)
        if not r or r.conversation_id != conv.id:
            raise not_found("Message")
    if media_ids:
        ready = list(await db.scalars(select(MediaAsset.id).where(
            MediaAsset.id.in_(media_ids), MediaAsset.owner_id == sender,
            MediaAsset.status.in_(["READY", "PROCESSING"]))))
        if len(ready) != len(set(media_ids)):
            raise invalid("One of the files hasn't finished uploading")
    # The row lock taken here gives each conversation a gap-free order.
    try:
        async with db.begin_nested():
            seq = await db.scalar(update(Conversation).where(Conversation.id == conv.id).values(
                last_seq=Conversation.last_seq + 1, last_message_at=now()).returning(Conversation.last_seq)
                .execution_options(synchronize_session=False))
            msg = Message(id=message_id or uuid.uuid4(), conversation_id=conv.id, seq=seq, sender_id=sender, kind=kind, body=body,
                          data=data or {}, reply_to_id=reply_to, client_id=client_id, created_at=now())
            db.add(msg)
    except IntegrityError:  # the same client id raced in from a second connection
        if sender and client_id and (existing := await find_by_client_id(db, sender, client_id)):
            return existing
        raise
    db.add_all([MessageAttachment(message_id=msg.id, media_id=m, position=i) for i, m in enumerate(media_ids or [])])
    members = list(await db.scalars(select(ConversationMember).where(
        ConversationMember.conversation_id == conv.id, ConversationMember.left_at.is_(None))))
    for m in members:
        if m.user_id == sender:
            m.last_read_seq = m.last_delivered_seq = seq
    written = kind in ("TEXT", "MEDIA", "VOICE", "EVENT", "POLL")
    if written:
        await enqueue(db, "index", {"type": "MESSAGE", "id": msg.id})
    if written or kind == "REHEARSAL":
        name = await db.scalar(select(UserProfile.display_name).where(UserProfile.user_id == sender))
        await enqueue(db, "push.message", {
            "user_ids": [m.user_id for m in members if m.user_id != sender and not m.muted],
            "title": name if conv.type == "DIRECT" else f"{name} · {conv.title}", "conversation_id": conv.id,
            "seq": seq}, at=now() + timedelta(seconds=2))
    if written:
        await translation.queue(db, msg)
        if conv.type != "DIRECT" and conv.april_enabled and sender and APRIL_MENTION.search(body):
            await enqueue(db, "april.group", {"message_id": msg.id})
        if sender and kind == "TEXT" and await reconnect.wants_look(db, conv.id):
            await enqueue(db, "chat.settled", {"conversation_id": conv.id}, at=now() + reconnect.QUIET)
    await db.commit()
    await publish([m.user_id for m in members], "message.new", {"conversation_id": conv.id, "message_id": msg.id,
                                                               "seq": seq, "sender_id": sender, "client_id": client_id})
    MESSAGE_LATENCY.observe(time.perf_counter() - started)
    return msg


def direct_key(a: uuid.UUID, b: uuid.UUID) -> str:
    return ":".join(sorted((str(a), str(b))))


async def direct_conversation(db: AsyncSession, a: uuid.UUID, b: uuid.UUID) -> Conversation:
    key = direct_key(a, b)
    conv = await db.scalar(select(Conversation).where(Conversation.direct_key == key))
    if conv:
        await db.execute(update(ConversationMember).where(
            ConversationMember.conversation_id == conv.id, ConversationMember.user_id == a).values(left_at=None))
        return conv
    conv = Conversation(id=uuid.uuid4(), type="DIRECT", direct_key=key, created_by=a)
    db.add(conv)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        return await db.scalar(select(Conversation).where(Conversation.direct_key == key))
    db.add_all([ConversationMember(conversation_id=conv.id, user_id=u) for u in (a, b)])
    await db.flush()
    return conv


