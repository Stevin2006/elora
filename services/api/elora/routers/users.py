import uuid
from datetime import date, datetime, timedelta
from typing import Literal
from zoneinfo import available_timezones

from fastapi import APIRouter
from pydantic import Field, field_validator
from sqlalchemy import delete, inspect, or_, select, update
from sqlalchemy.exc import IntegrityError

from .. import translation
from ..april import briefing, provider
from ..authz import can_contact, friend_pair
from ..config import get_settings
from ..consent import active, revoke
from ..deps import DB, Me, OwnAccount
from ..errors import ApiError, conflict, forbidden, invalid, not_found
from ..infra import audit, enqueue, publish
from ..models import (
    AprilMessage,
    AprilSession,
    AuthSession,
    CallParticipant,
    Comment,
    ConsentRecord,
    Conversation,
    ConversationMember,
    FamilyMembership,
    FamilyRequest,
    Friendship,
    MediaAsset,
    Memory,
    Message,
    MessageTranslation,
    Person,
    Post,
    PrivacySettings,
    Reminder,
    Report,
    Story,
    User,
    UserBlock,
    UserDevice,
    UserProfile,
)
from ..security import is_minor, now, verify_password
from ..storage import presign_get
from ..usernames import Username
from ..views import Model, Ok, SpokenLanguage, UserCard, kin_lookup, user_cards

router = APIRouter(tags=["users"])
Language = Literal["en-IN", "ta-IN", "ml-IN", "hi-IN"]


class MeView(Model):
    id: uuid.UUID
    person_id: uuid.UUID | None
    email: str | None
    phone: str | None
    display_name: str
    username: str
    bio: str
    gender: str
    birth_date: date | None
    avatar_url: str | None
    preferred_language: Language = Field(description="Menus and buttons")
    communication_language: SpokenLanguage = Field(description="April, and what chats are translated into")
    second_language: SpokenLanguage | None = Field(description="April Voice understands and speaks this one too")
    languages_chosen: bool
    time_zone: str
    onboarded: bool
    is_minor: bool
    demo_until: datetime | None = Field(description="Set while trying the invented family: when this copy is deleted")


class ProfilePatch(Model):
    display_name: str | None = Field(None, min_length=1, max_length=80)
    username: Username | None = None
    bio: str | None = Field(None, max_length=300)
    gender: Literal["MALE", "FEMALE", "OTHER", "UNSPECIFIED"] | None = None
    avatar_media_id: uuid.UUID | None = None
    preferred_language: Language | None = None
    communication_language: SpokenLanguage | None = None
    time_zone: str | None = None
    onboarded: bool | None = None

    @field_validator("time_zone")
    @classmethod
    def _tz(cls, v):
        if v is not None and v not in available_timezones():
            raise ValueError("Unknown time zone")
        return v


class LanguagesIn(Model):
    preferred_language: Language
    communication_language: SpokenLanguage
    # Left as they are when missing. The chat and /users/me/translation-voice ask for the first two; older apps send them.
    translate_messages: bool | None = Field(None, description="My messages may be translated for relatives who use another language")
    translate_voice: bool | None = Field(None, description="Translated voice messages may use an AI copy of my voice. Can only be "
                                         "switched off here: switching it on takes a recording")
    second_language: SpokenLanguage | None = Field(None, description="A second language for talking with April. Null for none")
    auto_translate_text: bool | None = Field(None, description="Translate what others write to me without my asking")
    auto_translate_voice: bool | None = Field(None, description="Translate others' voice messages without my asking")


class LanguagesView(LanguagesIn):
    translate_messages: bool
    translate_voice: bool
    auto_translate_text: bool
    auto_translate_voice: bool
    available: bool = Field(description="This server can translate")
    voice_available: bool = Field(description="This person may switch on translate_voice")


class PrivacyView(Model):
    discoverable: bool
    findable: bool = Field(description="People who aren't relatives can find me by my username. Always off under 18")
    show_presence: bool
    read_receipts: bool
    ai_use_posts: bool
    emotion_adaptation: bool
    conflict_checkins: bool
    reminders_enabled: bool
    max_nudges_per_day: int = Field(ge=0, le=20)
    quiet_start: int = Field(ge=0, le=23)
    quiet_end: int = Field(ge=0, le=23)


class PrivacyIn(PrivacyView):
    findable: bool | None = Field(None, description="Left as it is when missing")


class DeviceIn(Model):
    platform: Literal["android", "web"]
    push_token: str = Field(min_length=10, max_length=400)


