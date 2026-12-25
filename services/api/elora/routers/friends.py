"""Friends: people outside the family. Both sides agree before either can call or write."""
import uuid
from datetime import datetime, timedelta

from fastapi import APIRouter
from sqlalchemy import case, delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError

from ..authz import friend_pair, is_blocked, profile_visible
from ..deps import DB, Me
from ..errors import conflict, not_found
from ..infra import audit, publish, rate_limit
from ..models import Friendship, Notification, Person, UserProfile
from ..notify import notify
from ..security import now
from ..views import FriendState, Model, Ok, UserCard, kin_lookup, mutual_friends, user_cards

router = APIRouter(prefix="/friends", tags=["friends"])
ASK_AGAIN = timedelta(days=30)


class FriendCard(Model):
    user: UserCard
    username: str
    mutual_count: int
    since: datetime


class FriendsView(Model):
    friends: list[FriendCard]
    incoming: list[FriendCard]
    outgoing: list[FriendCard]


class FriendStateView(Model):
    state: FriendState


async def _pair(db: DB, a: uuid.UUID, b: uuid.UUID, lock: bool = False) -> Friendship | None:
    q = select(Friendship).where(friend_pair(a, b))
    return await db.scalar(q.with_for_update() if lock else q)


async def may_ask(db: DB, me: uuid.UUID, user_id: uuid.UUID) -> bool:
    """Anyone whose page I can open: they let strangers find them, or they let relatives find them and we are related."""
    if await db.scalar(select(Person.id).where(Person.user_id == user_id, profile_visible(me))):
        return True
    return (await kin_lookup(db, me, cross_network=True)).user(user_id) is not None


async def _changed(*ids: uuid.UUID) -> None:
    await publish(list(ids), "friends.changed", {})


async def _tell(db: DB, to: uuid.UUID, who: uuid.UUID, text: str, dedupe: str) -> None:
    name, person = (await db.execute(select(UserProfile.display_name, Person.id).join(
        Person, Person.user_id == UserProfile.user_id).where(UserProfile.user_id == who))).one()
    await notify(db, to, "FRIEND", text.format(name), link=f"/people/{person}", dedupe=dedupe)


async def _settle(db: DB, f: Friendship) -> None:
    """The request's own alert has nothing left to ask."""
    await db.execute(update(Notification).where(Notification.dedupe_key == f"friend:{f.id}").values(
        dismissed_at=now(), read_at=func.coalesce(Notification.read_at, now())))


async def _accept(db: DB, f: Friendship) -> FriendStateView:
    f.status, f.responded_at = "ACCEPTED", now()
    await _settle(db, f)
    await _tell(db, f.requester_id, f.addressee_id, "{} is now your friend", f"friend-yes:{f.id}")
    audit(db, f.addressee_id, "friend.accept", "user", f.requester_id)
    ids = (f.requester_id, f.addressee_id)
    await db.commit()
    await _changed(*ids)
    return FriendStateView(state="FRIENDS")


@router.get("", response_model=FriendsView)
async def list_friends(me: Me, db: DB):
    other = case((Friendship.requester_id == me.id, Friendship.addressee_id), else_=Friendship.requester_id)
    rows = (await db.execute(select(Friendship, other, UserProfile.username).join(
        UserProfile, UserProfile.user_id == other).where(
        or_(Friendship.requester_id == me.id, Friendship.addressee_id == me.id), Friendship.status != "DECLINED")
        .order_by(func.lower(UserProfile.display_name)))).all()
    ids = [uid for _, uid, _ in rows]
    cards, mutual = await user_cards(db, ids, await kin_lookup(db, me.id)), await mutual_friends(db, me.id, ids)
    out = FriendsView(friends=[], incoming=[], outgoing=[])
    for f, uid, username in rows:
        box = out.friends if f.status == "ACCEPTED" else out.outgoing if f.requester_id == me.id else out.incoming
        box.append(FriendCard(user=cards[uid], username=username, mutual_count=len(mutual.get(uid, [])),
                              since=f.responded_at or f.created_at))
    return out


@router.put("/{user_id}", response_model=FriendStateView)
async def ask(user_id: uuid.UUID, me: Me, db: DB):
    """Sends a request, or accepts the one they already sent."""
    if user_id == me.id or not await may_ask(db, me.id, user_id):
        raise not_found("Person")
    f = await _pair(db, me.id, user_id, lock=True)
    if f and f.status == "ACCEPTED":
        return FriendStateView(state="FRIENDS")
    if f and f.status == "PENDING":
        return await _accept(db, f) if f.addressee_id == me.id else FriendStateView(state="REQUESTED")
    if f and f.requester_id == me.id and f.responded_at > now() - ASK_AGAIN:
        raise conflict("You've already asked. You can ask again after a month.", "asked_recently")
    await rate_limit(f"friend:{me.id}", 30, 86_400)
    if f:
        await db.delete(f)
        await db.flush()
    new = Friendship(id=uuid.uuid4(), requester_id=me.id, addressee_id=user_id)
    db.add(new)
    try:
        await db.flush()
    except IntegrityError:  # they asked at the same moment
        await db.rollback()
        return await ask(user_id, me, db)
    await _tell(db, user_id, me.id, "{} wants to be your friend", f"friend:{new.id}")
    audit(db, me.id, "friend.ask", "user", user_id)
    await db.commit()
    await _changed(me.id, user_id)
    return FriendStateView(state="REQUESTED")


async def _incoming(db: DB, me: uuid.UUID, user_id: uuid.UUID) -> Friendship:
    f = await _pair(db, me, user_id, lock=True)
    if not f or f.status != "PENDING" or f.addressee_id != me or await is_blocked(db, me, user_id):
        raise not_found("Friend request")
    return f


@router.post("/{user_id}/accept", response_model=FriendStateView)
async def accept(user_id: uuid.UUID, me: Me, db: DB):
    return await _accept(db, await _incoming(db, me.id, user_id))


@router.post("/{user_id}/decline", response_model=FriendStateView)
async def decline(user_id: uuid.UUID, me: Me, db: DB):
    """They aren't told."""
    f = await _incoming(db, me.id, user_id)
    f.status, f.responded_at = "DECLINED", now()
    await _settle(db, f)
    audit(db, me.id, "friend.decline", "user", user_id)
    await db.commit()
    await _changed(me.id, user_id)
    return FriendStateView(state="NONE")


@router.delete("/{user_id}", response_model=Ok)
async def remove(user_id: uuid.UUID, me: Me, db: DB):
    """Ends a friendship, or takes back a request. A declined request stays on record, so it can't be sent again at once."""
    f = await _pair(db, me.id, user_id, lock=True)
    if f and (f.status == "ACCEPTED" or (f.status == "PENDING" and f.requester_id == me.id)):
        await _settle(db, f)
        await db.execute(delete(Friendship).where(Friendship.id == f.id))
        audit(db, me.id, "friend.remove", "user", user_id)
        await db.commit()
        await _changed(me.id, user_id)
    return Ok()

