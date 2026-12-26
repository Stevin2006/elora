"""Authenticated event stream. Writes go through REST; this carries fan-out, typing, receipts and presence."""
import asyncio
import contextlib
import json
import logging
import uuid

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from ..april import provider
from ..april.voice import AprilTalk, ReconnectTalk, RehearsalTalk, VoiceSession
from ..authz import member_ids, require_member, require_person
from ..config import get_settings
from ..db import session
from ..deps import authenticate
from ..errors import ApiError, not_found
from ..infra import publish, redis_client
from ..models import UserProfile
from ..observability import WS_CONNECTIONS
from .conversations import advance

router = APIRouter()
log = logging.getLogger("elora.ws")
PRESENCE_TTL = 45


def known_origin(origin: str | None, host: str | None) -> bool:
    """The website, or the address that was called: Android names that one as its origin, and it isn't the website's."""
    return not origin or origin == get_settings().web_origin or (bool(host) and origin == f"https://{host}")


async def ws_authenticate(ws: WebSocket):
    """The token travels in the first frame, never in the URL where proxies would log it."""
    if not get_settings().is_dev and not known_origin(ws.headers.get("origin"), ws.headers.get("host")):
        await ws.close(4403)
        return None
    await ws.accept()
    try:
        first = json.loads(await asyncio.wait_for(ws.receive_text(), 10))
        async with session() as db:
            return await authenticate(db, first["token"]), first
    except (TimeoutError, ValueError, KeyError, TypeError, ApiError):
        with contextlib.suppress(RuntimeError):
            await ws.close(4401)
    except WebSocketDisconnect:
        pass
    return None


@router.websocket("/ws")
async def events(ws: WebSocket):
    auth = await ws_authenticate(ws)
    if not auth:
        return
    viewer, _ = auth
    r = redis_client()
    pubsub = r.pubsub()
    await pubsub.subscribe(f"user:{viewer.id}")
    await r.set(f"presence:{viewer.id}", "1", ex=PRESENCE_TTL)
    WS_CONNECTIONS.inc()
    await ws.send_json({"type": "ready", "data": {"heartbeat_seconds": 20}})

    async def outbound():
        async for item in pubsub.listen():
            if item["type"] != "message":
                continue
            await ws.send_text(item["data"])
            if json.loads(item["data"])["type"] == "session.ended":
                await ws.close(4401)
                return

    async def inbound():
        while True:
            try:
                # Clients ping every 20 s; silence means the connection is dead.
                msg = json.loads(await asyncio.wait_for(ws.receive_text(), PRESENCE_TTL))
                kind = msg.get("type")
                if kind == "ping":
                    async with session() as db:
                        await authenticate(db, msg["token"]) if msg.get("token") else None
                    await r.set(f"presence:{viewer.id}", "1", ex=PRESENCE_TTL)
                    await ws.send_json({"type": "pong", "data": {}})
                elif kind in ("typing", "delivered"):
                    cid = uuid.UUID(msg["conversation_id"])
                    async with session() as db:
                        conv, _m = await require_member(db, viewer.id, cid)
                        if kind == "typing":
                            await publish([u for u in await member_ids(db, cid) if u != viewer.id], "typing",
                                          {"conversation_id": cid, "user_id": viewer.id})
                        else:
                            await advance(db, viewer.id, conv, int(msg["seq"]), read=False)
            except (ValueError, KeyError, TypeError, AttributeError):
                await ws.send_json({"type": "error", "data": {"code": "bad_frame"}})
            except ApiError as exc:
                if exc.status == 401:
                    await ws.close(4401)
                    return
                await ws.send_json({"type": "error", "data": {"code": exc.code}})

    tasks = [asyncio.create_task(outbound()), asyncio.create_task(inbound())]
    try:
        done, _pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for t in done:
            if (exc := t.exception()) and not isinstance(exc, (WebSocketDisconnect, TimeoutError, RuntimeError)):
                log.warning("ws ended", extra={"fields": {"error": type(exc).__name__}})
    finally:
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await pubsub.unsubscribe()
        await pubsub.aclose()
        WS_CONNECTIONS.dec()
        with contextlib.suppress(RuntimeError, WebSocketDisconnect):
            await ws.close()





async def _talk(me: uuid.UUID, first: dict) -> AprilTalk:
    """April by default; a private talk about a disagreement, or a rehearsal, when the client asks for one."""
    def ident(key: str) -> uuid.UUID | None:
        try:
            return uuid.UUID(str(first[key])) if first.get(key) else None
        except ValueError:
            raise not_found("Conversation") from None
    if first.get("topic") == "RECONNECT":
        if person := ident("person_id"):
            async with session() as db:
                await require_person(db, me, person)
        return ReconnectTalk(person)
    if first.get("topic") == "REHEARSAL":
        if not (sid := ident("session_id")):
            raise not_found("Practice session")
        return RehearsalTalk(sid)
    return AprilTalk()


@router.websocket("/ws/april-voice")
async def april_voice(ws: WebSocket):
    auth = await ws_authenticate(ws)
    if not auth:
        return
    viewer, first = auth
    if not provider.enabled():
        await ws.send_json({"type": "error", "code": "ai_not_configured",
                            "message": "April's voice needs a Sarvam AI key on this server."})
        await ws.close(4503)
        return
    language = first.get("language") if first.get("language") in provider.SPOKEN else "en-IN"
    async with session() as db:
        second = await db.scalar(select(UserProfile.second_language).where(UserProfile.user_id == viewer.id))
    lock = asyncio.Lock()

    async def send_json(data: dict) -> None:
        async with lock:
            await ws.send_text(json.dumps(data, ensure_ascii=False))

    async def send_bytes(data: bytes) -> None:
        async with lock:
            await ws.send_bytes(data)

    try:
        voice = VoiceSession(viewer.id, language, send_json, send_bytes, await _talk(viewer.id, first), second)
        await voice.open()
    except ApiError as exc:
        await send_json({"type": "error", "code": exc.code, "message": exc.message})
        await ws.close(4404)
        return
    listening = asyncio.create_task(voice.listen())
    try:
        while True:
            msg = await asyncio.wait_for(ws.receive(), 120)
            if msg["type"] == "websocket.disconnect":
                break
            try:
                if msg.get("bytes") is not None:
                    await voice.feed(msg["bytes"])
                else:
                    data = json.loads(msg["text"])
                    if data.get("type") == "end":
                        break
                    await voice.on_client(data)
            except (ValueError, KeyError, TypeError, AttributeError):
                await send_json({"type": "error", "code": "bad_frame", "message": "That audio couldn't be read."})
    except (TimeoutError, WebSocketDisconnect, RuntimeError):
        pass
    finally:
        await voice.close()
        listening.cancel()
        await asyncio.gather(listening, return_exceptions=True)
        with contextlib.suppress(RuntimeError, WebSocketDisconnect):  # they may have left already
            await ws.close()
