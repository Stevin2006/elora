import uuid
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Query
from pydantic import AwareDatetime, Field
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from ..authz import event_visible, require_family
from ..deps import DB, Me
from ..errors import not_found
from ..infra import enqueue
from ..models import EventRsvp, FamilyEvent, FamilyMembership, FamilyNetwork, Person
from ..notify import notify
from ..security import now
from ..views import Model, Ok, PersonCard, UserCard, kin_lookup, person_cards, user_cards

router = APIRouter(prefix="/events", tags=["events"])


class EventIn(Model):
    family_id: uuid.UUID
    title: str = Field(min_length=1, max_length=120)
    description: str = Field("", max_length=2000)
    kind: Literal["GATHERING", "WEDDING", "FESTIVAL", "BIRTHDAY", "ANNIVERSARY", "TRIP", "OTHER"] = "GATHERING"
    location: str = Field("", max_length=160)
    starts_at: AwareDatetime
    all_day: bool = False


class EventView(Model):
    id: uuid.UUID
    family_id: uuid.UUID
    family_name: str
    title: str
    description: str
    kind: str
    location: str
    starts_at: datetime
    all_day: bool
    created_by: UserCard | None
    my_response: str | None
    going: int
    mine: bool


class Birthday(Model):
    person: PersonCard
    date: str
    days_away: int


class Rsvp(Model):
    response: Literal["YES", "NO", "MAYBE"]


async def present(db: DB, me: uuid.UUID, rows: list[FamilyEvent]) -> list[EventView]:
    ids = [e.id for e in rows]
    names = dict((await db.execute(select(FamilyNetwork.id, FamilyNetwork.name).where(
        FamilyNetwork.id.in_({e.family_network_id for e in rows})))).all())
    going = dict((await db.execute(select(EventRsvp.event_id, func.count()).where(
        EventRsvp.event_id.in_(ids), EventRsvp.response == "YES").group_by(EventRsvp.event_id))).all())
    mine = dict((await db.execute(select(EventRsvp.event_id, EventRsvp.response).where(
        EventRsvp.event_id.in_(ids), EventRsvp.user_id == me))).all())
    cards = await user_cards(db, {e.created_by for e in rows})
    return [EventView(id=e.id, family_id=e.family_network_id, family_name=names[e.family_network_id], title=e.title,
                      description=e.description, kind=e.kind, location=e.location, starts_at=e.starts_at,
                      all_day=e.all_day, created_by=cards.get(e.created_by), my_response=mine.get(e.id),
                      going=going.get(e.id, 0), mine=e.created_by == me) for e in rows]


@router.get("", response_model=list[EventView])
async def list_events(me: Me, db: DB, past: bool = False, limit: int = Query(50, ge=1, le=100)):
    cut = now() - timedelta(hours=12)
    q = select(FamilyEvent).where(event_visible(me.id))
    q = q.where(FamilyEvent.starts_at < cut).order_by(FamilyEvent.starts_at.desc()) if past else \
        q.where(FamilyEvent.starts_at >= cut).order_by(FamilyEvent.starts_at)
    return await present(db, me.id, list(await db.scalars(q.limit(limit))))


@router.post("", response_model=EventView, status_code=201)
async def create_event(body: EventIn, me: Me, db: DB):
    await require_family(db, me.id, body.family_id)
    data = body.model_dump()
    e = FamilyEvent(id=uuid.uuid4(), family_network_id=data.pop("family_id"), created_by=me.id, **data)
    db.add(e)
    await enqueue(db, "index", {"type": "EVENT", "id": e.id})
    for uid in await db.scalars(select(FamilyMembership.user_id).where(
            FamilyMembership.family_network_id == body.family_id, FamilyMembership.status == "ACTIVE",
            FamilyMembership.user_id.is_not(None), FamilyMembership.user_id != me.id)):
        await notify(db, uid, "EVENT", f"New family event: {e.title}", e.location, "/events")
    await db.commit()
    return (await present(db, me.id, [e]))[0]


@router.get("/birthdays", response_model=list[Birthday])
async def birthdays(me: Me, db: DB, within_days: int = Query(60, ge=1, le=366)):
    kin = await kin_lookup(db, me.id)
    today = now().date()
    found: list[tuple[int, str, Person]] = []
    for p in kin.people.values():
        if p.birth_date and not p.is_deceased and p.id != kin.me:
            nxt = next_occurrence(p.birth_date, today)
            if (days := (nxt - today).days) <= within_days:
                found.append((days, nxt.isoformat(), p))
    found.sort(key=lambda x: x[0])
    cards = await person_cards(db, [p for *_, p in found], kin)
    return [Birthday(person=cards[p.id], date=d, days_away=n) for n, d, p in found]


def next_occurrence(birth, today):
    for year in (today.year, today.year + 1):
        try:
            d = birth.replace(year=year)
        except ValueError:  # 29 February
            d = birth.replace(year=year, day=28)
        if d >= today:
            return d
    raise AssertionError("unreachable")


async def _event(db: DB, me: uuid.UUID, event_id: uuid.UUID) -> FamilyEvent:
    e = await db.scalar(select(FamilyEvent).where(FamilyEvent.id == event_id, event_visible(me)))
    if not e:
        raise not_found("Event")
    return e


@router.put("/{event_id}/rsvp", response_model=Ok)
async def rsvp(event_id: uuid.UUID, body: Rsvp, me: Me, db: DB):
    await _event(db, me.id, event_id)
    await db.execute(insert(EventRsvp).values(event_id=event_id, user_id=me.id, response=body.response)
                     .on_conflict_do_update(index_elements=["event_id", "user_id"], set_={"response": body.response}))
    await db.commit()
    return Ok()


@router.delete("/{event_id}", response_model=Ok)
async def delete_event(event_id: uuid.UUID, me: Me, db: DB):
    e = await _event(db, me.id, event_id)
    if e.created_by != me.id:
        await require_family(db, me.id, e.family_network_id, admin=True)
    await db.delete(e)
    await enqueue(db, "purge", {"type": "EVENT", "id": event_id})
    await db.commit()
    return Ok()
