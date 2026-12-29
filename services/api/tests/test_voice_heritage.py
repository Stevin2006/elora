import asyncio
import io
import json
import struct
from contextlib import asynccontextmanager

import numpy as np
import websockets
from PIL import Image

from elora.april import emotion, voice

from .conftest import API_PORT, PASSWORD, dm, drain, say, sql
from .test_social import wav

LOUD = (np.sin(np.arange(1600) / 6) * 9000).astype(np.int16).tobytes()
QUIET = bytes(3200)


class Client:
    def __init__(self, ws):
        self.ws, self.events, self.audio = ws, [], []

    async def pump(self):
        try:
            async for m in self.ws:
                if isinstance(m, bytes):
                    self.audio.append((struct.unpack("<I", m[:4])[0], len(m) - 4))
                else:
                    self.events.append(json.loads(m))
        except websockets.ConnectionClosed:
            pass

    async def utter(self):
        for f in (LOUD, LOUD, QUIET):
            await self.ws.send(f)

    async def wait(self, pred, timeout=8):
        async with asyncio.timeout(timeout):
            while not any(pred(e) for e in self.events):
                await asyncio.sleep(0.02)

    def states(self):
        return [e["state"] for e in self.events if e["type"] == "state"]


@asynccontextmanager
async def talk(u):
    async with websockets.connect(f"ws://127.0.0.1:{API_PORT}/ws/april-voice") as ws:
        await ws.send(json.dumps({"token": u.token, "language": "en-IN"}))
        c = Client(ws)
        task = asyncio.create_task(c.pump())
        await c.wait(lambda e: e.get("state") == "LISTENING")
        yield c
        task.cancel()


async def test_voice_turn_streams_speech_from_authorised_evidence(family, stub):
    fam, (a, b) = await family("Asha", "Bala")
    await b.post("/posts", {"body": "The wedding hall is booked", "audience": {"family_ids": [fam["id"]]}})
    await drain()
    stub.transcripts = ["What about the wedding hall?"]
    stub.replies = ["Bala says the hall is booked. [S1] Anything else?"]
    async with talk(a) as c:
        await c.utter()
        await c.wait(lambda e: e["type"] == "reply_done")
        await c.wait(lambda e: e.get("state") == "LISTENING" and c.states().count("LISTENING") > 1)
    assert c.states()[:4] == ["LISTENING", "USER_SPEAKING", "THINKING", "ASSISTANT_SPEAKING"]
    assert sum(n for _, n in c.audio) == 2 * 48000 and "[S1]" not in " ".join(stub.spoken)
    assert next(e for e in c.events if e["type"] == "reply_done")["sources"][0]["author"] == "Bala"
    assert "wedding hall is booked" in json.dumps(stub.chats)


async def test_barge_in_cancels_stale_audio_and_keeps_only_what_was_heard(family, stub):
    _, (a,) = await family("Asha")
    stub.transcripts = ["Tell me something long.", "Stop, what day is it?"]
    stub.replies = ["First sentence here now. " + "Second sentence goes on. " * 20, "It is Thursday today."]
    stub.token_delay = 0.02
    async with talk(a) as c:
        await c.utter()
        await c.wait(lambda e: e.get("state") == "ASSISTANT_SPEAKING")
        await asyncio.sleep(0.15)
        await c.ws.send(json.dumps({"type": "played", "generation": 1, "ms": 200}))
        await asyncio.sleep(0.05)
        await c.utter()
        await c.wait(lambda e: e["type"] == "stop_audio")
        await c.wait(lambda e: e["type"] == "reply_done" and e["generation"] == 2)
    first_new = next(i for i, (g, _) in enumerate(c.audio) if g == 2)
    assert all(g == 2 for g, _ in c.audio[first_new:])  # no stale audio after the new reply starts
    assert not any(e["type"] == "reply_done" and e["generation"] == 1 for e in c.events)
    rows = await sql("select body, meta from april_messages m join april_sessions s on s.id = m.session_id "
                     "where s.user_id = :u and role = 'ASSISTANT' order by m.created_at", u=a.id)
    assert rows[0][0] == "First sentence here now." and rows[0][1]["interrupted"]
    second = stub.chats[-1]["messages"]
    assert any(m["content"] == "First sentence here now. —" for m in second)


