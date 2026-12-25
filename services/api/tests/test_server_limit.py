"""One daily limit for everyone together, so a public link can't run up a bill."""
import asyncio
import json

import httpx
import pytest
import websockets

from elora import jobs
from elora.april import provider, voice
from elora.config import get_settings
from elora.infra import redis_client

from .conftest import API_PORT, dm, drain, say, sql
from .test_translation import allow, last
from .test_voice_heritage import QUIET, talk


@pytest.fixture
async def limit(monkeypatch):
    for key in await redis_client().keys("ai-server:*"):
        await redis_client().delete(key)

    def set_to(n):
        monkeypatch.setattr(get_settings(), "server_daily_ai_limit", n)
    return set_to


async def used() -> int:
    keys = await redis_client().keys("ai-server:*")
    return int(await redis_client().get(keys[0])) if keys else 0


async def test_every_kind_of_request_counts_and_nothing_is_sent_past_the_limit(limit, monkeypatch):
    limit(4)
    await provider.chat([{"role": "user", "content": "hi"}])
    await provider.embed(["hi"])
    [t async for t in provider.chat_stream([{"role": "user", "content": "hi"}])]
    [b async for b in provider.speak_stream("hi", "en-IN")]
    assert await used() == 4
    sent = []
    real, stream = httpx.AsyncClient.request, httpx.AsyncClient.stream
    monkeypatch.setattr(httpx.AsyncClient, "request", lambda self, *a, **k: sent.append(a) or real(self, *a, **k))
    monkeypatch.setattr(httpx.AsyncClient, "stream", lambda self, *a, **k: sent.append(a) or stream(self, *a, **k))

    async def drink(gen):
        return [x async for x in gen]
    for call in (provider.chat([{"role": "user", "content": "hi"}]), provider.embed(["hi"]), provider.detect("hi"),
                 provider.translate("hi", "en-IN", "ta-IN"), provider.transcribe(b"x", "audio/wav"),
                 provider.cloner().speak_like(b"x", "hi", "en-IN"), provider.cloner().create(b"x", "audio/wav", "en-IN"),
                 drink(provider.chat_stream([{"role": "user", "content": "hi"}])),
                 drink(provider.speak_stream("hi", "en-IN"))):
        with pytest.raises(provider.ApiError) as e:
            await call
        assert e.value.code == provider.SERVER_LIMIT and "tomorrow" in e.value.message
    assert sent == []


async def test_a_voice_can_still_be_deleted_at_the_limit(limit):
    limit(1)
    await provider.embed(["hi"])
    try:
        await provider.cloner().delete("gone")
    except provider.ApiError as exc:  # the stand-in may not know this voice, but the request must have been made
        assert exc.code != provider.SERVER_LIMIT


async def test_no_limit_counts_nothing(limit):
    limit(0)
    await provider.embed(["hi"])
    assert await used() == 0


async def test_translation_waits_for_tomorrow_and_chats_go_on(family, limit):
    _, (a, b) = await family("Asha", "Bala")
    await allow(a)
    await allow(b, language="ta-IN")
    conv = await dm(a, b)
    await drain()
    limit(await used() + 1)
    await provider.embed(["hi"])
    await say(a, conv, "Good morning")
    [ev] = [i for i in await sql("select id from outbox_events where topic = 'message.translate' and status <> 'DONE'")]
    for _ in range(8):  # more often than a failing job may be tried
        await sql("update outbox_events set status = 'DISPATCHED' where id = :i", i=ev[0])
        assert await jobs.process(ev[0]) == "PENDING"
    [row] = await sql("select attempts, available_at from outbox_events where id = :i", i=ev[0])
    assert row[0] == 0 and row[1] >= provider.next_day()
    got = await last(b, conv)
    assert got["body"] == "Good morning" and not got.get("translation")
    limit(0)
    await drain()
    assert (await last(b, conv))["translation"]


async def told(ws) -> dict:
    while True:
        raw = await asyncio.wait_for(ws.recv(), 10)
        if isinstance(raw, str) and (e := json.loads(raw))["type"] == "error":
            return e


async def test_voice_says_why_it_stops(family, limit, stub):
    _, (a,) = await family("Asha")
    limit(1)
    await provider.embed(["hi"])
    async with websockets.connect(f"ws://127.0.0.1:{API_PORT}/ws/april-voice") as ws:
        await ws.send(json.dumps({"token": a.token, "language": "en-IN"}))
        assert (await told(ws))["code"] == provider.SERVER_LIMIT
    assert stub.stt_connections == 0


async def test_an_open_voice_line_uses_up_the_limit_too(family, limit, stub, monkeypatch):
    _, (a,) = await family("Asha")
    monkeypatch.setattr(voice, "LISTENED_MINUTE", len(QUIET))
    limit(3)
    async with talk(a) as c:
        for _ in range(3):
            await c.ws.send(QUIET)
        await c.wait(lambda e: e.get("code") == provider.SERVER_LIMIT)
        await c.wait(lambda e: e.get("state") == "ENDED")
