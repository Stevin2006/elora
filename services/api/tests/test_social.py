import asyncio
import io
import json
import uuid
from contextlib import asynccontextmanager
from datetime import date

import pytest
import websockets
from PIL import Image

from elora import db, jobs

from .conftest import API_PORT, dm, drain, join, say, sql


async def test_post_audiences(family, signup):
    fam, (a, b, c) = await family("Asha", "Bala", "Chitra")
    async def post(**aud):
        return (await a.post("/posts", {"body": "x", "audience": aud}))["id"]
    everyone, direct, private = await post(family_ids=[fam["id"]]), await post(user_ids=[b.id]), await post(only_me=True)
    async def feed(u):
        return {p["id"] for p in (await u.get("/feed"))["items"]}
    assert await feed(a) == {everyone, direct, private}
    assert await feed(b) == {everyone, direct}
    assert await feed(c) == {everyone}
    await c.get(f"/posts/{direct}/comments", expect=404)
    await c.put(f"/posts/{private}/reaction", {"emoji": "❤️"}, expect=404)
    await a.post("/posts", {"body": "x", "audience": {}}, expect=422)  # an audience is never assumed
    outsider = await signup("Zed")
    await a.post("/posts", {"body": "x", "audience": {"user_ids": [outsider.id]}}, expect=404)


async def test_feed_pagination_is_stable(family):
    fam, (a,) = await family("Asha")
    ids = [(await a.post("/posts", {"body": str(i), "audience": {"family_ids": [fam["id"]]}}))["id"] for i in range(7)]
    seen, cursor = [], None
    while True:
        page = await a.get("/feed", limit=3, **({"cursor": cursor} if cursor else {}))
        seen += [p["id"] for p in page["items"]]
        if not (cursor := page["next_cursor"]):
            break
    assert seen == ids[::-1]
    await a.get("/feed", expect=422, cursor="rubbish")


async def test_comments_reactions_and_ownership(family):
    fam, (a, b) = await family("Asha", "Bala")
    p = await a.post("/posts", {"body": "Graduation!", "type": "MILESTONE", "audience": {"family_ids": [fam["id"]]}})
    c = await b.post(f"/posts/{p['id']}/comments", {"body": "Congrats"})
    await a.post(f"/posts/{p['id']}/comments", {"body": "Thanks", "parent_id": c["id"]})
    await b.put(f"/posts/{p['id']}/reaction", {"emoji": "🎉"})
    await b.put(f"/posts/{p['id']}/reaction", {"emoji": "❤️"})
    got = await a.get(f"/posts/{p['id']}")
    assert got["comment_count"] == 2 and got["reactions"] == [{"emoji": "❤️", "count": 1}]
    await b.patch(f"/posts/{p['id']}", {"body": "hacked"}, expect=403)
    await b.delete(f"/posts/{p['id']}", expect=403)
    await a.delete(f"/comments/{c['id']}")
    assert (await a.get(f"/posts/{p['id']}/comments"))[0] | {"created_at": 0, "author": 0} == {
        "id": c["id"], "parent_id": None, "body": "", "mine": False, "deleted": True, "created_at": 0, "author": 0}
    assert (await a.get("/notifications"))["items"][0]["kind"] == "COMMENT"


def jpeg(with_gps=True) -> bytes:
    im, out = Image.new("RGB", (900, 600), "#8B5CF6"), io.BytesIO()
    exif = Image.Exif()
    if with_gps:
        exif[0x010E] = "SECRET-LOCATION"
    im.save(out, "JPEG", exif=exif)
    return out.getvalue()


