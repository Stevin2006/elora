"""Chat messages in each reader's own language.

Text is translated and voice messages are spoken again. The author decides both: CHAT_TRANSLATION lets the words be
processed, VOICE_TRANSLATION lets the result be spoken in a copy of the author's voice. That copy is made from the sentence
they read aloud to allow it (routers/translation_voice), and it can only say what the author just said. Without the second
permission a stock voice reads the translation. The first is asked for once, in a chat with someone who uses another language. April's own access to a chat is a separate choice and isn't touched here.
"""
import asyncio
import logging
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import ColumnElement, case, delete, exists, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from . import storage
from .april import provider
from .authz import member_ids
from .consent import active, revoke
from .errors import ApiError, conflict, forbidden, unavailable
from .infra import audit, enqueue, publish
from .models import (
    ConsentRecord,
    ConversationMember,
    MediaAsset,
    Message,
    MessageAttachment,
    MessageTranslation,
    TranslationRequest,
    User,
    UserProfile,
)
from .security import decrypt, is_minor, now

log = logging.getLogger("elora.translation")
KINDS = ("TEXT", "MEDIA", "VOICE")
RECENT_CHATS, RECENT_MESSAGES = 10, 20
CATCH_UP_GAP = timedelta(seconds=2)  # older messages wait their turn, so a new one is never stuck behind them


async def allow(db: AsyncSession, me: uuid.UUID, on: bool) -> bool:
    """My permission to translate what I write and say, in all my chats. True if it was just given. A no is remembered, so
    the chat asks only once. The author's voice can't outlast it."""
    have = await active(db, me, "CHAT_TRANSLATION")
    if on:
        if have:
            return False
        db.add(ConsentRecord(subject_id=me, scope="CHAT_TRANSLATION", purposes=["CHAT_TRANSLATION"], status="ACTIVE"))
        audit(db, me, "consent.grant", "consent", scope="CHAT_TRANSLATION")
        return True
    if have:
        await revoke(db, have, me)
        if voice := await active(db, me, "VOICE_TRANSLATION"):
            await revoke(db, voice, me)
    elif not await answered(db, me):
        db.add(ConsentRecord(subject_id=me, scope="CHAT_TRANSLATION", purposes=["CHAT_TRANSLATION"], status="REJECTED",
                             revoked_at=now()))
    return False


async def answered(db: AsyncSession, me: uuid.UUID) -> bool:
    return bool(await db.scalar(select(exists().where(ConsentRecord.subject_id == me,
                                                      ConsentRecord.scope == "CHAT_TRANSLATION"))))


def wanted() -> ColumnElement[bool]:
    """The reader (UserProfile) has this Message translated: by themselves, or because they asked for this one.
    What they chose for this chat comes before their general choice."""
    here = aliased(ConversationMember)

    def chosen(column: str) -> ColumnElement[bool]:
        return func.coalesce(select(getattr(here, column)).where(
            here.conversation_id == Message.conversation_id, here.user_id == UserProfile.user_id)
            .correlate(Message, UserProfile).scalar_subquery(), getattr(UserProfile, column))
    return or_(case((Message.kind == "VOICE", chosen("auto_translate_voice")), else_=chosen("auto_translate_text")),
               exists().where(TranslationRequest.message_id == Message.id,
                              TranslationRequest.user_id == UserProfile.user_id))


async def forget_requests(db: AsyncSession, user_id: uuid.UUID, voice: bool, conversation_id: uuid.UUID | None = None) -> None:
    """Switching automatic translation on makes single requests pointless; switching it off again starts afresh."""
    await db.execute(delete(TranslationRequest).where(
        TranslationRequest.user_id == user_id, TranslationRequest.message_id == Message.id,
        (Message.kind == "VOICE") if voice else (Message.kind != "VOICE"),
        *([Message.conversation_id == conversation_id] if conversation_id else [])))


async def readers(db: AsyncSession, m: Message) -> set[str]:
    """Languages of the people this message was sent to, leaving out those who want to be asked first."""
    return set(await db.scalars(select(UserProfile.communication_language).join(
        ConversationMember, ConversationMember.user_id == UserProfile.user_id).join(
        Message, Message.id == m.id).where(wanted(),
        ConversationMember.conversation_id == m.conversation_id, ConversationMember.user_id != m.sender_id,
        ConversationMember.left_at.is_(None), ConversationMember.visible_from_seq < m.seq)))


