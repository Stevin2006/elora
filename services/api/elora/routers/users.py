import uuid
from datetime import date
from typing import Literal
from zoneinfo import available_timezones

from fastapi import APIRouter
from pydantic import Field, field_validator
from sqlalchemy import delete, inspect, select, update

from ..april import briefing
from ..authz import is_blocked, shares_family
from ..deps import DB, Me
from ..errors import ApiError, invalid, not_found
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
    MediaAsset,
    Memory,
    Message,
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
from ..security import now, verify_password
from ..storage import presign_get
from ..views import Model, Ok, UserCard, kin_lookup, user_cards

router = APIRouter(tags=["users"])
Language = Literal["en-IN", "ta-IN", "ml-IN", "hi-IN"]


class MeView(Model):
    id: uuid.UUID
    person_id: uuid.UUID | None
    email: str | None
    phone: str | None
    display_name: str
    bio: str
    gender: str
    birth_date: date | None
    avatar_url: str | None
    preferred_language: Language
    time_zone: str
    onboarded: bool
    is_minor: bool


class ProfilePatch(Model):
    display_name: str | None = Field(None, min_length=1, max_length=80)
    bio: str | None = Field(None, max_length=300)
    gender: Literal["MALE", "FEMALE", "OTHER", "UNSPECIFIED"] | None = None
    avatar_media_id: uuid.UUID | None = None
    preferred_language: Language | None = None
    time_zone: str | None = None
    onboarded: bool | None = None

    @field_validator("time_zone")
    @classmethod
    def _tz(cls, v):
        if v is not None and v not in available_timezones():
            raise ValueError("Unknown time zone")
        return v


class PrivacyView(Model):
    discoverable: bool
    show_presence: bool
    read_receipts: bool
    ai_use_posts: bool
    emotion_adaptation: bool
    conflict_checkins: bool
    reminders_enabled: bool
    max_nudges_per_day: int = Field(ge=0, le=20)
    quiet_start: int = Field(ge=0, le=23)
    quiet_end: int = Field(ge=0, le=23)


class DeviceIn(Model):
    platform: Literal["android", "web"]
    push_token: str = Field(min_length=10, max_length=400)


class ReportIn(Model):
    target_type: Literal["USER", "POST", "COMMENT", "MESSAGE", "STORY"]
    target_id: uuid.UUID
    reason: str = Field(min_length=3, max_length=500)


class DeleteAccount(Model):
    password: str = Field(max_length=128)


def is_minor(birth: date | None) -> bool:
    """Unknown age is treated as a minor for voice cloning and behavioural simulation."""
    if birth is None:
        return True
    t = date.today()
    return t.year - birth.year - ((t.month, t.day) < (birth.month, birth.day)) < 18


async def me_view(db: DB, user_id: uuid.UUID) -> MeView:
    u, p, person, media = (await db.execute(
        select(User, UserProfile, Person, MediaAsset).join(UserProfile, UserProfile.user_id == User.id)
        .outerjoin(Person, Person.user_id == User.id)
        .outerjoin(MediaAsset, MediaAsset.id == UserProfile.avatar_media_id).where(User.id == user_id))).one()
    return MeView(id=u.id, person_id=person.id if person else None, email=u.email, phone=u.phone,
                  display_name=p.display_name, bio=p.bio, gender=person.gender if person else "UNSPECIFIED",
                  birth_date=u.birth_date, avatar_url=presign_get(media.thumb_key or media.object_key) if media else None,
                  preferred_language=p.preferred_language, time_zone=p.time_zone, onboarded=p.onboarded,
                  is_minor=is_minor(u.birth_date))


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
    if data:
        await db.execute(update(UserProfile).where(UserProfile.user_id == me.id).values(**data))
    await db.commit()
    if "preferred_language" in data:
        await briefing.touch(me.id)
    return await me_view(db, me.id)


@router.get("/users/{user_id}", response_model=UserCard)
async def get_user(user_id: uuid.UUID, me: Me, db: DB):
    if user_id != me.id and (not await shares_family(db, me.id, user_id) or await is_blocked(db, me.id, user_id)):
        raise not_found("Person")
    return (await user_cards(db, [user_id], await kin_lookup(db, me.id)))[user_id]


@router.get("/privacy", response_model=PrivacyView, tags=["privacy"])
async def get_privacy(me: Me, db: DB):
    return await db.get(PrivacySettings, me.id)


@router.put("/privacy", response_model=PrivacyView, tags=["privacy"])
async def put_privacy(body: PrivacyView, me: Me, db: DB):
    row = await db.get(PrivacySettings, me.id)
    changed = [k for k, v in body.model_dump().items() if getattr(row, k) != v]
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
async def register_device(body: DeviceIn, me: Me, db: DB):
    # A token identifies one install; if someone else signs in on it, it moves to them.
    await db.execute(delete(UserDevice).where(UserDevice.push_token == body.push_token))
    db.add(UserDevice(user_id=me.id, **body.model_dump()))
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
        "posts": await rows(Post, Post.author_id == me.id),
        "comments": await rows(Comment, Comment.author_id == me.id),
        "messages": await rows(Message, Message.sender_id == me.id),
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
async def delete_account(body: DeleteAccount, me: Me, db: DB):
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