async def test_media_is_sniffed_and_stripped(family):
    import httpx
    fam, (a, b) = await family("Asha", "Bala")
    mid = await a.upload(jpeg(), "image/jpeg")
    p = await a.post("/posts", {"media_ids": [mid], "audience": {"family_ids": [fam["id"]]}})
    await drain()
    m = (await b.get(f"/posts/{p['id']}"))["media"][0]
    assert m["status"] == "READY" and m["thumb_url"]
    async with httpx.AsyncClient() as c:
        assert b"SECRET-LOCATION" not in (await c.get(m["url"])).content
        assert (await c.get(m["url"].split("?")[0])).status_code == 403  # unsigned access refused
    await b.get(f"/media/{mid}", expect=404)
    await b.post("/posts", {"media_ids": [mid], "audience": {"only_me": True}}, expect=422)
    html = b"<html><script>alert(1)</script></html>"
    up = await a.post("/media/uploads", {"content_type": "image/png", "size_bytes": len(html)})
    async with httpx.AsyncClient() as c:
        await c.put(up["upload_url"], content=html, headers=up["headers"])
    await a.post(f"/media/{up['media_id']}/complete", expect=422)
    await a.post("/media/uploads", {"content_type": "text/html", "size_bytes": 10}, expect=422)
    await a.post("/media/uploads", {"content_type": "image/png", "size_bytes": 10**9}, expect=422)


# ---------------------------------------------------------------- messaging
@asynccontextmanager
async def ws(u):
    async with websockets.connect(f"ws://127.0.0.1:{API_PORT}/ws") as s:
        await s.send(json.dumps({"token": u.token}))
        assert json.loads(await s.recv())["type"] == "ready"
        yield s


async def until(s, kind, timeout=5):
    async with asyncio.timeout(timeout):
        while True:
            m = json.loads(await s.recv())
            if m["type"] == kind:
                return m["data"]


async def test_message_is_stored_before_it_is_announced(family):
    _, (a, b) = await family("Asha", "Bala")
    conv = await dm(a, b)
    async with ws(b) as s:
        sent = await say(a, conv, "Did you eat?")
        event = await until(s, "message.new")
        assert event["message_id"] == sent["id"]
        assert await sql("select 1 from messages where id = :i", i=event["message_id"])
        assert sent["status"] == "sent"
        await s.send(json.dumps({"type": "delivered", "conversation_id": conv, "seq": event["seq"]}))
        await until(s, "receipt")
        assert (await a.get(f"/conversations/{conv}/messages"))["items"][0]["status"] == "delivered"
        await b.post(f"/conversations/{conv}/read", seq=event["seq"])
        assert (await a.get(f"/conversations/{conv}/messages"))["items"][0]["status"] == "read"


async def test_read_receipts_are_reciprocal(family):
    _, (a, b) = await family("Asha", "Bala")
    conv = await dm(a, b)
    m = await say(a, conv, "hello")
    await b.put("/privacy", {**await b.get("/privacy"), "read_receipts": False})
    await b.post(f"/conversations/{conv}/read", seq=m["seq"])
    assert (await a.get(f"/conversations/{conv}/messages"))["items"][0]["status"] == "delivered"


async def test_duplicates_order_and_catch_up(family):
    _, (a, b) = await family("Asha", "Bala")
    conv = await dm(a, b)
    body = {"client_id": uuid.uuid4().hex, "body": "once"}
    rs = await asyncio.gather(*[a.post(f"/conversations/{conv}/messages", body) for _ in range(5)])
    assert len({r["id"] for r in rs}) == 1
    await asyncio.gather(*[say(u, conv, f"{u.name}{i}") for i in range(6) for u in (a, b)])
    page = await b.get(f"/conversations/{conv}/messages")
    seqs = [m["seq"] for m in page["items"]]
    assert seqs == sorted(set(seqs)) and len(seqs) == 13
    missed = await b.get(f"/conversations/{conv}/messages", after_seq=seqs[9])
    assert [m["seq"] for m in missed["items"]] == seqs[10:]


async def test_new_member_does_not_see_earlier_chat(family, signup):
    from .conftest import join
    fam, (a, b) = await family("Asha", "Bala")
    conv = fam["conversation_id"]
    await say(a, conv, "before Chitra")
    c = await signup("Chitra")
    await join(a, c, fam["id"])
    await say(a, conv, "after Chitra")
    assert [m["body"] for m in (await c.get(f"/conversations/{conv}/messages"))["items"]] == ["after Chitra"]
    assert await c.get(f"/conversations/{conv}/search", q="before") == []