class ReportIn(Model):
    target_type: Literal["USER", "POST", "COMMENT", "MESSAGE", "STORY"]
    target_id: uuid.UUID
    reason: str = Field(min_length=3, max_length=500)


class DeleteAccount(Model):
    password: str = Field(max_length=128)


async def me_view(db: DB, user_id: uuid.UUID) -> MeView:
    u, p, person, media = (await db.execute(
        select(User, UserProfile, Person, MediaAsset).join(UserProfile, UserProfile.user_id == User.id)
        .outerjoin(Person, Person.user_id == User.id)
        .outerjoin(MediaAsset, MediaAsset.id == UserProfile.avatar_media_id).where(User.id == user_id))).one()
    return MeView(id=u.id, person_id=person.id if person else None, email=u.email, phone=u.phone,
                  display_name=p.display_name, username=p.username, bio=p.bio, gender=person.gender if person else "UNSPECIFIED",
                  birth_date=u.birth_date, avatar_url=presign_get(media.thumb_key or media.object_key) if media else None,
                  preferred_language=p.preferred_language, communication_language=p.communication_language,
                  second_language=p.second_language, languages_chosen=p.languages_chosen, time_zone=p.time_zone, onboarded=p.onboarded,
                  is_minor=is_minor(u.birth_date),
                  demo_until=u.created_at + timedelta(hours=get_settings().demo_hours) if u.demo_id else None)


@router.get("/users/me", response_model=MeView)
async def get_me(me: Me, db: DB):
    return await me_view(db, me.id)


@router.patch("/users/me", response_model=MeView)
async def patch_me(body: ProfilePatch, me: Me, db: DB):
    data = body.model_dump(exclude_unset=True, exclude_none=True)
    if "avatar_media_id" in data and not await db.scalar(select(MediaAsset.id).where(
            MediaAsset.id == data["avatar_media_id"], MediaAsset.owner_id == me.id, MediaAsset.kind == "IMAGE",
            MediaAsset.status == "READY")):
        raise invalid("Choose a photo that has finished uploading")
    person = await db.scalar(select(Person).where(Person.user_id == me.id))
    if gender := data.pop("gender", None):
        person.gender = gender
        await enqueue(db, "graph.sync", {"kind": "person", "id": person.id})
    if "display_name" in data:
        person.display_name = data["display_name"]
    if "username" in data and await db.scalar(select(UserProfile.user_id).where(
            UserProfile.username == data["username"], UserProfile.user_id != me.id)):
        raise conflict("Someone already uses that username. Try another.", "username_taken")
    if data:
        try:
            await db.execute(update(UserProfile).where(UserProfile.user_id == me.id).values(**data))
        except IntegrityError as exc:  # taken a moment ago
            raise conflict("Someone already uses that username. Try another.", "username_taken") from exc
    if "communication_language" in data:
        await db.execute(update(UserProfile).where(UserProfile.user_id == me.id, UserProfile.second_language ==
                                                   data["communication_language"]).values(second_language=None))
        await enqueue(db, "messages.translate_recent", {"user_id": me.id})
    await db.commit()
    if "preferred_language" in data or "communication_language" in data:
        await briefing.touch(me.id)
    return await me_view(db, me.id)


class TranslateIn(Model):
    allow: bool


@router.put("/users/me/translate-messages", response_model=Ok)
async def translate_messages(body: TranslateIn, me: Me, db: DB):
    """My answer when a chat asks whether what I write may be translated. It covers all my chats, and a no is remembered."""
    await db.execute(select(User.id).where(User.id == me.id).with_for_update(key_share=True))  # one answer, even from two devices
    if await translation.allow(db, me.id, body.allow):
        await enqueue(db, "messages.translate_recent", {"user_id": me.id})
    await db.commit()
    await publish([me.id], "conversations.changed", {})
    return Ok()


async def _languages(db: DB, me: uuid.UUID) -> LanguagesView:
    p, user = await db.get(UserProfile, me), await db.get(User, me)
    return LanguagesView(
        preferred_language=p.preferred_language, communication_language=p.communication_language,
        second_language=p.second_language, auto_translate_text=p.auto_translate_text,
        auto_translate_voice=p.auto_translate_voice,
        translate_messages=await active(db, me, "CHAT_TRANSLATION") is not None,
        translate_voice=await active(db, me, "VOICE_TRANSLATION") is not None,
        available=provider.enabled(), voice_available=provider.cloner() is not None and not is_minor(user.birth_date))


