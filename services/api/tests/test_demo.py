"""Trying Elora without an account: a private copy of the invented family that leaves nothing behind."""
import uuid

import pytest

from elora import storage
from elora.april import provider
from elora.config import get_settings
from elora.infra import DEMO, redis_client

from .conftest import User, drain, sql


@pytest.fixture
async def visit(http, monkeypatch):
    await redis_client().flushdb()
    monkeypatch.setattr(get_settings(), "demo_visits_per_day", 50)

    async def make() -> User:
        r = await http.post("/api/v1/auth/demo")
        assert r.status_code == 201, r.text
        return User(http, r.json(), "Ananya", "")
    yield make
    await sql("insert into outbox_events (id, topic, payload) select gen_random_uuid(), 'demo.delete', "
              "jsonb_build_object('demo_id', demo_id) from users where demo_id is not null group by demo_id")
    await drain()


async def test_it_is_closed_unless_the_server_opens_it(http):
    assert (await http.get("/api/v1/auth/demo")).json() == {"available": False}
    assert (await http.post("/api/v1/auth/demo")).status_code == 404


async def test_a_visitor_is_ananya_in_a_full_family(http, visit):
    assert (await http.get("/api/v1/auth/demo")).json() == {"available": True}
    a = await visit()
    me = await a.get("/users/me")
    assert me["display_name"] == "Ananya Suresh" and me["onboarded"] and me["demo_until"]
    assert {f["name"] for f in await a.get("/families")} == {"Iyer Family", "Menon Tharavad"}
    feed = (await a.get("/feed"))["items"]
    assert len(feed) > 5 and any(p["media"] for p in feed)
    await drain()
    assert (await a.get("/search", q="Coonoor"))


async def test_words_already_known_cost_no_requests(visit, stub, monkeypatch):
    sizes, real = [], provider.embed

    async def count(texts, **kw):
        sizes.append(len(texts))
        return await real(texts, **kw)
    monkeypatch.setattr(provider, "embed", count)
    await visit()
    await drain()
    first = len(sizes)
    assert 0 < first < 8
    await visit()
    await drain()
    assert len(sizes) == first
    [[bare]] = await sql("select count(*) from search_documents where embedding is null")
    assert bare == 0


async def test_copies_and_real_accounts_never_meet(visit, signup):
    a, b, real = await visit(), await visit(), await signup("Outsider")
    names = [(await u.get("/users/me"))["username"] for u in (a, b, real)]
    assert len(set(names)) == 3
    everyone = [a, b, real]
    for i, u in enumerate(everyone):
        for j, name in enumerate(names):
            if i != j:
                assert name not in str(await u.get("/relationships/search", q=name))
                await u.put(f"/friends/{everyone[j].id}", expect=404)
                await u.post("/conversations/direct", {"user_id": everyone[j].id}, expect=404)


async def test_what_reaches_outside_needs_an_account(visit, family):
    a = await visit()
    mine = (await a.get("/families"))[0]["id"]
    refused = await a.post(f"/families/{mine}/invitations", {}, expect=403)
    assert refused["error"]["code"] == "not_in_demo"
    fam, (host,) = await family("Asha")
    token = (await host.post(f"/families/{fam['id']}/invitations", {}))["token"]
    await a.post("/families/invitations/preview", {"token": token}, expect=403)
    await a.post("/families/invitations/accept", {"token": token}, expect=403)
    lang = await a.get("/users/me/languages")
    await a.put("/users/me/languages", {**lang, "translate_messages": True, "translate_voice": True}, expect=403)
    await a.post("/users/me/translation-voice/phrase", expect=403)
    await a.post("/media/uploads", {"content_type": "video/mp4", "size_bytes": 16 * 1024 * 1024}, expect=422)


async def test_leaving_deletes_everything(visit, signup):
    real = await signup("Stays")
    before = {t: (await sql(f"select count(*) from {t}"))[0][0] for t in
              ("users", "persons", "family_networks", "conversations", "messages", "media_assets", "posts", "stories",
               "search_documents", "memories", "family_events")}
    a = await visit()
    await drain()
    await a.post("/families", {"name": "Made in the demo"})
    keys = [k for [k] in await sql("select object_key from media_assets m join users u on u.id = m.owner_id "
                                   "where u.demo_id is not null")]
    assert len(keys) > 15 and await storage.head(keys[0])
    await a.post("/auth/logout")
    await drain()
    await a.get("/users/me", expect=401)
    after = {t: (await sql(f"select count(*) from {t}"))[0][0] for t in before}
    assert after == before
    with pytest.raises(provider.ApiError):
        await storage.head(keys[0])
    assert (await real.get("/users/me"))["demo_until"] is None


async def test_a_copy_ends_after_a_day(visit):
    from elora import db, jobs
    a, b = await visit(), await visit()
    await drain()
    await sql("update users set created_at = now() - interval '25 hours' where demo_id = "
              "(select demo_id from users where id = :i)", i=uuid.UUID(a.id))
    async with db.session() as s:
        await jobs.hourly(s)
    await drain()
    await a.get("/users/me", expect=401)
    assert await b.get("/users/me")


async def test_visits_a_day_are_limited(http, visit, monkeypatch):
    await visit()
    monkeypatch.setattr(get_settings(), "demo_visits_per_day", 1)
    r = await http.post("/api/v1/auth/demo")
    assert r.status_code == 429 and r.json()["error"]["code"] == "demo_full"


async def test_demo_visitors_share_their_own_ai_limit(visit, signup, monkeypatch, stub):
    a, real = await visit(), await signup("Asha")
    await drain()
    monkeypatch.setattr(get_settings(), "demo_daily_ai_limit", 0)
    r = await a.http.post("/api/v1/april/ask/stream", json={"text": "Who is Kamala?"},
                          headers={"authorization": f"Bearer {a.token}"})
    assert "today's limit for the demo" in r.text
    calls = len(stub.chats)
    r = await real.http.post("/api/v1/april/ask/stream", json={"text": "Who is Kamala?"},
                             headers={"authorization": f"Bearer {real.token}"})
    assert "limit" not in r.text and len(stub.chats) > calls


async def test_jobs_a_visitor_causes_count_as_the_demo(visit):
    a = await visit()
    await drain()
    chat = next(c for c in await a.get("/conversations") if c["type"] == "DIRECT")
    await a.post(f"/conversations/{chat['id']}/messages", {"client_id": uuid.uuid4().hex, "body": "See you on Sunday"})
    rows = await sql("select payload from outbox_events where status = 'PENDING' and topic in ('index', 'chat.settled')")
    assert rows and all(p["demo"] for [p] in rows)
    assert not DEMO.get()


async def test_custom_written_moment_in_each_demo_family(visit):
    user = await visit()
    user.person = (await user.get("/users/me"))["person_id"]
    for family in await user.get("/families"):
        tree = await user.get("/relationships/tree", family_id=family["id"])
        relative = next(n for n in tree["nodes"] if n["id"] != user.person)
        story = await user.post("/stories", {"title": "My own moment", "text": "We walked back in the rain.",
                                "family_id": family["id"], "category": "PERSONAL_EXPERIENCE",
                                "narrator_person_id": user.person, "tag_person_ids": [relative["id"]]})
        assert (await user.get(f"/stories/{story['id']}"))["text"] == "We walked back in the rain."
