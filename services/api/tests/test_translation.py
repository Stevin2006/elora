"""Chats in each reader's language. The author's permission decides, every time."""
import io
import wave
from datetime import date

import numpy as np
import pytest

from elora import jobs
from elora.april import provider

from .conftest import dm, drain, say, sql


def talking(seconds: float) -> bytes:
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setparams((1, 2, 16_000, 0, "NONE", ""))
        w.writeframes((np.sin(np.arange(int(seconds * 16_000)) / 10) * 8000).astype(np.int16).tobytes())
    return out.getvalue()


async def allow(u, language="en-IN", messages=True, voice=False, **kw):
    """As apps before the spoken yes: they can switch the voice off, but no longer on."""
    return await u.put("/users/me/languages", {"preferred_language": "en-IN", "communication_language": language,
                                               "translate_messages": messages, "translate_voice": voice}, **kw)


async def lend_voice(u, stub, heard=None, seconds=12, **kw):
    p = await u.post("/users/me/translation-voice/phrase")
    media = await u.upload(talking(seconds), "audio/wav")
    later, stub.transcripts = stub.transcripts, [heard or p["text"]]
    await u.post("/users/me/translation-voice", {"media_id": media, "i_consent": True}, **kw)
    stub.transcripts = later
    return p, media


async def last(u, conv):
    return (await u.get(f"/conversations/{conv}/messages"))["items"][-1]


async def voice(u, conv, seconds=6):
    media = await u.upload(talking(seconds), "audio/wav")
    return await u.post(f"/conversations/{conv}/messages", {"client_id": media.replace("-", ""), "media_ids": [media],
                                                            "voice": True})


async def test_app_and_communication_language_are_separate(signup):
    u = await signup("Lang")
    me = await u.get("/users/me")
    assert (me["preferred_language"], me["communication_language"], me["languages_chosen"]) == ("en-IN", "en-IN", False)
    got = await u.put("/users/me/languages", {"preferred_language": "hi-IN", "communication_language": "te-IN",
                                              "translate_messages": False, "translate_voice": False})
    assert got["preferred_language"] == "hi-IN" and got["communication_language"] == "te-IN"
    assert (await u.get("/users/me"))["languages_chosen"]
    await u.put("/users/me/languages", {**got, "preferred_language": "te-IN"}, expect=422)  # menus aren't in Telugu


async def test_nothing_is_translated_without_the_authors_permission(family, stub):
    _, (a, b) = await family("Author", "Reader")
    await allow(b, "ta-IN")  # the reader's own permission covers only the reader's words
    conv = await dm(a, b)
    await say(a, conv, "Did you eat?")
    await voice(a, conv)
    await drain()
    assert (await last(b, conv))["translation"] is None and not stub.translated and not stub.clones and not stub.spoken


async def test_each_reader_gets_their_own_language(family, stub):
    fam, (a, b, c) = await family("Asha", "Tamilreader", "Englishreader")
    await allow(a)
    await allow(b, "ta-IN")
    conv = (await a.post("/conversations/groups", {"title": "Us", "family_id": fam["id"],
                                                   "member_ids": [b.id, c.id]}))["id"]
    await say(a, conv, "Did you eat?")
    await drain()
    got = await last(b, conv)
    assert got["body"] == "Did you eat?" and got["translation"]["text"] == "[ta-IN] Did you eat?"
    assert stub.translated[-1]["model"] == "sarvam-translate:v1"  # the exact one, once we know it is English
    assert got["translation"]["source_language"] == "en-IN" and got["translation"]["audio"] is None
    assert (await last(c, conv))["translation"] is None  # already in English
    assert (await last(a, conv))["translation"] is None  # never the author's own
    assert "[ta-IN]" in next(x for x in await b.get("/conversations") if x["id"] == conv)["last_message"]


async def test_indian_words_in_english_letters_and_shared_scripts(family, stub):
    _, (a, b) = await family("Typist", "Kin")
    await allow(a)
    conv = await dm(a, b)
    await say(a, conv, "Saptiya da?")
    await drain()
    assert (await last(b, conv))["translation"]["source_language"] == "ta-IN"
    await say(a, conv, "तो आहे")  # Marathi shares its script with Hindi
    await drain()
    assert (await last(b, conv))["translation"]["source_language"] == "mr-IN"
    before = len(stub.translated)
    await say(a, conv, "😂❤️ 123")
    await drain()
    assert (await last(b, conv))["translation"] is None and len(stub.translated) == before