@router.get("/users/me/languages", response_model=LanguagesView)
async def get_languages(me: Me, db: DB):
    return await _languages(db, me.id)


@router.put("/users/me/languages", response_model=LanguagesView)
async def put_languages(body: LanguagesIn, me: Me, db: DB):
    """Languages, and what may be done with this person's own messages so that relatives can follow them."""
    now_ = await _languages(db, me.id)
    if body.translate_voice and me.demo:
        raise forbidden("Your voice can't be copied in the demo. Create your own account to use this.")
    if body.translate_voice and not now_.translate_voice:
        if not now_.voice_available:
            raise forbidden("Your voice can't be used for this. It needs a voice service on this server, and an adult")
        raise conflict("Elora needs to hear you say yes first. Update the app, then switch this on again.", "recording_needed")
    mine = {"preferred_language": body.preferred_language, "communication_language": body.communication_language,
            "second_language": body.second_language if "second_language" in body.model_fields_set else now_.second_language}
    if mine["second_language"] == body.communication_language:
        mine["second_language"] = None
    changed = body.communication_language != now_.communication_language
    for key in ("auto_translate_text", "auto_translate_voice"):
        if (on := getattr(body, key)) is not None:
            mine[key] = on
            changed = changed or on and not getattr(now_, key)
            if on:
                await translation.forget_requests(db, me.id, voice=key == "auto_translate_voice")
    if body.translate_messages or body.translate_messages is False and now_.translate_messages:  # an unused switch isn't a no
        changed = await translation.allow(db, me.id, body.translate_messages) or changed
    if body.translate_voice is False and (voice := await active(db, me.id, "VOICE_TRANSLATION")):
        await revoke(db, voice, me.id)
    await db.execute(update(UserProfile).where(UserProfile.user_id == me.id).values(
        **mine, languages_chosen=True))
    if changed:
        await enqueue(db, "messages.translate_recent", {"user_id": me.id})
    await db.commit()
    await briefing.touch(me.id)
    return await _languages(db, me.id)


@router.get("/users/{user_id}", response_model=UserCard)
async def get_user(user_id: uuid.UUID, me: Me, db: DB):
    if user_id != me.id and not await can_contact(db, me.id, user_id):
        raise not_found("Person")
    return (await user_cards(db, [user_id], await kin_lookup(db, me.id)))[user_id]


@router.get("/privacy", response_model=PrivacyView, tags=["privacy"])
async def get_privacy(me: Me, db: DB):
    return await db.get(PrivacySettings, me.id)


@router.put("/privacy", response_model=PrivacyView, tags=["privacy"])
async def put_privacy(body: PrivacyIn, me: Me, db: DB):
    row = await db.get(PrivacySettings, me.id)
    if body.findable and not row.findable and is_minor((await db.get(User, me.id)).birth_date):
        raise forbidden("This opens when you turn 18. You can still add friends by their username.")
    changed = [k for k, v in body.model_dump(exclude_none=True).items() if getattr(row, k) != v]
    for k in changed:
        setattr(row, k, getattr(body, k))
    audit(db, me.id, "privacy.update", fields=changed)
    await db.commit()
    return row


@router.get("/privacy/blocks", response_model=list[UserCard], tags=["privacy"])
async def blocks(me: Me, db: DB):
    ids = list(await db.scalars(select(UserBlock.blocked_id).where(UserBlock.blocker_id == me.id)))
    return list((await user_cards(db, ids)).values())


@router.put("/privacy/blocks/{user_id}", response_model=Ok, tags=["privacy"])
async def block(user_id: uuid.UUID, me: Me, db: DB):
    if user_id == me.id or not await db.get(User, user_id):
        raise not_found("Person")
    if not await db.get(UserBlock, (me.id, user_id)):
        db.add(UserBlock(blocker_id=me.id, blocked_id=user_id))
        await db.execute(delete(Friendship).where(friend_pair(me.id, user_id)))
        audit(db, me.id, "user.block", "user", user_id)
        await db.commit()
    return Ok()


@router.delete("/privacy/blocks/{user_id}", response_model=Ok, tags=["privacy"])
async def unblock(user_id: uuid.UUID, me: Me, db: DB):
    await db.execute(delete(UserBlock).where(UserBlock.blocker_id == me.id, UserBlock.blocked_id == user_id))
    await db.commit()
    return Ok()


@router.post("/reports", response_model=Ok, status_code=201, tags=["privacy"])
async def report(body: ReportIn, me: Me, db: DB):
    db.add(Report(reporter_id=me.id, **body.model_dump()))
    await db.commit()
    return Ok()


