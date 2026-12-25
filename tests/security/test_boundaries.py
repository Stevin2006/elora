"""Black-box checks against the running, seeded stack: what an outsider gets when they already know the ids.

    scripts/reset-login-limits.sh && scripts/dev.sh pytest tests/security -q

Finer-grained rules (consent, erasure, AI retrieval) are covered in services/api/tests.
"""
import base64
import hashlib
import hmac
import json
import os
import time
import uuid
from pathlib import Path

import httpx
import pytest
import websockets.sync.client as wsc

API = os.environ.get("ELORA_API", "http://localhost:8000")
WEB = os.environ.get("ELORA_WEB", "http://localhost:3000")
DEMO = json.loads((Path(__file__).parents[2] / "database/seeds/demo_accounts.json").read_text())


def client(who: str) -> httpx.Client:
    r = httpx.post(f"{API}/api/v1/auth/login", json={"identifier": f"{who}@example.com", "password": DEMO["password"]})
    assert r.status_code == 200, r.text
    return httpx.Client(base_url=f"{API}/api/v1", headers={"authorization": f"Bearer {r.json()['access_token']}"})


@pytest.fixture(scope="module")
def insider():
    return client("ananya")


@pytest.fixture(scope="module")
def outsider():
    return client("anjali")  # a cousin by blood, in none of these families


@pytest.fixture(scope="module")
def ids(insider, outsider):
    theirs = {f["id"] for f in outsider.get("/families").json()}
    family = next(f for f in insider.get("/families").json() if f["id"] not in theirs)
    chat = next(c for c in insider.get("/conversations").json() if c["family_id"] == family["id"])
    dm = next(c for c in insider.get("/conversations").json() if c["family_id"] is None)
    calls = insider.get("/calls").json()["items"]
    posts = [p for p in insider.get("/feed").json()["items"]]
    media = next(m for p in posts for m in p["media"])
    return {"family": family["id"], "chat": chat["id"], "dm": dm["id"], "call": next(c for c in calls if c["has_transcript"])["id"],
            "post": posts[0]["id"], "story": insider.get("/stories").json()[0]["id"], "media": media["id"],
            "message": insider.get(f"/conversations/{dm['id']}/messages").json()["items"][0]["id"]}


READS = ["/families/{family}/members", "/families/{family}/invitations", "/conversations/{chat}", "/conversations/{chat}/messages",
         "/conversations/{dm}/messages", "/calls/{call}", "/calls/{call}/transcript", "/posts/{post}", "/posts/{post}/comments",
         "/stories/{story}", "/media/{media}"]


@pytest.mark.parametrize("path", READS)
def test_an_outsider_who_knows_the_id_is_refused(path, ids, insider, outsider):
    url = path.format(**ids)
    if "/media/" not in path:  # media looked up by id is for its owner alone; relatives get signed links in posts
        assert insider.get(url).status_code in (200, 403), "the id in this test must be real"
    r = outsider.get(url)
    assert r.status_code in (403, 404), r.text[:200]
    assert set(r.json()) == {"error"}


@pytest.mark.parametrize(("method", "path", "body"), [
    ("POST", "/conversations/{chat}/messages", {"client_id": str(uuid.uuid4()), "body": "hi", "media_ids": [], "voice": False}),
    ("PATCH", "/messages/{message}", {"body": "changed"}), ("DELETE", "/messages/{message}", None),
    ("POST", "/calls/{call}/join", None), ("DELETE", "/calls/{call}/recording", None), ("DELETE", "/posts/{post}", None),
    ("DELETE", "/stories/{story}", None), ("POST", "/calls", {"conversation_id": "{dm}", "kind": "AUDIO"}),
    ("POST", "/families/{family}/invitations", {"person_id": None, "contact": None, "max_uses": 1, "expires_in_days": 7}),
])
def test_an_outsider_cannot_change_anything(method, path, body, ids, outsider):
    body = {k: v.format(**ids) if isinstance(v, str) else v for k, v in body.items()} if body else None
    r = outsider.request(method, path.format(**ids), json=body)
    assert r.status_code in (403, 404), f"{r.status_code} {r.text[:200]}"


