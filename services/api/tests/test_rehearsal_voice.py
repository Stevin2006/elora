"""Rehearsing with a copy of the partner's voice: asked for in the chat, given only by them, gone when they say so."""
import io
import json
import wave
from datetime import date

from elora import storage
from elora.security import decrypt

from .conftest import drain, sql
from .test_voice_heritage import SCENARIO


def spoken(seconds=12) -> bytes:
    """A steady tone: long enough to count as a reading, and nobody's voice."""
    import math
    import struct
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(16000)
        w.writeframes(b"".join(struct.pack("<h", int(9000 * math.sin(i / 9))) for i in range(16000 * seconds)))
    return out.getvalue()


async def requests(u, conv):
    return [m for m in (await u.get(f"/conversations/{conv}/messages"))["items"] if m["kind"] == "REHEARSAL"]


async def ask(a, b):
    st = await a.post(f"/rehearsal-voice/{b.person}", expect=201)
    assert st["state"] == "ASKED"
    return (await requests(b, st["conversation_id"]))[-1]["data"]["consent_id"], st["conversation_id"]


async def agree(u, consent, stub, heard=None, expect=None, audio=None):
    p = await u.post(f"/rehearsal-voice/{consent}/phrase")
    audio = audio or await u.upload(spoken(), "audio/wav")
    stub.transcripts = [heard or p["text"]]
    await u.post(f"/rehearsal-voice/{consent}/accept", {"media_id": audio, "i_consent": True}, expect=expect)
    return p, audio


async def test_partner_is_asked_in_the_chat_and_their_yes_lets_the_rehearsal_use_their_voice(family, stub):
    _, (a, b, c) = await family("Asha", "Bala", "Chitra")
    voice = {"scenario": SCENARIO, "person_id": b.person, "mode": "VOICE_SIMULATION"}
    assert (await a.get(f"/rehearsal-voice/{b.person}"))["state"] == "NONE"
    await a.post("/simulations", voice, expect=403)
    consent, conv = await ask(a, b)
    await a.post(f"/rehearsal-voice/{b.person}", expect=409)  # one open question at a time
    await a.post("/simulations", voice, expect=403)  # asking gives nothing
    assert SCENARIO not in json.dumps(await b.get(f"/conversations/{conv}/messages"))
    for other in (a, c):  # nobody can answer for them
        await other.post(f"/rehearsal-voice/{consent}/phrase", expect=404)
        await other.post(f"/rehearsal-voice/{consent}/decline", expect=404)

    phrase, audio = await agree(b, consent, stub)
    assert all(x in phrase["text"] for x in ("Asha", "Bala", "90 days", "AI copy"))
    assert (await requests(a, conv))[0]["data"]["status"] == "ACTIVE"
    assert await sql("select count(*) from media_assets where id=:i", i=audio) == [(0,)]
    key, results = (await sql("select artifact_key, verification_results from consent_records where id=:i", i=consent))[0]
    kept = await storage.read(key)  # looking for RIFF anywhere would find it by chance in so many encrypted letters
    assert not kept.startswith(b"RIFF") and decrypt(kept).startswith(b"RIFF") and results["speaker"] == "NOT_CHECKED"

    s = await a.post("/simulations", voice)
    assert s["voice_available"] and "Simulated" in s["label"]
    line = await a.post(f"/simulations/{s['id']}/messages", {"text": "Hello"})
    sound = await a.post(f"/simulations/{s['id']}/messages/{line['id']}/audio")
    assert sound and stub.clones[-1]["text"] == line["body"] and "voice_id" not in stub.clones[-1]
    await c.post("/simulations", voice, expect=403)  # the yes names one person

    await b.post(f"/rehearsal-voice/{consent}/stop")
    await a.post(f"/simulations/{s['id']}/messages/{line['id']}/audio", expect=403)  # at once, before any job
    await a.post("/simulations", voice, expect=403)
    await drain()
    assert (await sql("select artifact_key from consent_records where id=:i", i=consent)) == [(None,)]
    assert (await requests(a, conv))[0]["data"]["status"] == "REVOKED"


async def test_only_a_fresh_reading_of_the_right_sentence_counts(family, stub):
    _, (a, b) = await family("Asha", "Bala")
    old = await b.upload(spoken(), "audio/wav")
    await sql("update media_assets set created_at = now() - interval '1 day' where id=:i", i=old)
    consent, _ = await ask(a, b)
    await b.post(f"/rehearsal-voice/{consent}/accept", {"media_id": old, "i_consent": True}, expect=409)  # no sentence yet
    first, _ = await agree(b, consent, stub, expect=422, audio=old)
    await agree(b, consent, stub, heard="something else entirely 0000", expect=422)
    late = await b.upload(spoken(), "audio/wav")
    await b.post(f"/rehearsal-voice/{consent}/accept", {"media_id": late, "i_consent": True}, expect=409)  # used up
    await agree(b, consent, stub, expect=422, audio=await b.upload(spoken(2), "audio/wav"))
    stolen = await a.upload(spoken(), "audio/wav")
    await agree(b, consent, stub, expect=422, audio=stolen)
    assert (await a.get(f"/rehearsal-voice/{b.person}"))["state"] == "ASKED"
    second, _ = await agree(b, consent, stub)
    assert first["text"] != second["text"]