async def queue(db: AsyncSession, m: Message, at: datetime | None = None) -> bool:
    if m.sender_id and m.kind in KINDS and (m.body.strip() or m.kind == "VOICE") and provider.enabled() \
            and await active(db, m.sender_id, "CHAT_TRANSLATION"):
        await enqueue(db, "message.translate", {"message_id": m.id}, at=at)
        return True
    return False


async def drop(db: AsyncSession, *where) -> list[str]:
    """Deletes translations and their audio rows. Returns the audio files, to be deleted after the commit."""
    media = [i for i in await db.scalars(select(MessageTranslation.media_id).where(*where)) if i]
    await db.execute(delete(MessageTranslation).where(*where))
    keys = list(await db.scalars(select(MediaAsset.object_key).where(MediaAsset.id.in_(media))))
    await db.execute(delete(MediaAsset).where(MediaAsset.id.in_(media)))
    return keys


def by(author: uuid.UUID):
    return MessageTranslation.message_id.in_(select(Message.id).where(Message.sender_id == author))


async def translate_message(db: AsyncSession, p: dict) -> None:
    m = await db.get(Message, uuid.UUID(p["message_id"]))
    if not m or m.deleted_at or not m.sender_id or m.kind not in KINDS or not provider.enabled() \
            or not await active(db, m.sender_id, "CHAT_TRANSLATION"):
        return
    have = set(await db.scalars(select(MessageTranslation.language).where(MessageTranslation.message_id == m.id)))
    missing = sorted(await readers(db, m) - have)
    if not missing:
        return
    try:
        await provider.spend(m.sender_id, "translate")
    except ApiError:
        return  # over today's limit: the original is still there to read
    await _make(db, m, missing)


async def translate_now(db: AsyncSession, m: Message, me: uuid.UUID) -> None:
    """One message, because its reader asked. The author's permission still decides, and the reader's limit is used."""
    if m.sender_id in (None, me) or m.kind not in KINDS or not (m.body.strip() or m.kind == "VOICE"):
        raise conflict("There is nothing to translate in this message.", "nothing_to_translate")
    if not await active(db, m.sender_id, "CHAT_TRANSLATION"):
        raise forbidden("The person who sent this hasn't allowed their messages to be translated. They can turn on "
                        "“Translate what I write and say” in the details of any chat.")
    mid = m.id
    language = await db.scalar(select(UserProfile.communication_language).where(UserProfile.user_id == me))
    done = select(MessageTranslation.text).where(MessageTranslation.message_id == mid,
                                                 MessageTranslation.language == language)
    text = await db.scalar(done)
    if text is None:
        provider.require()
        await provider.spend(me, "translate")
        await _make(db, m, [language])
        text = await db.scalar(done)
    if text is None:
        raise unavailable("This message couldn't be translated. Please try again later.", "translation_failed")
    if not text:
        raise conflict(f"This message is already in {provider.SPOKEN[language]}.", "already_in_language")
    await db.execute(insert(TranslationRequest).values(message_id=mid, user_id=me).on_conflict_do_nothing())
    await db.commit()


async def _make(db: AsyncSession, m: Message, missing: list[str]) -> None:
    from .jobs import transcribe_long
    # Copied now, because a commit or rollback below empties the loaded row.
    mid, chat, seq, body, sender, spoken = m.id, m.conversation_id, m.seq, m.body, m.sender_id, m.kind == "VOICE"
    raw, source, transcript = None, None, ""
    if spoken:
        clip = await db.scalar(select(MediaAsset).join(MessageAttachment, MessageAttachment.media_id == MediaAsset.id)
                               .where(MessageAttachment.message_id == mid, MediaAsset.kind == "AUDIO").limit(1))
        if not clip:
            return
        raw = await storage.read(clip.object_key)
        try:
            parts, source = await transcribe_long(raw)
        except ValueError:
            return
        transcript = " ".join(t for *_, t in parts)
        if not transcript:
            return
    for language in missing:
        got = await provider.translate_chat(transcript or body, language, source)
        text, found = got or ("", source or language)
        audio = voice = None
        if text and raw:
            audio, voice = await _say(db, sender, raw, text, language)
        await _keep(db, mid, body, MessageTranslation(
            id=uuid.uuid4(), message_id=mid, language=language, source_language=found, transcript=transcript, text=text,
            voice=voice), audio, sender)
    await publish(await member_ids(db, chat), "message.changed", {"conversation_id": chat, "message_id": mid, "seq": seq})