async def test_she_can_be_interrupted_while_finished_speech_is_still_playing(family, stub):
    """Speech is made faster than it plays, so the reply can be complete long before it has been heard."""
    _, (a,) = await family("Asha")
    stub.transcripts, stub.replies = ["Tell me the plan."], ["Lunch is at noon. Then the temple. Then home."]
    async with talk(a) as c:
        await c.utter()
        await c.wait(lambda e: e["type"] == "reply_done")
        assert c.states()[-1] == "ASSISTANT_SPEAKING"
        await c.ws.send(json.dumps({"type": "played", "generation": 1, "ms": 300}))
        await asyncio.sleep(0.05)
        await c.ws.send(LOUD)
        await c.wait(lambda e: e["type"] == "stop_audio", timeout=1)
        await c.wait(lambda e: e.get("state") == "USER_SPEAKING" and c.states().count("USER_SPEAKING") > 1)
    rows = await sql("select body, meta from april_messages m join april_sessions s on s.id = m.session_id "
                     "where s.user_id = :u and role = 'ASSISTANT'", u=a.id)
    assert len(rows) == 1 and rows[0][0] == "Lunch is at noon." and rows[0][1]["interrupted"]


async def test_a_noise_without_words_never_costs_april_her_answer(family, stub):
    """On a phone, a fan or a cough while she was thinking or speaking used to silence her for good."""
    _, (a,) = await family("Asha")
    stub.transcripts, stub.replies = ["When is lunch?", None, None], ["Lunch is at noon today. Then the temple."]
    stub.token_delay = 0.05
    async with talk(a) as c:
        await c.utter()
        await c.wait(lambda e: e.get("state") == "THINKING")
        await c.utter()
        await c.wait(lambda e: e.get("state") == "ASSISTANT_SPEAKING")
        await c.utter()
        await c.wait(lambda e: e["type"] == "reply_done")
        await c.wait(lambda e: c.states()[-1] == "LISTENING")
    assert not any(e["type"] == "stop_audio" for e in c.events) and len(stub.chats) == 1
    rows = await sql("select role, body, meta from april_messages m join april_sessions s on s.id = m.session_id "
                     "where s.user_id = :u order by m.created_at", u=a.id)
    assert [(r[0], r[1]) for r in rows] == [("USER", "When is lunch?"), ("ASSISTANT", "Lunch is at noon today. Then the temple.")]
    assert rows[1][2]["interrupted"] is False


async def test_going_on_while_she_thinks_makes_one_question(family, stub):
    _, (a,) = await family("Asha")
    stub.transcripts, stub.replies = ["When is lunch?", "And who is coming?"], ["Noon, and everyone."] * 2
    stub.token_delay = 0.3
    async with talk(a) as c:
        await c.utter()
        await c.wait(lambda e: e.get("state") == "THINKING")
        await c.utter()
        await c.wait(lambda e: e["type"] == "reply_done")
        await c.wait(lambda e: c.states()[-1] == "LISTENING")
    assert [e["text"] for e in c.events if e["type"] == "final"][-1] == "When is lunch? And who is coming?"
    rows = await sql("select body from april_messages m join april_sessions s on s.id = m.session_id "
                     "where s.user_id = :u and role = 'USER'", u=a.id)
    assert [r[0] for r in rows] == ["When is lunch? And who is coming?"]


async def test_hanging_up_mid_sentence_keeps_what_was_heard(family, stub):
    _, (a,) = await family("Asha")
    stub.transcripts, stub.replies = ["Tell me the plan."], ["Lunch is at noon. Then the temple."]
    async with talk(a) as c:
        await c.utter()
        await c.wait(lambda e: e["type"] == "reply_done")
        await c.ws.send(json.dumps({"type": "played", "generation": 1, "ms": 300}))
        await asyncio.sleep(0.05)
    for _ in range(60):
        rows = await sql("select body from april_messages m join april_sessions s on s.id = m.session_id "
                         "where s.user_id = :u and role = 'ASSISTANT'", u=a.id)
        if rows:
            break
        await asyncio.sleep(0.05)
    assert [r[0] for r in rows] == ["Lunch is at noon."]