async def test_the_sentence_is_in_the_language_they_use_with_april_or_choose_now(family, stub):
    import string
    from typing import get_args

    from elora.routers.rehearsal_voice import PHRASE
    from elora.views import SpokenLanguage
    assert set(PHRASE) == set(get_args(SpokenLanguage))
    for text in PHRASE.values():
        assert sorted(f for _, f, _, _ in string.Formatter().parse(text) if f) == ["asker", "code", "days", "owner"]
    _, (a, b) = await family("Asha", "Bala")
    await b.patch("/users/me", {"preferred_language": "en-IN", "communication_language": "te-IN"})
    consent, _ = await ask(a, b)
    first = await b.post(f"/rehearsal-voice/{consent}/phrase")  # as an older app asks, with no body
    assert first["language"] == "te-IN" and "నా నంబర్" in first["text"]
    await b.post(f"/rehearsal-voice/{consent}/phrase", {"language": "fr-FR"}, expect=422)
    p = await b.post(f"/rehearsal-voice/{consent}/phrase", {"language": "ta-IN"})
    assert p["language"] == "ta-IN" and "என் எண்" in p["text"]
    stub.transcripts = [p["text"]]
    await b.post(f"/rehearsal-voice/{consent}/accept",
                 {"media_id": await b.upload(spoken(), "audio/wav"), "i_consent": True})
    assert (await a.get(f"/rehearsal-voice/{b.person}"))["state"] == "READY"


async def test_no_means_no_and_a_deleted_question_closes(family, stub):
    _, (a, b, c) = await family("Asha", "Bala", "Chitra")
    consent, _ = await ask(a, b)
    await b.post(f"/rehearsal-voice/{consent}/decline")
    assert (await a.get(f"/rehearsal-voice/{b.person}"))["state"] == "DECLINED"
    await a.post(f"/rehearsal-voice/{b.person}", expect=409)
    await b.post(f"/rehearsal-voice/{consent}/phrase", expect=409)
    consent, conv = await ask(a, c)
    await a.delete(f"/messages/{(await requests(a, conv))[0]['id']}")
    await c.post(f"/rehearsal-voice/{consent}/phrase", expect=404)
    assert (await a.get(f"/rehearsal-voice/{c.person}"))["state"] == "NONE"


async def test_minors_strangers_and_blocked_people_are_left_alone(family, signup, stub):
    _, (a, b) = await family("Asha", "Bala")
    stranger = await signup("Sana")
    await a.post(f"/rehearsal-voice/{stranger.person}", expect=404)
    await a.post(f"/rehearsal-voice/{a.person}", expect=403)
    consent, _ = await ask(a, b)
    await agree(b, consent, stub)
    s = await a.post("/simulations", {"scenario": SCENARIO, "person_id": b.person, "mode": "VOICE_SIMULATION"})
    line = await a.post(f"/simulations/{s['id']}/messages", {"text": "Hello"})
    await b.put(f"/privacy/blocks/{a.id}")
    await a.post(f"/simulations/{s['id']}/messages/{line['id']}/audio", expect=403)
    kid = await signup("Kid", birth=date(date.today().year - 15, 1, 1))
    from .conftest import join
    fam = (await a.get("/families"))[0]["id"]
    await join(a, kid, fam)
    assert (await a.get(f"/rehearsal-voice/{kid.person}"))["state"] == "UNAVAILABLE"
    await a.post(f"/rehearsal-voice/{kid.person}", expect=403)


async def test_unanswered_and_finished_permissions_run_out(family, stub):
    from elora import db, jobs
    _, (a, b, c) = await family("Asha", "Bala", "Chitra")
    waiting, _ = await ask(a, b)
    given, _ = await ask(a, c)
    await agree(c, given, stub)
    await sql("update consent_records set expires_at = now() - interval '1 minute' where id = any(cast(:i as uuid[]))",
              i=[waiting, given])
    assert (await a.get(f"/rehearsal-voice/{c.person}"))["state"] == "NONE"
    async with db.session() as s:
        await jobs.every_minute(s)
    await drain()
    assert await sql("select distinct status, artifact_key from consent_records where id = any(cast(:i as uuid[]))",
                     i=[waiting, given]) == [("EXPIRED", None)]


async def test_talking_aloud_uses_their_voice_and_stops_with_it(family, stub):
    """The spoken rehearsal goes through the same door as the typed one."""
    import uuid

    import pytest

    from elora import db
    from elora.april.voice import RehearsalTalk
    from elora.errors import ApiError
    _, (a, b) = await family("Asha", "Bala")
    consent, _ = await ask(a, b)
    await agree(b, consent, stub)
    s = await a.post("/simulations", {"scenario": SCENARIO, "person_id": b.person, "mode": "VOICE_SIMULATION"})
    talk, me = RehearsalTalk(uuid.UUID(s["id"])), uuid.UUID(a.id)
    async with db.session() as d:
        await talk.reply(d, me, "Hello", [], "")
    before = len(stub.clones)
    assert [x async for x in talk.say(me, "Sit down first.", "en-IN", 1.0)] and len(stub.clones) == before + 1
    assert stub.clones[-1]["output_audio_codec"] == "linear16"
    await b.post(f"/rehearsal-voice/{consent}/stop")
    with pytest.raises(ApiError):
        [x async for x in talk.say(me, "Sit down first.", "en-IN", 1.0)]
    async with db.session() as d:
        with pytest.raises(ApiError):
            await talk.reply(d, me, "Hello", [], "")