async def may_copy_voice(db: AsyncSession, author: uuid.UUID) -> bool:
    birth = await db.scalar(select(User.birth_date).where(User.id == author))
    return provider.cloner() is not None and not is_minor(birth) \
        and await active(db, author, "VOICE_TRANSLATION") is not None


async def _voice_of(db: AsyncSession, author: uuid.UUID, raw: bytes) -> bytes | None:
    """The sentence they read to allow this. People who allowed it before there was one: this voice message."""
    from .jobs import voice_sample
    if not await may_copy_voice(db, author):
        return None
    grant = await active(db, author, "VOICE_TRANSLATION")
    if grant and grant.artifact_key:
        return decrypt(await storage.read(grant.artifact_key))
    return await asyncio.to_thread(voice_sample, raw)


async def _say(db: AsyncSession, author: uuid.UUID, raw: bytes, text: str, language: str) -> tuple[bytes, str]:
    if sample := await _voice_of(db, author, raw):
        audit(db, author, "voice.translate", "user", author, characters=len(text), language=language)
        try:
            return b"".join([await provider.cloner().speak_like(sample, part, language)
                             for part in provider.split_text(text, 900)]), "CLONED"
        except ApiError as exc:
            log.warning("voice copy failed, using a stock voice", extra={"fields": {"code": exc.code}})
    return b"".join([c for part in provider.split_text(text, 2000)
                     async for c in provider.speak_stream(part, language, codec="mp3")]), "STOCK"


async def _keep(db: AsyncSession, message_id: uuid.UUID, body: str, row: MessageTranslation, audio: bytes | None,
                author: uuid.UUID) -> None:
    """Stores a result unless the message or the permission changed while it was being made."""
    key = f"media/{uuid.uuid4().hex}" if audio else None
    if key:
        await storage.write(key, audio, "audio/mpeg")
    try:
        now_ = await db.scalar(select(Message).where(Message.id == message_id).with_for_update()
                               .execution_options(populate_existing=True))
        ok = now_ and not now_.deleted_at and now_.body == body and await active(db, author, "CHAT_TRANSLATION") \
            and (row.voice != "CLONED" or await may_copy_voice(db, author))
        if ok:
            if key:
                row.media_id = uuid.uuid4()
                db.add(MediaAsset(id=row.media_id, owner_id=author, object_key=key, kind="AUDIO", status="READY",
                                  content_type="audio/mpeg", file_name="", size_bytes=len(audio)))
                await db.flush()
                await enqueue(db, "media.process", {"media_id": row.media_id})  # works out how long it is
            values = {c.key: getattr(row, c.key) for c in MessageTranslation.__table__.columns if c.key != "created_at"}
            done = await db.scalar(insert(MessageTranslation).values(values).on_conflict_do_nothing(
                index_elements=["message_id", "language"]).returning(MessageTranslation.id))
            if done:
                key = None
                await db.commit()
                return
        await db.rollback()
    finally:
        await storage.delete(key)


async def translate_recent(db: AsyncSession, p: dict) -> None:
    """After someone picks a language or gives permission, the latest messages in their chats catch up; only one chat if it was
    switched on there."""
    uid = uuid.UUID(p["user_id"])
    from .models import Conversation
    one = [Conversation.id == uuid.UUID(p["conversation_id"])] if p.get("conversation_id") else []
    chats = list(await db.scalars(select(Conversation.id).join(
        ConversationMember, ConversationMember.conversation_id == Conversation.id).where(
        ConversationMember.user_id == uid, ConversationMember.left_at.is_(None), Conversation.last_seq > 0, *one)
        .order_by(Conversation.last_message_at.desc().nulls_last()).limit(RECENT_CHATS)))
    at = datetime.now(UTC)
    for cid in chats:
        for m in list(await db.scalars(select(Message).where(
                Message.conversation_id == cid, Message.deleted_at.is_(None), Message.kind.in_(KINDS))
                .order_by(Message.seq.desc()).limit(RECENT_MESSAGES))):
            if await queue(db, m, at):
                at += CATCH_UP_GAP