async def test_websocket_rejects_bad_token_and_foreign_conversations(family):
    _, (a, b, c) = await family("Asha", "Bala", "Chitra")
    conv = await dm(a, b)
    async with websockets.connect(f"ws://127.0.0.1:{API_PORT}/ws") as s:
        await s.send(json.dumps({"token": "nope"}))
        try:
            await s.recv()
            raise AssertionError("accepted")
        except websockets.ConnectionClosed as e:
            assert e.rcvd.code == 4401
    async with ws(c) as s, ws(b) as other:
        await s.send(json.dumps({"type": "typing", "conversation_id": conv}))
        assert (await until(s, "error"))["code"] == "not_found"
        await say(a, conv, "private")
        await until(other, "message.new")
        await s.send(json.dumps({"type": "ping"}))
        assert json.loads(await s.recv())["type"] == "pong"  # nothing leaked in between


async def test_blocking_stops_contact_both_ways(family):
    _, (a, b) = await family("Asha", "Bala")
    conv = await dm(a, b)
    await b.put(f"/privacy/blocks/{a.id}")
    await a.post(f"/conversations/{conv}/messages", {"client_id": "abcdefgh2", "body": "hi"}, expect=403)
    await b.post(f"/conversations/{conv}/messages", {"client_id": "abcdefgh3", "body": "hi"}, expect=403)
    await a.post("/calls", {"conversation_id": conv}, expect=403)


async def test_edit_delete_poll_pin(family):
    fam, (a, b) = await family("Asha", "Bala")
    conv = fam["conversation_id"]
    m = await say(a, conv, "Trip on Friday")
    await b.patch(f"/messages/{m['id']}", {"body": "x"}, expect=403)
    assert (await a.patch(f"/messages/{m['id']}", {"body": "Trip on Saturday"}))["edited"]
    await a.put(f"/messages/{m['id']}/pinned")
    assert len(await b.get(f"/conversations/{conv}/pinned")) == 1
    await b.delete(f"/messages/{m['id']}", expect=403)
    await a.delete(f"/messages/{m['id']}")
    assert (await b.get(f"/conversations/{conv}/messages"))["items"][0]["body"] == ""
    poll = await a.post(f"/conversations/{conv}/messages", {"client_id": "poll-12345", "poll": {
        "question": "Where?", "options": ["Kochi", "Ooty"]}})
    await b.put(f"/messages/{poll['id']}/vote", {"option": 1})
    await b.put(f"/messages/{poll['id']}/vote", {"option": 0})
    await b.put(f"/messages/{poll['id']}/vote", {"option": 5}, expect=422)
    assert (await a.get(f"/conversations/{conv}/messages"))["items"][-1]["poll"]["votes"] == [1, 0]


# ---------------------------------------------------------------- calls
async def test_call_lifecycle_and_token_scope(family):
    import jwt
    _, (a, b, c) = await family("Asha", "Bala", "Chitra")
    conv = await dm(a, b)
    async with ws(b) as s:
        started = await a.post("/calls", {"conversation_id": conv})
        call = started["call"]
        assert (await until(s, "call.incoming"))["call_id"] == call["id"]
    claims = jwt.decode(started["token"], options={"verify_signature": False})
    assert claims["sub"] == a.id and claims["exp"] - claims["nbf"] <= 600
    assert claims["video"]["room"].startswith("call-") and not claims["video"].get("roomAdmin")
    await a.post("/calls", {"conversation_id": conv}, expect=409)
    await c.post(f"/calls/{call['id']}/join", expect=404)
    assert (await b.post(f"/calls/{call['id']}/join"))["call"]["status"] == "ACTIVE"
    await b.post(f"/calls/{call['id']}/leave")
    done = (await a.get("/calls"))["items"][0]
    assert done["status"] == "ENDED" and done["duration_seconds"] >= 0
    await b.post(f"/calls/{call['id']}/join", expect=409)
    assert (await a.get(f"/conversations/{conv}/messages"))["items"][-1]["kind"] == "CALL"