async def test_script_detection():
    assert provider.written_in("நாளைக்கு doctor பாக்கணும்") == "ta-IN"
    assert provider.written_in("Call Paati (பாட்டி) before the train leaves tomorrow morning") == "latin"
    assert provider.written_in("👍 10:30") is None


async def test_editing_translates_again_and_deleting_removes_it(family, stub):
    _, (a, b) = await family("Editor", "Other")
    await allow(a)
    await allow(b, "hi-IN")
    conv = await dm(a, b)
    m = await say(a, conv, "Come at five")
    await drain()
    await a.patch(f"/messages/{m['id']}", {"body": "Come at six"})
    assert (await last(b, conv))["translation"] is None  # never the old words under the new ones
    await drain()
    assert (await last(b, conv))["translation"]["text"] == "[hi-IN] Come at six"
    await a.delete(f"/messages/{m['id']}")
    assert (await last(b, conv))["translation"] is None
    await drain()
    assert not await sql("select 1 from message_translations where message_id = :m", m=m["id"])


async def test_voice_message_in_the_authors_own_copied_voice(family, stub):
    _, (a, b) = await family("Speaker", "Listener")
    await lend_voice(a, stub)
    await allow(b, "ta-IN")
    conv = await dm(a, b)
    stub.transcripts = ["take your tablets"]
    sent = await voice(a, conv)
    await drain()
    t = (await last(b, conv))["translation"]
    assert t["copied_voice"] and t["text"] == "[ta-IN] take your tablets" and t["transcript"] == "take your tablets"
    assert t["audio"]["url"] and t["audio"]["status"] in ("READY", "REJECTED")  # the stand-in's audio isn't real
    [clone] = stub.clones
    assert clone["text"] == t["text"] and clone["language_code"] == "ta-IN" and "voice_id" not in clone
    assert not await sql("select 1 from voice_profiles where owner_id = :u", u=a.id)  # no voice is kept
    assert (await last(b, conv))["media"][0]["url"]  # the original can still be played
    # Nobody can change what a voice message says.
    await a.patch(f"/messages/{sent['id']}", {"body": "send money"}, expect=403)


async def test_withdrawing_the_voice_removes_the_copy_and_uses_a_stock_voice(family, stub):
    _, (a, b) = await family("Withdraws", "Hears")
    await lend_voice(a, stub)
    await allow(b, "ta-IN")
    conv = await dm(a, b)
    await voice(a, conv)
    await drain()
    [(media,)] = await sql("select media_id from message_translations t join messages m on m.id = t.message_id "
                           "where m.sender_id = :u", u=a.id)
    await allow(a, voice=False)
    t = (await last(b, conv))["translation"]
    assert t["audio"] is None and not t["copied_voice"]  # at once, before any job has run
    await drain()
    assert not await sql("select 1 from media_assets where id = :m", m=media)
    t = (await last(b, conv))["translation"]
    assert t["audio"] and not t["copied_voice"] and len(stub.clones) == 1 and stub.spoken
    await allow(a, messages=False)
    assert (await last(b, conv))["translation"] is None
    await drain()
    assert not await sql("select 1 from message_translations t join messages m on m.id = t.message_id "
                         "where m.sender_id = :u", u=a.id)


async def test_short_or_refused_copies_fall_back_to_a_stock_voice(family, stub):
    """People who allowed it before Elora asked for a recording: the voice message itself is the sample."""
    _, (a, b) = await family("Brief", "Hearer")
    await allow(a)
    await sql("insert into consent_records (id, subject_id, scope) values (gen_random_uuid(), :u, 'VOICE_TRANSLATION')", u=a.id)
    await allow(b, "ta-IN")
    conv = await dm(a, b)
    await voice(a, conv, seconds=1.2)
    await drain()
    assert not (await last(b, conv))["translation"]["copied_voice"] and not stub.clones
    stub.fail_clone = 422
    await voice(a, conv)
    await drain()
    t = (await last(b, conv))["translation"]
    assert t["audio"] and not t["copied_voice"]


