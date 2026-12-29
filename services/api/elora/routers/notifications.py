import uuid
from datetime import datetime, timedelta

from fastapi import APIRouter, Query
from pydantic import AwareDatetime, Field
from sqlalchemy import func, or_, select, update
from sqlalchemy.dialects.postgresql import insert

from ..authz import require_person
from ..deps import DB, Me
from ..errors import invalid, not_found
from ..models import Notification, PersonPreference, Reminder
from ..security import now
from ..views import Model, Ok

router = APIRouter(tags=["notifications"])


class NotificationView(Model):
    id: uuid.UUID
    kind: str
    title: str
    body: str
    link: str
    is_nudge: bool
    read_at: datetime | None
    created_at: datetime


class NotificationList(Model):
    items: list[NotificationView]
    unread: int


class ReminderIn(Model):
    text: str = Field(min_length=1, max_length=300)
    due_at: AwareDatetime
    person_id: uuid.UUID | None = None
    repeat_days: int | None = Field(None, ge=1, le=365)


class ReminderView(Model):
    id: uuid.UUID
    text: str
    due_at: datetime
    person_id: uuid.UUID | None
    repeat_days: int | None
    status: str


class PreferenceIn(Model):
    nudges: bool = True
    briefings: bool = True


def _open(user_id):
    return (Notification.user_id == user_id, Notification.dismissed_at.is_(None),
            or_(Notification.snoozed_until.is_(None), Notification.snoozed_until < now()))


@router.get("/notifications", response_model=NotificationList)
async def list_notifications(me: Me, db: DB, limit: int = Query(50, ge=1, le=100)):
    rows = list(await db.scalars(select(Notification).where(*_open(me.id)).order_by(
        Notification.created_at.desc()).limit(limit)))
    unread = await db.scalar(select(func.count()).where(*_open(me.id), Notification.read_at.is_(None)))
    return NotificationList(items=rows, unread=unread)


@router.post("/notifications/read", response_model=Ok)
async def mark_read(me: Me, db: DB):
    await db.execute(update(Notification).where(Notification.user_id == me.id, Notification.read_at.is_(None))
                     .values(read_at=now()))
    await db.commit()
    return Ok()


async def _set(db: DB, me: Me, nid: uuid.UUID, **values) -> Ok:
    res = await db.execute(update(Notification).where(Notification.id == nid, Notification.user_id == me.id)
                           .values(**values))
    if not res.rowcount:
        raise not_found("Notification")
    await db.commit()
    return Ok()


@router.post("/notifications/{notification_id}/dismiss", response_model=Ok)
async def dismiss(notification_id: uuid.UUID, me: Me, db: DB):
    return await _set(db, me, notification_id, dismissed_at=now())


@router.post("/notifications/{notification_id}/snooze", response_model=Ok)
async def snooze(notification_id: uuid.UUID, me: Me, db: DB, hours: int = Query(24, ge=1, le=720)):
    return await _set(db, me, notification_id, snoozed_until=now() + timedelta(hours=hours), read_at=None)


@router.get("/reminders", response_model=list[ReminderView])
async def reminders(me: Me, db: DB):
    return list(await db.scalars(select(Reminder).where(
        Reminder.user_id == me.id, Reminder.status.in_(["SCHEDULED", "SENT"])).order_by(Reminder.due_at)))


@router.post("/reminders", response_model=ReminderView, status_code=201)
async def add_reminder(body: ReminderIn, me: Me, db: DB):
    if body.due_at < now() - timedelta(minutes=5):
        raise invalid("Choose a time in the future")
    if body.person_id:
        await require_person(db, me.id, body.person_id)
    r = Reminder(id=uuid.uuid4(), user_id=me.id, status="SCHEDULED", **body.model_dump())
    db.add(r)
    await db.commit()
    return r


@router.put("/reminders/{reminder_id}", response_model=ReminderView)
async def change_reminder(reminder_id: uuid.UUID, body: ReminderIn, me: Me, db: DB):
    r = await db.scalar(select(Reminder).where(Reminder.id == reminder_id, Reminder.user_id == me.id,
                                               Reminder.status.in_(["SCHEDULED", "SENT"])).with_for_update())
    if not r:
        raise not_found("Reminder")
    if body.due_at < now() - timedelta(minutes=5):
        raise invalid("Choose a time in the future")
    if body.person_id and body.person_id != r.person_id:
        await require_person(db, me.id, body.person_id)
    r.text, r.due_at, r.person_id, r.repeat_days, r.status = body.text, body.due_at, body.person_id, body.repeat_days, "SCHEDULED"
    await db.commit()
    return r


@router.put("/reminders/{reminder_id}/status", response_model=Ok)
async def set_reminder(reminder_id: uuid.UUID, me: Me, db: DB, done: bool = True):
    res = await db.execute(update(Reminder).where(Reminder.id == reminder_id, Reminder.user_id == me.id)
                           .values(status="DONE" if done else "CANCELLED"))
    if not res.rowcount:
        raise not_found("Reminder")
    await db.commit()
    return Ok()


@router.get("/people/{person_id}/preferences", response_model=PreferenceIn)
async def get_preference(person_id: uuid.UUID, me: Me, db: DB):
    await require_person(db, me.id, person_id)
    p = await db.get(PersonPreference, (me.id, person_id))
    return PreferenceIn(nudges=p.nudges, briefings=p.briefings) if p else PreferenceIn()


@router.put("/people/{person_id}/preferences", response_model=Ok)
async def set_preference(person_id: uuid.UUID, body: PreferenceIn, me: Me, db: DB):
    await require_person(db, me.id, person_id)
    await db.execute(insert(PersonPreference).values(user_id=me.id, person_id=person_id, **body.model_dump())
                     .on_conflict_do_update(index_elements=["user_id", "person_id"], set_=body.model_dump()))
    await db.commit()
    return Ok()