async def test_unanswered_call_becomes_missed(family):
    _, (a, b) = await family("Asha", "Bala")
    call = (await a.post("/calls", {"conversation_id": await dm(a, b)}))["call"]
    async with db.session() as s:
        await jobs.call_timeout(s, {"call_id": call["id"]})
        await s.commit()
    assert (await b.get("/calls", missed=True))["items"][0]["id"] == call["id"]
    assert (await b.get("/notifications"))["items"][0]["kind"] == "MISSED_CALL"


async def test_recording_needs_everyone_and_pauses_for_newcomers(family):
    fam, (a, b, c) = await family("Asha", "Bala", "Chitra")
    call = (await a.post("/calls", {"conversation_id": fam["conversation_id"]}))["call"]["id"]
    await b.post(f"/calls/{call}/join")
    v = await a.post(f"/calls/{call}/recording", {})
    assert v["recording"]["requested"] and not v["recording"]["active"]
    await a.put(f"/calls/{call}/consent", {"scopes": ["TRANSCRIPTION"]}, expect=422)
    v = await a.put(f"/calls/{call}/consent", {"scopes": ["AUDIO_RECORDING"]})
    assert v["recording"]["waiting_for"] == [b.id]
    v = await b.put(f"/calls/{call}/consent", {"scopes": ["AUDIO_RECORDING", "TRANSCRIPTION"]})
    assert v["recording"]["active"]
    await c.post(f"/calls/{call}/join")
    assert not (await a.get(f"/calls/{call}"))["recording"]["active"]  # paused until Chitra agrees
    await c.put(f"/calls/{call}/consent", {"scopes": ["AUDIO_RECORDING"]})
    assert (await a.get(f"/calls/{call}"))["recording"]["active"]
    await b.put(f"/calls/{call}/consent", {"scopes": []})
    assert not (await a.get(f"/calls/{call}"))["recording"]["active"]


def wav(seconds=1.0) -> bytes:
    import wave

    import numpy as np
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        t = np.arange(int(16000 * seconds))
        w.writeframes((np.sin(t / 8) * 6000).astype(np.int16).tobytes())
    return out.getvalue()


async def recorded_call(a, b, stub, *, scopes_b=("AUDIO_RECORDING", "TRANSCRIPTION", "AI_MEMORY")):
    call = (await a.post("/calls", {"conversation_id": await dm(a, b)}))["call"]["id"]
    await b.post(f"/calls/{call}/join")
    await a.post(f"/calls/{call}/recording", {})
    await a.put(f"/calls/{call}/consent", {"scopes": ["AUDIO_RECORDING", "TRANSCRIPTION", "AI_MEMORY"]})
    await b.put(f"/calls/{call}/consent", {"scopes": list(scopes_b)})
    stub.transcripts = {1: "I will send you the house documents.",
                        2: "I am visiting the dentist in Thrissur on Tuesday."}
    for seconds, u in enumerate((a, b), 1):
        await u.post(f"/calls/{call}/tracks", {"media_id": await u.upload(wav(seconds), "audio/wav"), "offset_ms": 0})
    await a.post(f"/calls/{call}/leave")
    return call


def extraction(said, kind="FOLLOW_UP", content="Bala is visiting the dentist on Tuesday", day="none"):
    """A note that points at the line containing `said`, or at a line that doesn't exist."""
    def reply(body):
        lines = body["messages"][-1]["content"].splitlines()
        return f"{next((x.split('.')[0] for x in lines if said in x), 99)} | {kind} | {day} | {content}"
    return reply


