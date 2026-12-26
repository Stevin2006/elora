import uuid
from datetime import date, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Query, Response
from pydantic import AwareDatetime, Field
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from ..april.retrieval import my_plans, plan_start
from ..authz import event_visible, require_family
from ..deps import DB, Me
from ..errors import not_found
from ..infra import enqueue
from ..models import EventRsvp, FamilyEvent, FamilyMembership, FamilyNetwork, Memory, Person, UserProfile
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


class EventIdea(Model):
    memory_id: uuid.UUID
    text: str
    date: date
    time: str | None = Field(None, description="HH:MM, when an hour was said")


@router.get("/suggestions", response_model=list[EventIdea])
async def suggestions(me: Me, db: DB):
    """Plans April put on this person's own calendar, from chats and calls she may use. Nobody else sees them:
    what was said in a private chat only reaches the family calendar if they share it."""
    return [EventIdea(memory_id=m.id, text=m.content, date=m.event_date,
                      time=f"{m.event_time:%H:%M}" if m.event_time else None) for m in await my_plans(db, me.id)]


@router.post("/suggestions/{memory_id}/answered", response_model=Ok)
async def answered(memory_id: uuid.UUID, me: Me, db: DB):
    """Takes a plan off my own calendar, because it was wrong or is now a family event."""
    m = await db.get(Memory, memory_id)
    if not m or m.owner_user_id != me.id:
        raise not_found("Suggestion")
    m.calendar_answered = True
    await db.commit()
    return Ok()


def _ics(name: str, value: str, *, raw: bool = False) -> str:
    """One calendar line, escaped and folded at 75 bytes as RFC 5545 asks."""
    if not raw:
        value = value.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\r", "").replace("\n", "\\n")
    out, line = [], ""
    for ch in f"{name}:{value}":
        if len((line + ch).encode()) > 74:
            out.append(line)
            line = " "
        line += ch
    return "\r\n".join([*out, line])


@router.get("/calendar.ics", response_class=Response, responses={200: {"content": {"text/calendar": {}}}})
async def calendar(me: Me, db: DB, event_id: uuid.UUID | None = None):
    """A file for any calendar app: one event, or everything coming up with birthdays."""
    zone = ZoneInfo(await db.scalar(select(UserProfile.time_zone).where(UserProfile.user_id == me.id)))
    q = select(FamilyEvent).where(event_visible(me.id))
    q = q.where(FamilyEvent.id == event_id) if event_id else \
        q.where(FamilyEvent.starts_at >= now() - timedelta(hours=12)).order_by(FamilyEvent.starts_at).limit(200)
    rows = list(await db.scalars(q))
    if event_id and not rows:
        raise not_found("Event")
    out = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Elora//Family calendar//EN"]

    def add(uid: str, title: str, start: datetime | date, *more: str) -> None:
        out.extend(["BEGIN:VEVENT", f"UID:{uid}@elora", f"DTSTAMP:{now():%Y%m%dT%H%M%SZ}",
                    f"DTSTART:{start:%Y%m%dT%H%M%SZ}" if isinstance(start, datetime) else
                    f"DTSTART;VALUE=DATE:{start:%Y%m%d}", _ics("SUMMARY", title), *more, "END:VEVENT"])

    for e in rows:
        at = e.starts_at.astimezone(zone).date() if e.all_day else e.starts_at.astimezone(ZoneInfo("UTC"))
        add(str(e.id), e.title, at, *([_ics("LOCATION", e.location)] if e.location else []),
            *([_ics("DESCRIPTION", e.description)] if e.description else []),
            *(["RRULE:FREQ=YEARLY"] if e.kind == "ANNIVERSARY" else []))
    if not event_id:
        for m in await my_plans(db, me.id):
            add(f"plan-{m.id}", m.content, plan_start(m, zone).astimezone(ZoneInfo("UTC")) if m.event_time else m.event_date)
        for b in await birthdays(me, db, 366):
            add(f"birthday-{b.person.id}", f"{b.person.name}'s birthday", date.fromisoformat(b.date), "RRULE:FREQ=YEARLY")
    return Response("\r\n".join([*out, "END:VCALENDAR", ""]), media_type="text/calendar",
                    headers={"content-disposition": 'attachment; filename="elora.ics"'})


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
