"""Notifications for a closed phone. Google is played by a small server here, with the answers its documentation gives."""
import base64
import json
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from elora import phones
from elora.config import get_settings

from .conftest import dm, drain, say, sql

KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
PEM = KEY.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()


@pytest.fixture
async def google(monkeypatch):
    import httpx
    sent, asked, answers = [], [], {}

    def answer(r: httpx.Request) -> httpx.Response:
        if r.url.path == "/token":
            form = dict(p.split("=") for p in r.content.decode().split("&"))
            claim = jwt.decode(form["assertion"], KEY.public_key(), algorithms=["RS256"], audience="https://google.test/token")
            assert claim["iss"] == "elora@test" and claim["scope"].endswith("firebase.messaging")
            asked.append(claim)
            return httpx.Response(200, json={"access_token": "ya29", "expires_in": 3600})
        assert r.url.path == "/v1/projects/elora-test/messages:send" and r.headers["authorization"] == "Bearer ya29"
        m = json.loads(r.content)["message"]
        sent.append(m)
        return answers.get(m["token"], httpx.Response(200, json={"name": "x"}))
    real = httpx.AsyncClient
    monkeypatch.setattr(phones, "httpx", SimpleNamespace(  # only this module: April has her own stand-in
        AsyncClient=lambda **k: real(transport=httpx.MockTransport(answer), **k), Response=httpx.Response))
    monkeypatch.setattr(phones, "_token", ("", "", 0.0))
    account = {"type": "service_account", "project_id": "elora-test", "client_email": "elora@test", "private_key": PEM,
               "token_uri": "https://google.test/token"}
    monkeypatch.setattr(get_settings(), "firebase_service_account", base64.b64encode(json.dumps(account).encode()).decode())
    monkeypatch.setattr(get_settings(), "firebase_url", "https://google.test")
    google.answers, google.asked = answers, asked
    return sent


async def phone(u, token):
    await u.post("/users/me/devices", {"platform": "android", "push_token": token}, expect=201)


async def test_a_message_reaches_the_closed_phone_without_its_words(family, google):
    _, (a, b) = await family("Asha", "Bala")
    conv = await dm(a, b)
    await phone(a, "phone-of-asha")
    await phone(b, "phone-of-bala")
    await say(a, conv, "The doctor said it is nothing serious")
    await drain()
    assert [m["token"] for m in google] == ["phone-of-bala"]  # not the one who wrote it
    m = google[0]
    assert m["data"] == {"link": f"/messages/{conv}", "kind": "message"} and "Asha" in m["notification"]["title"]
    assert "doctor" not in json.dumps(m) and m["android"]["priority"] == "HIGH"
    assert m["android"]["notification"]["channel_id"] == "messages"


async def test_no_sound_for_what_is_read_muted_deleted_or_signed_out(family, google):
    _, (a, b) = await family("Asha", "Bala")
    conv = await dm(a, b)
    await phone(b, "phone-of-bala")
    m = await say(a, conv, "one")
    await b.post(f"/conversations/{conv}/read", seq=m["seq"])
    await drain()
    m = await say(a, conv, "two")
    await a.delete(f"/messages/{m['id']}")
    await drain()
    await b.patch(f"/conversations/{conv}/settings", {"muted": True})
    await say(a, conv, "three")
    await drain()
    await b.patch(f"/conversations/{conv}/settings", {"muted": False})
    assert google == []
    await say(a, conv, "four")
    await b.post("/auth/logout")
    await drain()
    assert google == []


async def test_a_call_rings_the_phone_and_a_missed_one_takes_its_place(family, google):
    _, (a, b) = await family("Asha", "Bala")
    conv = await dm(a, b)
    await phone(b, "phone-of-bala")
    from elora import db, jobs
    call = (await a.post("/calls", {"conversation_id": conv}))["call"]["id"]
    async with db.session() as s:
        await jobs.push_call(s, {"call_id": call})
    ring = google[0]
    assert ring["notification"]["title"] == "Asha is calling" and ring["data"]["link"] == f"/call/{call}"
    assert ring["android"]["notification"]["channel_id"] == "calls" and ring["android"]["ttl"] == "40s"
    await a.post(f"/calls/{call}/leave")  # the caller gives up before it rings out
    google.clear()
    await drain()
    missed = [m for m in google if m["notification"]["title"] == "Missed call from Asha"]
    assert len(missed) == 1 and missed[0]["android"]["notification"]["tag"] == ring["android"]["notification"]["tag"]
    assert not [m for m in google if "is calling" in m["notification"]["title"]]  # too late to ring


async def test_a_removed_app_is_forgotten_and_a_failure_is_tried_again(family, google):
    import httpx

    from elora import db
    _, (a, b) = await family("Asha", "Bala")
    await phone(b, "phone-removed")
    test = globals()["google"]
    test.answers["phone-removed"] = httpx.Response(404, json={"error": {"details": [{"errorCode": "UNREGISTERED"}]}})
    import uuid
    async with db.session() as s:
        await phones.push(s, [uuid.UUID(b.id)], "Hello", "", "/")
    assert await sql("select count(*) from user_devices where user_id=:i", i=b.id) == [(0,)]
    await phone(b, "phone-of-bala")
    test.answers["phone-of-bala"] = httpx.Response(503, text="later")
    async with db.session() as s:
        with pytest.raises(RuntimeError):
            await phones.push(s, [uuid.UUID(b.id)], "Hello", "", "/")
    assert await sql("select count(*) from user_devices where user_id=:i", i=b.id) == [(1,)]
    assert len(test.asked) == 1  # Google's pass is reused


async def test_without_firebase_nothing_is_sent(family, google, monkeypatch):
    monkeypatch.setattr(get_settings(), "firebase_service_account", "")
    _, (a, b) = await family("Asha", "Bala")
    await phone(b, "phone-of-bala")
    await say(a, await dm(a, b), "hello")
    await drain()
    assert google == []