@router.post("/users/me/devices", response_model=Ok, status_code=201)
async def register_device(body: DeviceIn, me: OwnAccount, db: DB):
    # A token identifies one install; if someone else signs in on it, it moves to them.
    await db.execute(delete(UserDevice).where(UserDevice.push_token == body.push_token))
    db.add(UserDevice(user_id=me.id, session_id=me.session_id, **body.model_dump()))
    await db.commit()
    return Ok()


def _row(obj, *skip: str) -> dict:
    return {c.key: getattr(obj, c.key) for c in inspect(obj).mapper.column_attrs if c.key not in skip}


@router.get("/privacy/export", tags=["privacy"])
async def export_data(me: Me, db: DB) -> dict:
    """Everything the person authored or that Elora derived about them. Excludes other people's content."""
    async def rows(model, cond, *skip):
        return [_row(x, *skip) for x in await db.scalars(select(model).where(cond))]
    media = list(await db.scalars(select(MediaAsset).where(MediaAsset.owner_id == me.id, MediaAsset.status == "READY")))
    audit(db, me.id, "privacy.export")
    await db.commit()
    return {
        "exported_at": now(), "account": (await me_view(db, me.id)).model_dump(),
        "privacy": _row(await db.get(PrivacySettings, me.id)),
        "families": await rows(FamilyMembership, FamilyMembership.user_id == me.id),
        "family_requests": await rows(FamilyRequest, or_(FamilyRequest.requester_id == me.id,
                                                         FamilyRequest.user_id == me.id)),
        "friends": await rows(Friendship, or_(Friendship.requester_id == me.id, Friendship.addressee_id == me.id)),
        "posts": await rows(Post, Post.author_id == me.id),
        "comments": await rows(Comment, Comment.author_id == me.id),
        "messages": await rows(Message, Message.sender_id == me.id),
        "translations": [_row(t) for t in await db.scalars(select(MessageTranslation).join(
            Message, Message.id == MessageTranslation.message_id).where(Message.sender_id == me.id))],
        "calls": await rows(CallParticipant, CallParticipant.user_id == me.id),
        "stories": await rows(Story, Story.created_by == me.id),
        "memories": await rows(Memory, Memory.owner_user_id == me.id),
        "reminders": await rows(Reminder, Reminder.user_id == me.id),
        "consents": await rows(ConsentRecord, ConsentRecord.subject_id == me.id, "artifact_key", "challenge_nonce"),
        "april": [_row(m) for m in await db.scalars(select(AprilMessage).join(
            AprilSession, AprilSession.id == AprilMessage.session_id).where(AprilSession.user_id == me.id))],
        "media": [{"id": m.id, "file_name": m.file_name, "url": presign_get(m.object_key)} for m in media],
    }


@router.post("/users/me/delete", response_model=Ok)
async def delete_account(body: DeleteAccount, me: OwnAccount, db: DB):
    user = await db.get(User, me.id)
    if not verify_password(body.password, user.password_hash):
        raise ApiError(403, "invalid_credentials", "That password isn't right")
    solo = []
    for fam in await db.scalars(select(FamilyMembership).where(
            FamilyMembership.user_id == me.id, FamilyMembership.role == "ADMIN", FamilyMembership.status == "ACTIVE")):
        others = (await db.scalars(select(FamilyMembership).where(
            FamilyMembership.family_network_id == fam.family_network_id, FamilyMembership.status == "ACTIVE",
            FamilyMembership.user_id.is_not(None), FamilyMembership.user_id != me.id))).all()
        if others and not any(o.role == "ADMIN" for o in others):
            solo.append(str(fam.family_network_id))
    if solo:
        raise ApiError(409, "last_admin", "Make someone else an admin of your family first", {"families": solo})
    # Direct chats belong to both people, so they stay for the other person without this user's messages.
    affected = list(await db.scalars(select(ConversationMember.user_id).join(
        Conversation, Conversation.id == ConversationMember.conversation_id).where(
        Conversation.id.in_(select(ConversationMember.conversation_id).where(ConversationMember.user_id == me.id)),
        ConversationMember.user_id != me.id)))
    await db.execute(update(AuthSession).where(AuthSession.user_id == me.id).values(revoked_at=now()))
    user.status = "DELETING"
    await enqueue(db, "account.delete", {"user_id": me.id})
    audit(db, me.id, "account.delete_requested")
    await db.commit()
    await publish([me.id], "session.ended", {})
    await publish(affected, "conversations.changed", {})
    return Ok()