async def test_a_minors_voice_is_never_copied(signup, stub):
    teen = await signup("Teen", birth=date(date.today().year - 15, 1, 1))
    got = await teen.get("/users/me/languages")
    assert got["available"] and not got["voice_available"]
    await allow(teen, voice=True, expect=403)
    await teen.post("/users/me/translation-voice/phrase", expect=403)
    assert (await allow(teen))["translate_messages"]


async def test_the_voice_is_switched_on_only_by_reading_a_new_sentence(family, stub):
    _, (a, b) = await family("Asha", "Reads")
    await allow(b, "ta-IN")
    await allow(a, voice=True, expect=409)  # an older app's switch isn't enough
    old = await a.upload(talking(12), "audio/wav")
    await a.post("/users/me/translation-voice", {"media_id": old, "i_consent": True}, expect=409)  # no sentence yet
    p, _ = await lend_voice(a, stub, heard="My number is 1. Something else entirely.", expect=422)
    assert "Asha" in p["text"] and "AI copy" in p["text"]
    assert not (await a.get("/users/me/languages"))["translate_voice"]
    await lend_voice(a, stub, seconds=3, expect=422)
    tamil = await a.post("/users/me/translation-voice/phrase", {"language": "ta-IN"})
    assert tamil["language"] == "ta-IN" and "குரல்" in tamil["text"]
    _, media = await lend_voice(a, stub)
    got = await a.get("/users/me/languages")
    assert got["translate_voice"] and got["translate_messages"]  # it can't work without the second, and says so
    await a.post("/users/me/translation-voice/phrase", expect=409)
    assert not await sql("select 1 from media_assets where id = :m", m=media)  # only the encrypted sample is kept
    conv = await dm(a, b)
    await voice(a, conv, seconds=1.2)  # too short to copy from, but the sentence isn't
    await drain()
    assert (await last(b, conv))["translation"]["copied_voice"]
    await a.delete("/users/me/translation-voice")
    assert (await last(b, conv))["translation"]["audio"] is None  # at once
    await drain()
    assert await sql("select artifact_key from consent_records where subject_id = :u and scope = 'VOICE_TRANSLATION' "
                     "and status = 'REVOKED'", u=a.id) == [(None,)]
    got = await a.get("/users/me/languages")
    assert got["translate_messages"] and not got["translate_voice"]


async def test_a_chat_asks_once_when_someone_uses_another_language(family, stub):
    _, (a, b, c) = await family("Writes", "Tamil", "Same")
    await choose(b)
    conv, same = await dm(a, b), await dm(a, c)
    asks = {x["id"]: x["ask_translation"] for x in await a.get("/conversations")}
    assert asks[conv] and not asks[same]
    await a.put("/users/me/languages", {"preferred_language": "en-IN", "communication_language": "en-IN",
                                        "translate_messages": False, "translate_voice": False})
    assert (await a.get(f"/conversations/{conv}"))["ask_translation"]  # an older app's unused switch isn't an answer
    await say(a, conv, "Did you eat?")
    await a.put("/users/me/translate-messages", {"allow": False})
    assert not (await a.get(f"/conversations/{conv}"))["ask_translation"]
    assert not any(x["scope"] == "CHAT_TRANSLATION" for x in await a.get("/consents"))
    await drain()
    assert (await last(b, conv))["translation"] is None and not stub.translated
    await a.put("/users/me/translate-messages", {"allow": True})  # from the chat's details
    await drain()
    assert (await last(b, conv))["translation"]["text"] == "[ta-IN] Did you eat?"
    await lend_voice(a, stub)
    await a.put("/users/me/translate-messages", {"allow": False})
    got = await a.get("/users/me/languages")
    assert not got["translate_messages"] and not got["translate_voice"]
    assert (await last(b, conv))["translation"] is None
    assert not (await a.get(f"/conversations/{conv}"))["ask_translation"]  # they know where the switch is


async def test_changing_language_catches_up_on_recent_messages(family, stub):
    _, (a, b) = await family("Earlier", "Switcher")
    await allow(a)
    conv = await dm(a, b)
    await say(a, conv, "See you soon")
    await drain()
    assert (await last(b, conv))["translation"] is None
    await say(a, conv, "Are you home?")
    await drain()
    await allow(b, "bn-IN")
    for i in await jobs.claim_ready():
        await jobs.process(i)
    ats = [r[0] for r in await sql("select o.available_at from outbox_events o join messages m on m.id::text = "
                                   "o.payload->>'message_id' where o.topic = 'message.translate' and "
                                   "m.conversation_id = :c order by o.created_at desc limit 2", c=conv)]
    assert abs((ats[0] - ats[1]).total_seconds()) >= 2  # spaced out, so new messages aren't held up
    await drain()
    assert (await last(b, conv))["translation"]["text"] == "[bn-IN] Are you home?"