async def test_voice_recovers_when_recognition_drops(family, stub):
    _, (a,) = await family("Asha")
    stub.transcripts, stub.replies = ["Hello April."], ["Hello Asha."]
    async with talk(a) as c:
        stub.drop_next_stt = True
        await c.ws.send(QUIET)
        await c.wait(lambda e: e.get("state") == "RECONNECTING")
        await c.wait(lambda e: c.states().count("LISTENING") > 1)
        await c.utter()
        await c.wait(lambda e: e["type"] == "reply_done")
    assert stub.stt_connections == 2


async def test_voice_survives_model_failure(family, stub):
    _, (a,) = await family("Asha")
    stub.fail_chat, stub.transcripts = 429, ["Hello."]
    async with talk(a) as c:
        await c.utter()
        await c.wait(lambda e: e["type"] == "error" and e["code"] == "ai_rate_limited")
        await c.wait(lambda e: c.states()[-1] == "LISTENING")


async def test_voice_recovers_from_an_unexpected_error(family, stub, monkeypatch):
    _, (a,) = await family("Asha")
    stub.transcripts, stub.replies = ["Hello.", "Hello again."], ["Hello Asha."]

    async def broken(*_a, **_k):
        raise KeyError("surprise")
    real = voice.AprilTalk.reply
    monkeypatch.setattr(voice.AprilTalk, "reply", broken)
    async with talk(a) as c:
        await c.utter()
        await c.wait(lambda e: e["type"] == "error" and e["code"] == "internal_error")
        await c.wait(lambda e: c.states()[-1] == "LISTENING")
        monkeypatch.setattr(voice.AprilTalk, "reply", real)
        await c.utter()
        await c.wait(lambda e: e["type"] == "reply_done")


def test_turn_detection_and_segments():
    assert voice.turn_delay("I went to the market and") > voice.turn_delay("I went to the market.")
    ready, rest = voice.next_segments("This is one sentence. And this is")
    assert ready == ["This is one sentence."] and rest == "And this is"
    assert voice.next_segments("tail only", final=True) == (["tail only"], "")
    g = voice.Generation(1, spoken=[("One.", 1000), ("Two.", 1000)], played_ms=900)
    assert g.delivered() == "One."


def test_emotion_is_cautious():
    assert emotion.read(b"", "the bus is at nine").label == "NEUTRAL"
    r = emotion.read(LOUD * 10, "he didn't understand what I was saying")
    assert r.label == "FRUSTRATED" and r.confidence < 0.9
    assert emotion.style(emotion.Reading("SAD", 0.3)) == ("", 1.0)


# ---------------------------------------------------------------- heritage and Echo
async def test_story_keeps_original_and_labels_derived_text(family, stub):
    fam, (a, b) = await family("Asha", "Bala")
    stub.transcripts = ["We lit a hundred lamps every Karthigai."]
    stub.json_replies = [{"title": "A hundred lamps", "summary": "Lamps at Karthigai.", "category": "CULTURAL_TRADITION"}]
    audio = await a.upload(wav(), "audio/wav")
    s = await a.post("/stories", {"family_id": fam["id"], "audio_media_id": audio, "narrator_person_id": a.person})
    assert s["transcription_status"] == "PENDING"
    await drain()
    got = await b.get(f"/stories/{s['id']}")
    assert got["text"] == "We lit a hundred lamps every Karthigai." and got["text_origin"] == "TRANSCRIBED"
    assert got["title"] == "A hundred lamps" and got["summary"] and got["recording"]["url"]
    got = await b.post(f"/stories/{s['id']}/translate", {"language": "ta-IN"})
    assert got["translations"]["ta-IN"].startswith("[ta-IN]") and got["text"].startswith("We lit")
    await b.patch(f"/stories/{s['id']}", {"title": "x"}, expect=403)
    await a.patch(f"/stories/{s['id']}", {"visibility": "PRIVATE"})
    await b.get(f"/stories/{s['id']}", expect=404)