async def test_call_becomes_private_memory_with_provenance(family, stub):
    _, (a, b) = await family("Asha", "Bala")
    stub.replies = [extraction("visiting the dentist in Thrissur"), extraction("words nobody said")]
    call = await recorded_call(a, b, stub)
    await drain()
    t = await a.get(f"/calls/{call}/transcript")
    assert {s["speaker"]["name"] for s in t["segments"]} == {"Asha", "Bala"}
    mems = [await u.get("/memories") for u in (a, b)]
    assert sorted(len(m) for m in mems) == [0, 1]  # the note pointing at no line was dropped
    m = next(m for m in mems if m)[0]
    assert m["sources"][0]["source_type"] == "CALL" and m["extraction_confidence"] == 0.8


async def test_speaker_without_memory_consent_is_never_sent_to_the_model(family, stub):
    _, (a, b) = await family("Asha", "Bala")
    stub.replies = [extraction("house documents")]
    await recorded_call(a, b, stub, scopes_b=("AUDIO_RECORDING", "TRANSCRIPTION"))
    await drain()
    assert len(stub.chats) == 1 and "dentist" not in json.dumps(stub.chats)
    assert await b.get("/memories") == []


async def test_health_memories_need_their_own_consent(family, stub):
    _, (a, b) = await family("Asha", "Bala")
    stub.replies = [extraction("visiting the dentist", kind="HEALTH_UPDATE")] * 2
    await recorded_call(a, b, stub)
    await drain()
    assert await a.get("/memories") == [] and await b.get("/memories") == []


async def test_withdrawing_consent_erases_audio_text_and_memories(family, stub):
    _, (a, b) = await family("Asha", "Bala")
    stub.replies = [extraction("visiting the dentist")] * 2
    call = await recorded_call(a, b, stub)
    await drain()
    assert await a.get("/memories")
    await b.put(f"/calls/{call}/consent", {"scopes": []})
    await drain()
    left = await a.get(f"/calls/{call}/transcript")
    assert [s["speaker"]["name"] for s in left["segments"]] == ["Asha"]
    assert await a.get("/memories") == [] and await b.get("/memories") == []
    assert not await sql("select 1 from call_recordings where speaker_id = :b", b=b.id)
    # Audio that arrives after withdrawal is refused and discarded.
    await b.post(f"/calls/{call}/tracks", {"media_id": await b.upload(wav(), "audio/wav"), "offset_ms": 0}, expect=403)


async def test_search_only_finds_what_the_reader_can_open(family, signup):
    fam, (a, b, c) = await family("Asha", "Bala", "Chitra")
    outsider = await signup("Zoya")
    dm_ab = await dm(a, b)
    await say(a, dm_ab, "marmalade in the DM")
    await say(b, fam["conversation_id"], "marmalade in the family chat")
    await a.post("/posts", {"body": "marmalade for everyone", "audience": {"family_ids": [fam["id"]]}})
    await a.post("/posts", {"body": "marmalade for Bala", "audience": {"user_ids": [b.id]}})
    await a.post("/stories", {"family_id": fam["id"], "title": "Marmalade days", "text": "We made it every winter"})
    await a.post("/stories", {"family_id": fam["id"], "title": "Secret marmalade", "text": "x", "visibility": "PRIVATE"})

    async def hits(u):
        return sorted((h["kind"], h["title"] + h["excerpt"]) for h in await u.get("/search", q="MARMALADE"))
    assert len(await hits(b)) == 5
    assert [h for h in await hits(c) if "DM" in h[1] or "Bala" in h[1] or "Secret" in h[1]] == []
    assert len(await hits(c)) == 3 and await hits(outsider) == []
    assert await a.get("/search", q="100%") == []  # wildcards are literal
    assert any("family chat" in t for _, t in await hits(a))
    await a.put(f"/privacy/blocks/{b.id}")
    assert not any("family chat" in t for _, t in await hits(a))