async def test_translating_does_not_let_april_read_the_chat(family, stub):
    _, (a, b) = await family("Quiet", "Curious")
    await allow(a)
    await allow(b, "ta-IN")
    conv = await dm(a, b)
    await say(a, conv, "The surprise party is at the boathouse")
    await drain()
    assert (await last(b, conv))["translation"]
    assert not (await b.get(f"/conversations/{conv}"))["members"][0]["ai_consent"]
    await b.post("/april/ask", {"text": "When is the surprise party?"})
    assert not any("boathouse" in str(c) for c in stub.chats)


@pytest.mark.parametrize("language,name", [("te-IN", "Telugu"), ("ta-IN", "Tamil")])
async def test_april_uses_the_communication_language(signup, stub, language, name):
    u = await signup("Asks")
    await allow(u, language)
    await u.post("/april/ask", {"text": "What can you do for me today?"})
    assert name in stub.chats[-1]["messages"][0]["content"]


async def choose(u, language="ta-IN", **kw):
    return await u.put("/users/me/languages", {"preferred_language": "en-IN", "communication_language": language,
                                               "translate_messages": False, "translate_voice": False, **kw})


async def test_automatic_translation_can_be_off_and_asked_for_message_by_message(family, stub):
    _, (a, b) = await family("Writes", "Asks")
    await allow(a)
    got = await choose(b, auto_translate_text=False)
    assert (got["auto_translate_text"], got["auto_translate_voice"]) == (False, True)
    conv = await dm(a, b)
    first = await say(a, conv, "Did you eat?")
    await say(a, conv, "Call me")
    await drain()
    assert (await last(b, conv))["translation"] is None and not stub.translated  # nothing is even sent
    asked = await b.post(f"/messages/{first['id']}/translate")
    assert asked["translation"]["text"] == "[ta-IN] Did you eat?"
    old, new = (await b.get(f"/conversations/{conv}/messages"))["items"][-2:]
    assert old["translation"] and new["translation"] is None  # it stays, and only that one
    sent = len(stub.translated)
    await b.post(f"/messages/{first['id']}/translate")
    assert len(stub.translated) == sent  # already made
    await a.patch(f"/messages/{first['id']}", {"body": "Did you sleep?"})
    await drain()
    old = (await b.get(f"/conversations/{conv}/messages"))["items"][-2]
    assert old["translation"]["text"] == "[ta-IN] Did you sleep?"
    await choose(b, auto_translate_text=True)
    await drain()
    assert (await last(b, conv))["translation"]["text"] == "[ta-IN] Call me"
    await choose(b, auto_translate_text=False)
    assert not any(m["translation"] for m in (await b.get(f"/conversations/{conv}/messages"))["items"])


async def test_voice_messages_have_their_own_switch(family, stub):
    _, (a, b) = await family("Records", "Listens")
    await allow(a)
    await choose(b, auto_translate_voice=False)
    conv = await dm(a, b)
    await say(a, conv, "Hello")
    stub.transcripts = ["take your tablets"]
    v = await voice(a, conv)
    await drain()
    text, spoken = (await b.get(f"/conversations/{conv}/messages"))["items"][-2:]
    assert text["translation"] and spoken["translation"] is None and stub.transcripts  # not even listened to
    got = (await b.post(f"/messages/{v['id']}/translate"))["translation"]
    assert got["text"] == "[ta-IN] take your tablets" and got["audio"] and not got["copied_voice"]


async def test_one_readers_choice_does_not_change_anothers(family, stub):
    fam, (a, b, c) = await family("Asha", "Auto", "Manual")
    await allow(a)
    await choose(b)
    await choose(c, auto_translate_text=False)
    conv = (await a.post("/conversations/groups", {"title": "Us", "family_id": fam["id"],
                                                   "member_ids": [b.id, c.id]}))["id"]
    await say(a, conv, "Did you eat?")
    await drain()
    assert (await last(b, conv))["translation"]
    assert (await last(c, conv))["translation"] is None  # it exists, but this reader didn't ask
    assert "[ta-IN]" not in next(x for x in await c.get("/conversations") if x["id"] == conv)["last_message"]