def page(shade: int) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (60, 80), (shade, shade, shade)).save(out, "WEBP")
    return out.getvalue()


async def test_a_story_is_read_from_photographed_pages_in_order(family, stub):
    fam, (a, b) = await family("Asha", "Bala")
    stub.pages = ["வத்தக் குழம்பு", "<table><tr><td>புளி</td><td>எலுமிச்சை அளவு</td></tr></table>"]
    stub.json_replies = [{"title": "Vatha kuzhambu", "summary": "A recipe.", "category": "FAMILY_RECIPE"}]
    photos = [await a.upload(page(s), "image/webp") for s in (250, 20)]
    s = await a.post("/stories", {"family_id": fam["id"], "language": "ta-IN", "photo_ids": photos, "from_paper": True})
    assert s["transcription_status"] == "PENDING" and s["text"] == ""
    await a.patch(f"/stories/{s['id']}", {"era_year": 1968})  # queues a second job, which must not read them again
    await drain()
    got = await b.get(f"/stories/{s['id']}")
    assert got["text"] == "வத்தக் குழம்பு\n\nபுளி - எலுமிச்சை அளவு" and got["text_origin"] == "READ"
    assert got["title"] == "Vatha kuzhambu" and got["transcription_status"] == "READY" and len(got["photos"]) == 2
    [sent] = stub.read
    assert sent["language"] == "ta-IN"
    shades = [Image.open(io.BytesIO(f)).getpixel((5, 5))[0] for _, f in sent["files"]]
    assert shades[0] > 200 > 60 > shades[1]


async def test_pages_that_cannot_be_read_keep_their_photos_and_typed_words_win(family, stub):
    fam, (a, _) = await family("Asha", "Bala")
    await a.post("/stories", {"family_id": fam["id"], "from_paper": True}, expect=422)  # no pages
    photo = await a.upload(page(90), "image/webp")
    stub.page_job = "failed"
    s = await a.post("/stories", {"family_id": fam["id"], "photo_ids": [photo], "from_paper": True})
    await drain()
    got = await a.get(f"/stories/{s['id']}")
    assert got["transcription_status"] == "FAILED" and got["text"] == "" and len(got["photos"]) == 1
    stub.page_job, stub.pages = "completed", ["what the computer saw"]
    s = await a.post("/stories", {"family_id": fam["id"], "photo_ids": [photo], "from_paper": True})
    await a.patch(f"/stories/{s['id']}", {"text": "What Paatti wrote"})
    await drain()
    assert (await a.get(f"/stories/{s['id']}"))["text"] == "What Paatti wrote"


async def enrol(owner, recipient, stub, purpose="VOICE_SIMULATION", heard=None):
    ch = await owner.post("/voice-profiles/me/consents/challenge", {"recipient_id": recipient.id, "purpose": purpose,
                                                                     "password": PASSWORD})
    stub.transcripts = [heard or ch["text"]]
    return ch, await owner.upload(wav(), "audio/wav")


