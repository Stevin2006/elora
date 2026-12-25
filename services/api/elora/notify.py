"""Notifications. April's suggestions ("nudges") are limited; direct activity is not."""
import uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from .infra import enqueue
from .models import Notification, PersonPreference, PrivacySettings, UserProfile
from .security import now


async def notify(db: AsyncSession, user_id: uuid.UUID, kind: str, title: str, body: str = "", link: str = "",
                 dedupe: str | None = None) -> bool:
    res = await db.execute(insert(Notification).values(
        id=uuid.uuid4(), user_id=user_id, kind=kind, title=title[:160], body=body[:400], link=link, dedupe_key=dedupe,
    ).on_conflict_do_nothing(index_elements=["user_id", "dedupe_key"]).returning(Notification.id))
    nid = res.scalar()
    if nid:
        await enqueue(db, "notify.deliver", {"notification_id": nid})
    return bool(nid)


def in_quiet_hours(local_hour: int, start: int, end: int) -> bool:
    if start == end:
        return False
    return start <= local_hour < end if start < end else local_hour >= start or local_hour < end


async def nudge(db: AsyncSession, user_id: uuid.UUID, person_id: uuid.UUID | None, kind: str, title: str, body: str,
                link: str, dedupe: str, at: datetime | None = None) -> bool:
    """An optional April suggestion. Silently skipped when the user's own limits say so."""
    p = await db.get(PrivacySettings, user_id)
    if not p or not p.reminders_enabled:
        return False
    if person_id and (pref := await db.get(PersonPreference, (user_id, person_id))) and not pref.nudges:
        return False
    tz = await db.scalar(select(UserProfile.time_zone).where(UserProfile.user_id == user_id)) or "Asia/Kolkata"
    local = (at or now()).astimezone(ZoneInfo(tz))
    if in_quiet_hours(local.hour, p.quiet_start, p.quiet_end):
        return False
    sent = await db.scalar(select(func.count()).where(Notification.user_id == user_id, Notification.is_nudge,
                                                      Notification.created_at > now() - timedelta(days=1)))
    if sent >= p.max_nudges_per_day:
        return False
    if not await notify(db, user_id, kind, title, body, link, dedupe):
        return False
    row = await db.scalar(select(Notification).where(Notification.user_id == user_id,
                                                     Notification.dedupe_key == dedupe))
    row.is_nudge = True
    return True
