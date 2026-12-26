"""Shared clients: Redis, rate limiting, event publishing, outbox and audit."""
import asyncio
import json
import uuid
from contextvars import ContextVar
from datetime import datetime
from typing import Any

import redis.asyncio as aioredis
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from .config import get_settings
from .errors import ApiError
from .models import AuditLog, OutboxEvent

# True while working for someone trying the demo. Jobs they cause carry it along, so their AI use is counted apart.
DEMO: ContextVar[bool] = ContextVar("demo", default=False)
_clients: dict[int, aioredis.Redis] = {}


def redis_client() -> aioredis.Redis:
    """One client per event loop; workers create a loop per job."""
    loop_id = id(asyncio.get_running_loop())
    if loop_id not in _clients:
        _clients[loop_id] = aioredis.from_url(get_settings().redis_url, decode_responses=True)
    return _clients[loop_id]


async def close_redis() -> None:
    client = _clients.pop(id(asyncio.get_running_loop()), None)
    if client:
        await client.aclose()


async def rate_limit(key: str, limit: int, window_seconds: int) -> None:
    r = redis_client()
    name = f"rl:{key}"
    async with r.pipeline(transaction=True) as pipe:
        pipe.incr(name)
        pipe.expire(name, window_seconds, nx=True)
        count, _ = await pipe.execute()
    if count > limit:
        raise ApiError(429, "rate_limited", "Too many attempts. Please wait a little and try again.")


def _default(o: Any):
    if isinstance(o, uuid.UUID):
        return str(o)
    if isinstance(o, datetime):
        return o.isoformat()
    raise TypeError(type(o).__name__)


async def publish(user_ids, event: str, data: dict) -> None:
    """Fan an event out to every device of each user. Call only after the change is committed."""
    r = redis_client()
    raw = json.dumps({"type": event, "data": data}, default=_default)
    async with r.pipeline(transaction=False) as pipe:
        for uid in set(user_ids):
            pipe.publish(f"user:{uid}", raw)
        await pipe.execute()


async def enqueue(db: AsyncSession, topic: str, payload: dict, *, dedupe: str | None = None,
                  at: datetime | None = None) -> None:
    if DEMO.get():
        payload = {**payload, "demo": True}
    values = {"id": uuid.uuid4(), "topic": topic, "payload": json.loads(json.dumps(payload, default=_default)),
              "dedupe_key": dedupe}
    if at:
        values["available_at"] = at
    await db.execute(insert(OutboxEvent).values(**values).on_conflict_do_nothing(index_elements=["dedupe_key"]))


def audit(db: AsyncSession, actor: uuid.UUID | None, action: str, target_type: str | None = None,
          target_id: uuid.UUID | None = None, **details) -> None:
    db.add(AuditLog(actor_id=actor, action=action, target_type=target_type, target_id=target_id,
                    details=json.loads(json.dumps(details, default=_default))))