async def test_voice_consent_protocol(family, stub):
    fam, (a, b, c) = await family("Asha", "Bala", "Chitra")
    await a.post("/voice-profiles/me/consents/challenge", {"recipient_id": b.id, "purpose": "VOICE_LEGACY",
                                                           "password": "wrong"}, expect=403)
    ch, audio = await enrol(a, b, stub, "VOICE_LEGACY", heard="something else entirely 0000")
    url = f"/voice-profiles/me/consents/{ch['consent_id']}/verify"
    await b.post(url, {"media_id": audio, "i_consent": True}, expect=404)
    await a.post(url, {"media_id": audio, "i_consent": True}, expect=422)
    await a.post(url, {"media_id": audio, "i_consent": True}, expect=404)  # single use
    ch, audio = await enrol(a, b, stub, "VOICE_LEGACY")
    assert "Bala" in ch["text"] and "Asha" in ch["text"] and "90 days" in ch["text"]
    v = await a.post(f"/voice-profiles/me/consents/{ch['consent_id']}/verify", {"media_id": audio, "i_consent": True})
    assert v["checks"]["speaker"] == "MOCK_PASSED"  # the mock is never reported as a real check
    raw = (await sql("select provider_voice_encrypted from voice_profiles where owner_id=:a", a=a.id))[0][0]
    assert "svc-1234" not in raw
    s = await a.post("/stories", {"family_id": fam["id"], "title": "T", "text": "The well behind our house.",
                                  "narrator_person_id": a.person})
    assert await b.post(f"/voice-profiles/stories/{s['id']}/speak") == b"ID3cloned"
    await c.post(f"/voice-profiles/stories/{s['id']}/speak", expect=403)  # visible story, unauthorised voice
    await a.post("/voice-profiles/me/revoke")
    await b.post(f"/voice-profiles/stories/{s['id']}/speak", expect=403)  # immediate, before any job runs
    await drain()
    assert stub.deleted_voices == ["svc-1234"]


async def test_minors_cannot_enrol_a_voice(signup):
    from datetime import date
    kid = await signup("Kid", birth=date(date.today().year - 15, 1, 1))
    other = await signup("Omar")
    await kid.post("/voice-profiles/me/consents/challenge", {"recipient_id": other.id, "purpose": "VOICE_LEGACY",
                                                             "password": PASSWORD}, expect=403)
    await kid.post("/consents", {"scope": "BEHAVIORAL_SIMULATION", "recipient_ids": [other.id], "i_understand": True},
                   expect=403)


# ---------------------------------------------------------------- rehearsal and reconnect
SCENARIO = "I want to tell her I am moving to another city for work."


async def test_rehearsal_personalises_only_with_live_consent(family, stub):
    _, (a, b, c) = await family("Asha", "Bala", "Chitra")
    conv = await dm(a, b)
    await b.patch(f"/conversations/{conv}/settings", {"ai_consent": True})
    await say(b, conv, "Aiyo kanna, first eat something")
    body = {"scenario": SCENARIO, "person_id": b.person, "personalize": True}
    await a.post("/simulations", body, expect=403)
    s = await a.post("/simulations", {**body, "personalize": False})
    await a.post(f"/simulations/{s['id']}/messages", {"text": "I got the job"})
    assert "Aiyo" not in json.dumps(stub.chats) and "Simulated" in s["label"]
    await b.post("/consents", {"scope": "BEHAVIORAL_SIMULATION", "recipient_ids": [a.id], "i_understand": True})
    await c.post("/simulations", body, expect=403)  # consent names one recipient
    s = await a.post("/simulations", body)
    await a.post(f"/simulations/{s['id']}/messages", {"text": "I got the job"})
    assert "Aiyo" in json.dumps(stub.chats)
    cid = next(x["id"] for x in await b.get("/consents") if x["status"] == "ACTIVE")
    await b.post(f"/consents/{cid}/revoke")
    await a.post(f"/simulations/{s['id']}/messages", {"text": "still there?"}, expect=409)
    await b.get(f"/simulations/{s['id']}", expect=404)
    assert await sql("select count(*) from messages where sender_id=:a", a=a.id) == [(0,)]


