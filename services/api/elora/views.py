"""Shared response shapes and batched loaders."""
import base64
import json
import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict
from sqlalchemy import and_, case, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from .errors import invalid
from .graph import viewer_graph
from .kinship.labels import english, native
from .models import Friendship, MediaAsset, Person, PrivacySettings, UserProfile
from .storage import presign_get


class Model(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Ok(Model):
    ok: bool = True


class Kin(Model):
    label: str
    native_label: str | None = None


class UserCard(Model):
    id: uuid.UUID
    name: str
    avatar_url: str | None = None
    person_id: uuid.UUID | None = None
    relationship: Kin | None = None


class PersonCard(Model):
    id: uuid.UUID
    user_id: uuid.UUID | None
    name: str
    gender: str
    birth_date: date | None = None
    is_deceased: bool = False
    avatar_url: str | None = None
    claimed: bool = False
    relationship: Kin | None = None


FriendState = Literal["NONE", "REQUESTED", "INCOMING", "FRIENDS"]
SpokenLanguage = Literal["en-IN", "hi-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN", "mr-IN", "gu-IN", "bn-IN", "pa-IN", "od-IN"]


class MediaView(Model):
    id: uuid.UUID
    kind: Literal["IMAGE", "VIDEO", "AUDIO", "DOCUMENT"]
    status: str
    content_type: str
    file_name: str
    size_bytes: int
    url: str | None
    thumb_url: str | None
    width: int | None
    height: int | None
    duration_ms: int | None
    description: str


def media_view(m: MediaAsset) -> MediaView:
    ready = m.status == "READY"
    return MediaView(id=m.id, kind=m.kind, status=m.status, content_type=m.content_type, file_name=m.file_name,
                     size_bytes=m.size_bytes, url=presign_get(m.object_key) if ready else None,
                     thumb_url=presign_get(m.thumb_key) if ready else None, width=m.width, height=m.height,
                     duration_ms=m.duration_ms, description=m.description)


class KinLookup:
    """Viewer-relative relationship labels, computed once per request."""

    def __init__(self, graph, people, me: uuid.UUID | None, language: str):
        self.graph, self.people, self.me, self.language = graph, people, me, language
        self.by_user = {p.user_id: p for p in people.values() if p.user_id}
        self._cache: dict[uuid.UUID, Kin | None] = {}

    def person(self, person_id: uuid.UUID | None) -> Kin | None:
        if person_id is None or self.me is None or person_id == self.me:
            return None
        if person_id not in self._cache:
            found = self.graph.relationships(self.me, person_id, limit=1)
            self._cache[person_id] = Kin(label=english(found[0]), native_label=native(found[0], self.language)) \
                if found else None
        return self._cache[person_id]

    def user(self, user_id: uuid.UUID) -> Kin | None:
        p = self.by_user.get(user_id)
        return self.person(p.id) if p else None


async def kin_lookup(db: AsyncSession, user_id: uuid.UUID, cross_network: bool = False,
                     friend: uuid.UUID | None = None) -> KinLookup:
    graph, people = await viewer_graph(db, user_id, cross_network=cross_network, friend=friend)
    me = next((p.id for p in people.values() if p.user_id == user_id), None)
    menus, spoken = (await db.execute(select(UserProfile.preferred_language, UserProfile.communication_language).where(
        UserProfile.user_id == user_id))).one_or_none() or ("en-IN", "en-IN")
    # Someone who reads English menus but speaks Tamil still says "மாமா".
    return KinLookup(graph, people, me, spoken if menus == "en-IN" else menus)


async def user_cards(db: AsyncSession, ids, kin: KinLookup | None = None) -> dict[uuid.UUID, UserCard]:
    ids = {i for i in ids if i}
    if not ids:
        return {}
    rows = await db.execute(
        select(UserProfile, MediaAsset, Person.id).outerjoin(MediaAsset, MediaAsset.id == UserProfile.avatar_media_id)
        .outerjoin(Person, Person.user_id == UserProfile.user_id).where(UserProfile.user_id.in_(ids)))
    return {p.user_id: UserCard(id=p.user_id, name=p.display_name, person_id=pid,
                                avatar_url=presign_get(m.thumb_key or m.object_key) if m else None,
                                relationship=kin.user(p.user_id) if kin else None) for p, m, pid in rows}


async def person_cards(db: AsyncSession, people, kin: KinLookup | None = None) -> dict[uuid.UUID, PersonCard]:
    people = list(people)
    cards = await user_cards(db, [p.user_id for p in people])
    return {p.id: PersonCard(
        id=p.id, user_id=p.user_id, name=cards[p.user_id].name if p.user_id in cards else p.display_name,
        gender=p.gender, birth_date=p.birth_date, is_deceased=p.is_deceased, claimed=p.user_id is not None,
        avatar_url=cards[p.user_id].avatar_url if p.user_id in cards else None,
        relationship=kin.person(p.id) if kin else None) for p in people}


async def friend_states(db: AsyncSession, me: uuid.UUID, ids) -> dict[uuid.UUID, FriendState]:
    """How each person stands with me. Someone I asked who said no simply reads as NONE."""
    ids = [i for i in ids if i]
    return {(f.addressee_id if f.requester_id == me else f.requester_id):
            "FRIENDS" if f.status == "ACCEPTED" else "REQUESTED" if f.requester_id == me else "INCOMING"
            for f in await db.scalars(select(Friendship).where(Friendship.status != "DECLINED", or_(
                and_(Friendship.requester_id == me, Friendship.addressee_id.in_(ids)),
                and_(Friendship.addressee_id == me, Friendship.requester_id.in_(ids)))))}


def friend_ids(user_id: uuid.UUID):
    return select(case((Friendship.requester_id == user_id, Friendship.addressee_id), else_=Friendship.requester_id)).where(
        Friendship.status == "ACCEPTED", or_(Friendship.requester_id == user_id, Friendship.addressee_id == user_id))


async def mutual_friends(db: AsyncSession, me: uuid.UUID, ids) -> dict[uuid.UUID, list[uuid.UUID]]:
    """Of each person's friends, only those who are also mine. Nobody's full list of friends is ever shown."""
    ids, mine = {i for i in ids if i and i != me}, set(await db.scalars(friend_ids(me)))
    out: dict[uuid.UUID, list[uuid.UUID]] = {}
    if not ids or not mine:
        return out
    for f in await db.scalars(select(Friendship).where(Friendship.status == "ACCEPTED", or_(
            and_(Friendship.requester_id.in_(ids), Friendship.addressee_id.in_(mine)),
            and_(Friendship.addressee_id.in_(ids), Friendship.requester_id.in_(mine))))):
        for them, common in ((f.requester_id, f.addressee_id), (f.addressee_id, f.requester_id)):
            if them in ids and common in mine:
                out.setdefault(them, []).append(common)
    return out


async def privacy(db: AsyncSession, user_id: uuid.UUID) -> PrivacySettings:
    return await db.get(PrivacySettings, user_id)


def encode_cursor(ts: datetime, id_: uuid.UUID) -> str:
    return base64.urlsafe_b64encode(json.dumps([ts.isoformat(), str(id_)]).encode()).decode()


def decode_cursor(raw: str) -> tuple[datetime, uuid.UUID]:
    try:
        ts, id_ = json.loads(base64.urlsafe_b64decode(raw))
        return datetime.fromisoformat(ts), uuid.UUID(id_)
    except (ValueError, TypeError) as exc:
        raise invalid("That page link is no longer valid", "bad_cursor") from exc