async def test_person_preferences_are_remembered(family):
    _, (a, b) = await family("Asha", "Bala")
    assert await a.get(f"/people/{b.person}/preferences") == {"nudges": True, "briefings": True}
    await a.put(f"/people/{b.person}/preferences", {"nudges": False, "briefings": True})
    assert (await a.get(f"/people/{b.person}/preferences"))["nudges"] is False
    assert (await b.get(f"/people/{a.person}/preferences"))["nudges"] is True


async def test_call_history_filters_by_kind(family):
    _, (a, b) = await family("Asha", "Bala")
    video = (await a.post("/calls", {"conversation_id": await dm(a, b), "kind": "VIDEO"}))["call"]
    assert [c["id"] for c in (await a.get("/calls", kind="VIDEO"))["items"]] == [video["id"]]
    assert (await a.get("/calls", kind="AUDIO"))["items"] == []


# ---------------------------------------------------------------- calls written down by each person's own choice
async def test_a_chat_switch_writes_down_only_the_side_of_whoever_turned_it_on(family, stub):
    _, (a, b) = await family("Asha", "Bala")
    conv = await dm(a, b)
    seen = await a.patch(f"/conversations/{conv}/settings", {"call_consent": True})
    assert seen["my_call_consent"] and not (await b.get(f"/conversations/{conv}"))["my_call_consent"]
    call = (await a.post("/calls", {"conversation_id": conv}))["call"]
    assert not call["recording"]["mine"]  # nobody has picked up
    theirs = (await b.post(f"/calls/{call['id']}/join"))["call"]["recording"]
    assert theirs["by_choice"] == [a.id] and not theirs["mine"] and not theirs["active"]  # and they can see it
    assert (await a.get(f"/calls/{call['id']}"))["recording"]["mine"]
    stub.transcripts = {1: "I will send you the house documents.", 2: "I am visiting the dentist on Tuesday."}
    stub.replies = [extraction("house documents", kind="COMMITMENT", content="You promised Bala the house documents")]
    await a.post(f"/calls/{call['id']}/tracks", {"media_id": await a.upload(wav(1), "audio/wav"), "offset_ms": 0})
    await b.post(f"/calls/{call['id']}/tracks", {"media_id": await b.upload(wav(2), "audio/wav"), "offset_ms": 0}, expect=403)
    await a.post(f"/calls/{call['id']}/leave")
    await drain()
    said = (await b.get(f"/calls/{call['id']}/transcript"))["segments"]
    assert {s["speaker"]["name"] for s in said} == {"Asha"} and "dentist" not in json.dumps(stub.chats)
    assert [m["content"] for m in await a.get("/memories")] == ["You promised Bala the house documents"]
    assert await b.get("/memories") == []


async def test_the_choice_can_be_dropped_for_one_call_or_for_good(family):
    _, (a, b) = await family("Asha", "Bala")
    conv = await dm(a, b)
    for u in (a, b):
        await u.patch(f"/conversations/{conv}/settings", {"call_consent": True})
    call = (await a.post("/calls", {"conversation_id": conv}))["call"]["id"]
    r = (await b.post(f"/calls/{call}/join"))["call"]["recording"]
    assert set(r["by_choice"]) == {a.id, b.id} and r["mine"]
    r = (await b.put(f"/calls/{call}/consent", {"scopes": []}))["recording"]
    assert r["by_choice"] == [a.id] and not r["mine"]
    await b.post(f"/calls/{call}/leave")
    call = (await b.post("/calls", {"conversation_id": conv}))["call"]["id"]
    await a.patch(f"/conversations/{conv}/settings", {"call_consent": False})
    r = (await a.post(f"/calls/{call}/join"))["call"]["recording"]
    assert r["by_choice"] == [b.id] and not r["mine"]