async def test_style_is_shared_person_by_person_in_each_chat(family, stub, signup):
    _, (a, b, c) = await family("Asha", "Bala", "Chitra")
    ab, cb = await dm(a, b), await dm(c, b)
    style = lambda who, about: who.get(f"/rehearsal-voice/{about.person}")  # noqa: E731
    chat = await b.patch(f"/conversations/{ab}/settings", {"style_shared": True})
    assert chat["my_style_shared"] is True and not (await style(a, b))["style"]  # nothing to learn it from yet
    await b.patch(f"/conversations/{ab}/settings", {"ai_consent": True})
    assert (await style(a, b))["style"] and not (await style(c, b))["style"]
    seen = {x["id"]: x["my_style_shared"] for x in await b.get("/conversations")}
    assert seen[ab] is True and seen[cb] is False
    body = {"scenario": SCENARIO, "person_id": b.person, "personalize": True}
    mine = await a.post("/simulations", body)
    await c.post("/simulations", body, expect=403)
    # The older page allows several people at once; taking one back must leave the others alone, rehearsals included.
    await b.post("/consents", {"scope": "BEHAVIORAL_SIMULATION", "recipient_ids": [a.id, c.id], "i_understand": True})
    await a.post(f"/simulations/{mine['id']}/messages", {"text": "Hello"})
    theirs = await c.post("/simulations", body)
    await b.patch(f"/conversations/{ab}/settings", {"style_shared": False})
    await a.post("/simulations", body, expect=403)
    await a.post(f"/simulations/{mine['id']}/messages", {"text": "Hello"}, expect=409)
    await drain()
    await c.post(f"/simulations/{theirs['id']}/messages", {"text": "Hello"})
    assert len([x for x in await b.get("/consents") if x["status"] == "ACTIVE"]) == 1


async def test_style_is_only_for_family_adults_and_two_person_chats(family, signup):
    from datetime import date
    fam, (a, b) = await family("Asha", "Bala")
    group = (await a.post("/conversations/groups", {"title": "Us", "family_id": fam["id"], "member_ids": [b.id]}))["id"]
    await a.patch(f"/conversations/{group}/settings", {"style_shared": True}, expect=422)
    ab = await dm(a, b)
    await sql("update users set birth_date=:d where id=:a", d=date(date.today().year - 15, 1, 1), a=a.id)
    assert (await a.get("/conversations"))[0]["my_style_shared"] is None
    await a.patch(f"/conversations/{ab}/settings", {"style_shared": True}, expect=403)
    assert (await b.get(f"/rehearsal-voice/{a.person}"))["style"] is None


async def test_voice_rehearsal_needs_all_three_permissions(family, stub):
    _, (a, b) = await family("Asha", "Bala")
    body = {"scenario": SCENARIO, "person_id": a.person, "mode": "VOICE_SIMULATION"}
    ch, audio = await enrol(a, b, stub)
    await a.post(f"/voice-profiles/me/consents/{ch['consent_id']}/verify", {"media_id": audio, "i_consent": True})
    await b.post("/simulations", body, expect=403)  # voice alone is not enough
    await a.post("/consents", {"scope": "BEHAVIORAL_SIMULATION", "recipient_ids": [b.id], "i_understand": True})
    s = await b.post("/simulations", body)
    line = await b.post(f"/simulations/{s['id']}/messages", {"text": "Hello"})
    assert await b.post(f"/simulations/{s['id']}/messages/{line['id']}/audio") == b"ID3cloned"
    await a.put(f"/privacy/blocks/{b.id}")
    await b.post(f"/simulations/{s['id']}/messages/{line['id']}/audio", expect=403)


async def test_guidance_and_alternative_reactions(family, stub):
    _, (a,) = await family("Asha")
    s = await a.post("/simulations", {"scenario": SCENARIO})
    await a.post(f"/simulations/{s['id']}/finish", expect=422)
    stub.json_replies = [{k: k.lower() for k in ("SUPPORTIVE", "QUESTIONING", "CONCERNED", "CHALLENGING")}]
    r = await a.post(f"/simulations/{s['id']}/reactions", {"text": "I am moving"})
    assert len(r["reactions"]) == 4 and "probab" not in json.dumps(r)
    await a.post(f"/simulations/{s['id']}/messages", {"text": "I am moving"})
    stub.replies = ["You were clear."]
    done = await a.post(f"/simulations/{s['id']}/finish")
    assert done["guidance"] == "You were clear." and done["ended_at"]


async def test_unsafe_situations_are_never_steered_to_reconciliation(family, stub):
    _, (a, b) = await family("Asha", "Bala")
    r = await a.post("/mediation/check-in", {"text": "He hits me when he is angry", "person_id": b.person})
    assert r["safety"] and not r["can_rehearse"] and "112" in r["text"] and not stub.chats
    r = await a.post("/mediation/check-in", {"text": "Maybe I should apologise", "session_id": r["session_id"]})
    assert r["safety"] and not stub.chats  # the conversation stays in safety mode
    await a.put(f"/privacy/blocks/{b.id}")
    stub.replies = ["That sounds hard."]
    r = await a.post("/mediation/check-in", {"text": "We argued about the house", "person_id": b.person})
    assert not r["can_rehearse"] and "do not suggest contact" in json.dumps(stub.chats)