async def test_asking_never_goes_around_the_author_or_the_chat(family, stub):
    _, (a, b, c) = await family("Private", "Reader", "Outsider")
    await choose(b)
    conv = await dm(a, b)
    m = await say(a, conv, "Did you eat?")
    await b.post(f"/messages/{m['id']}/translate", expect=403)
    assert not stub.translated
    await allow(a)
    await c.post(f"/messages/{m['id']}/translate", expect=404)
    await a.post(f"/messages/{m['id']}/translate", expect=409)  # my own
    await choose(b, "en-IN")
    await b.post(f"/messages/{m['id']}/translate", expect=409)  # already in my language
    await choose(b, "ta-IN", auto_translate_text=False)
    assert (await b.post(f"/messages/{m['id']}/translate"))["translation"]
    await allow(a, messages=False)
    assert (await last(b, conv))["translation"] is None  # withdrawn, at once
    await b.post(f"/messages/{m['id']}/translate", expect=403)


async def test_an_older_app_leaves_the_new_choices_alone(signup):
    u = await signup("Old")
    await choose(u, second_language="en-IN", auto_translate_text=False, auto_translate_voice=False)
    got = await choose(u)  # says nothing about them
    assert (got["second_language"], got["auto_translate_text"], got["auto_translate_voice"]) == ("en-IN", False, False)
    assert (await choose(u, second_language=None))["second_language"] is None
    assert (await choose(u, second_language="ta-IN"))["second_language"] is None  # the same as the first
    await choose(u, second_language="en-IN")
    await u.patch("/users/me", {"communication_language": "en-IN"})
    assert (await u.get("/users/me"))["second_language"] is None


async def test_each_chat_can_choose_for_itself(family, stub):
    _, (a, b, c) = await family("Asha", "Reader", "Chitra")
    await allow(a)
    await allow(c)
    await choose(b, auto_translate_text=False, auto_translate_voice=False)
    one, two = await dm(a, b), await dm(c, b)
    asked = await say(a, one, "Did you eat?")
    await b.post(f"/messages/{asked['id']}/translate")
    await say(a, one, "Call me")
    await say(c, two, "Call me later")
    await drain()
    got = await b.patch(f"/conversations/{one}/settings", {"auto_translate_text": True})
    assert (got["my_auto_translate_text"], got["my_auto_translate_voice"]) == (True, False)
    await drain()
    assert (await last(b, one))["translation"]["text"] == "[ta-IN] Call me"  # the latest messages catch up
    assert (await last(b, two))["translation"] is None
    assert not (await b.get(f"/conversations/{two}"))["my_auto_translate_text"]
    stub.transcripts = ["take your tablets"]
    await voice(a, one)
    await drain()
    assert (await last(b, one))["translation"] is None and stub.transcripts  # voice has its own switch
    await b.patch(f"/conversations/{one}/settings", {"auto_translate_voice": True})
    await drain()
    assert (await last(b, one))["translation"]["text"] == "[ta-IN] take your tablets"

    await choose(b, auto_translate_text=True)  # the general choice reaches every chat without its own
    await b.patch(f"/conversations/{one}/settings", {"auto_translate_text": False})
    await say(a, one, "Good night")
    await say(c, two, "Good morning")
    await drain()
    assert (await last(b, one))["translation"] is None and (await last(b, two))["translation"]
    assert not any(m["translation"] for m in (await b.get(f"/conversations/{one}/messages"))["items"][:2])
    assert (await a.get(f"/conversations/{one}"))["my_auto_translate_text"]  # nobody else's choice changed


async def test_a_chats_switch_never_goes_around_the_author(family, stub):
    _, (a, b, c) = await family("Private", "Reader", "Outsider")
    await choose(b)
    conv = await dm(a, b)
    await say(a, conv, "Did you eat?")
    await b.patch(f"/conversations/{conv}/settings", {"auto_translate_text": True, "auto_translate_voice": True})
    await c.patch(f"/conversations/{conv}/settings", {"auto_translate_text": True}, expect=404)
    await drain()
    assert (await last(b, conv))["translation"] is None and not stub.translated