def test_every_api_route_needs_a_sign_in():
    spec = httpx.get(f"{API}/openapi.json").json()
    allowed = {p for p in spec["paths"] if p.startswith("/api/v1/auth/")} | {"/health"}
    bad = []
    with httpx.Client(base_url=API) as c:
        for path, ops in spec["paths"].items():
            if path in allowed:
                continue
            url = path
            for part in [p for p in path.split("/") if p.startswith("{")]:
                url = url.replace(part, str(uuid.uuid4()))
            for method in ops:
                if (s := c.request(method.upper(), url, json={}).status_code) != 401:
                    bad.append((method, path, s))
    assert bad == []


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def test_forged_and_unsigned_tokens_are_refused(insider):
    me = insider.get("/users/me").json()["id"]
    claims = _b64(json.dumps({"sub": me, "sid": str(uuid.uuid4()), "exp": int(time.time()) + 900}).encode())
    unsigned = f"{_b64(json.dumps({'alg': 'none', 'typ': 'JWT'}).encode())}.{claims}."
    head = f"{_b64(json.dumps({'alg': 'HS256', 'typ': 'JWT'}).encode())}.{claims}"
    guessed = f"{head}.{_b64(hmac.new(b'secret', head.encode(), hashlib.sha256).digest())}"
    for token in (unsigned, guessed, "x"):
        assert httpx.get(f"{API}/api/v1/users/me", headers={"authorization": f"Bearer {token}"}).status_code == 401


def test_the_event_socket_needs_a_token_in_its_first_frame():
    with wsc.connect(API.replace("http", "ws") + "/ws?token=ignored") as ws:
        ws.send(json.dumps({"token": "wrong"}))
        with pytest.raises(Exception) as closed:
            while True:
                ws.recv(timeout=5)
        assert closed.value.rcvd.code == 4401


def test_media_links_are_signed_and_expire(insider):
    photo = next(m for p in insider.get("/feed").json()["items"] for m in p["media"])
    assert "Signature" in photo["url"] and "Expires" in photo["url"]
    assert httpx.get(photo["url"]).status_code == 200
    assert httpx.get(photo["url"].split("?")[0]).status_code == 403


def test_other_sites_cannot_use_the_session_cookie_or_read_the_api():
    r = httpx.post(f"{WEB}/session/refresh", headers={"origin": "https://evil.example"}, json={})
    assert r.status_code == 403
    r = httpx.post(f"{WEB}/session/login", headers={"origin": WEB}, json={"identifier": "ananya@example.com", "password": DEMO["password"]})
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie and "refresh" not in r.json()
    pre = httpx.options(f"{API}/api/v1/feed", headers={"origin": "https://evil.example", "access-control-request-method": "GET"})
    assert "access-control-allow-origin" not in pre.headers


def test_an_unknown_account_looks_like_a_wrong_password():
    answers = [httpx.post(f"{API}/api/v1/auth/login", json={"identifier": i, "password": "not-the-password"})
               for i in ("nobody.here@example.com", "vikram@example.com")]
    assert answers[0].status_code == answers[1].status_code == 401
    assert answers[0].json()["error"]["message"] == answers[1].json()["error"]["message"]


def test_guessing_a_password_is_slowed_down():
    who = f"{uuid.uuid4().hex}@example.com"
    codes = [httpx.post(f"{API}/api/v1/auth/login", json={"identifier": who, "password": "guess-guess"}).status_code for _ in range(11)]
    assert codes == [401] * 10 + [429]


def test_april_does_not_find_what_the_reader_cannot_open(insider, outsider):
    # The secrets are words the question doesn't contain, since a model may repeat the question.
    for text, secret in (("When is the housewarming?", "Lake View"), ("What did Kamala say about her knee?", "ten minutes")):
        known = {s["id"] for s in insider.post("/april/ask", json={"text": text}).json()["sources"]}
        r = outsider.post("/april/ask", json={"text": text}).json()
        assert known and not known & {s["id"] for s in r["sources"]}
        assert secret not in r["body"]