@pytest.mark.parametrize("path", ["/ws", "/ws/april-voice"])
async def test_a_live_server_answers_the_website_and_the_phone_but_no_other_site(family, monkeypatch, path):
    """Android sends the address it calls as its origin. That is the API's own name, not the website's."""
    from elora.config import get_settings
    _, (a,) = await family("Asha")
    st = get_settings()
    monkeypatch.setattr(st, "elora_env", "production")
    monkeypatch.setattr(st, "web_origin", "https://elora.example")
    host = f"127.0.0.1:{API_PORT}"

    async def first(origin):
        async with websockets.connect(f"ws://{host}{path}", origin=origin) as s:
            await s.send(json.dumps({"token": a.token, "language": "ta-IN"}))
            return json.loads(await s.recv())["type"]
    for origin in ("https://elora.example", f"https://{host}", None):
        assert await first(origin) == "ready"
    for origin in ("https://evil.example", f"https://{host}.evil.example", f"http://{host}", "null"):
        with pytest.raises(websockets.InvalidStatus) as refused:
            await first(origin)
        assert refused.value.response.status_code == 403


async def test_edit_tags_and_translate_only_visible_posts(family, signup, stub):
    fam, (author, b, c) = await family("Author", "Bala", "Chitra")
    outsider = await signup("Outsider")
    body = "We are meeting tomorrow"
    post = await author.post("/posts", {"body": body, "audience": {"family_ids": [fam["id"]]}})
    path = f"/posts/{post['id']}"
    await b.patch(path, {"body": body, "mention_ids": [c.id]}, expect=403)
    edited = await author.patch(path, {"body": body, "mention_ids": [b.id, c.id, b.id]})
    assert {m["id"] for m in edited["mentions"]} == {b.id, c.id}
    await author.patch(path, {"body": "bad", "mention_ids": [outsider.id]}, expect=404)
    assert len((await author.patch(path, {"body": body}))["mentions"]) == 2
    assert not (await author.patch(path, {"body": body, "mention_ids": []}))["mentions"]
    await outsider.post(path + "/translate", {"language": "ta-IN"}, expect=404)
    assert not stub.translated
    assert await b.post(path + "/translate", {"language": "ta-IN"}) == f"[ta-IN] {body}"
    assert (await b.get(path))["body"] == body


async def test_branch_exclusion_and_same_gender_parents(family, signup):
    fam, (author, other) = await family("Child", "Other")
    mother = await signup("Mother", birth=date(1960, 1, 1))
    partner = await signup("Partner", birth=date(1962, 1, 1))
    for parent in (mother, partner):
        await join(author, parent, fam["id"])
    for anchor, person, relation in [(author, mother, "PARENT"), (mother, partner, "SPOUSE")]:
        await author.post("/relationships", {"family_id": fam["id"], "anchor_person_id": anchor.person,
                          "relation": relation, "person_id": person.person, "also_parent": True})
    tree = await author.get("/relationships/tree")
    assert {n["id"] for n in tree["nodes"] if n["generation"] == 1} == {mother.person, partner.person}
    overlap = await author.post("/families", {"name": "Other family"})
    await join(author, mother, overlap["id"])
    post = await author.post("/posts", {"body": "Surprise", "mention_ids": [mother.id],
                             "audience": {"family_ids": [fam["id"], overlap["id"]], "hide_branches": ["MATERNAL"]}})
    path = f"/posts/{post['id']}"
    await mother.get(path, expect=404)
    await partner.get(path, expect=404)
    await other.get(path)


async def test_a_branch_the_tree_does_not_know_cannot_be_hidden(family, signup):
    """Without the parent's gender nobody counts as that side, and the post would reach exactly who it should miss."""
    fam, (author, other) = await family("Child", "Other")
    parent = await signup("Parent", birth=date(1960, 1, 1), gender="UNSPECIFIED")
    await join(author, parent, fam["id"])
    await author.post("/relationships", {"family_id": fam["id"], "anchor_person_id": author.person,
                      "relation": "PARENT", "person_id": parent.person})
    r = await author.post("/posts", {"body": "Surprise", "audience": {"family_ids": [fam["id"]],
                          "hide_branches": ["MATERNAL"]}}, expect=422)
    assert "mother" in r["error"]["message"]
    assert not (await parent.get("/feed"))["items"] and not (await other.get("/feed"))["items"]