async def test_joint_mediation_is_voluntary_and_isolated(family, stub):
    _, (a, b, c) = await family("Asha", "Bala", "Chitra")
    await a.post("/mediation/check-in", {"text": "Privately, I think Bala is selfish"})
    m = await a.post("/mediation/sessions", {"partner_id": b.id, "topic": "The house"})
    await a.post("/mediation/sessions", {"partner_id": b.id, "topic": "Again"}, expect=409)
    await c.get(f"/mediation/sessions/{m['id']}", expect=404)
    await a.post(f"/mediation/sessions/{m['id']}/respond", expect=409, answer="accept")
    await b.post(f"/mediation/sessions/{m['id']}/respond", answer="accept")
    stub.chats.clear()
    say_url = f"/mediation/sessions/{m['id']}/statements"
    await b.post(say_url, {"text": "me first"}, expect=409)
    await a.post(say_url, {"text": "I felt left out"})
    v = await b.post(say_url, {"text": "I did not know"})
    assert v["messages"][-1]["author"] is None and "selfish" not in json.dumps(stub.chats)
    await a.put(f"/privacy/blocks/{b.id}")
    await b.get(f"/mediation/sessions/{m['id']}", expect=404)


async def test_saved_stories_are_private_to_each_person(family, signup):
    fam, (a, b) = await family("Asha", "Bala")
    outsider = await signup("Chitra")
    s = await a.post("/stories", {"family_id": fam["id"], "title": "The well", "text": "It overflowed one night."})
    await b.put(f"/stories/{s['id']}/saved")
    await b.put(f"/stories/{s['id']}/saved")
    assert [x["id"] for x in await b.get("/stories", saved=True)] == [s["id"]]
    assert await a.get("/stories", saved=True) == [] and (await a.get(f"/stories/{s['id']}"))["saved"] is False
    await outsider.put(f"/stories/{s['id']}/saved", expect=404)
    await b.put(f"/stories/{s['id']}/saved", saved="false")
    assert await b.get("/stories", saved=True) == []


async def test_april_voice_follows_whichever_of_two_languages_is_spoken(family, stub):
    _, (a,) = await family("Asha")
    await a.put("/users/me/languages", {"preferred_language": "en-IN", "communication_language": "en-IN",
                                        "second_language": "ta-IN", "translate_messages": False, "translate_voice": False})
    stub.transcripts = ["Hello April.", "எப்படி இருக்கீங்க?", "Hmm."]
    stub.replies = ["Hello Asha.", "நலம்.", "சரி."]
    async with talk(a) as c:
        for n, heard in enumerate(("en-IN", "ta-IN", "kn-IN"), 1):  # the third is neither: a mishearing
            stub.live_language = heard
            await c.utter()
            await c.wait(lambda e, n=n: sum(x["type"] == "reply_done" for x in c.events) >= n)
            await c.wait(lambda e: c.states()[-1] == "LISTENING")
    assert stub.spoken_in == ["en-IN", "ta-IN", "ta-IN"]
    assert stub.stt_languages == ["auto"] * 4  # told to listen afresh after each thing said
    assert "speaking Tamil now" in stub.chats[1]["messages"][0]["content"]


async def test_april_voice_with_one_language_listens_for_that_one(family, stub):
    _, (a,) = await family("Asha")
    async with websockets.connect(f"ws://127.0.0.1:{API_PORT}/ws/april-voice") as ws:
        await ws.send(json.dumps({"token": a.token, "language": "od-IN"}))
        while json.loads(await asyncio.wait_for(ws.recv(), 10)).get("state") != "LISTENING":
            pass
    assert stub.stt_languages == ["or-IN"]  # Sarvam's live line has its own code for Odia
