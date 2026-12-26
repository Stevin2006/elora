"""Background check-ins, the private talk, rehearsal by voice, and what April notes from settled chats."""
import json
import uuid
from datetime import timedelta

from elora import db, jobs
from elora.april import reconnect, voice
from elora.april.memory import IST
from elora.security import now

from .conftest import PASSWORD, dm, drain, say, sql

TENSE = "Bala sounds let down.\nKIND: FRUSTRATION\nQUOTE: \"நீ என்னைக் கேட்பதே இல்லை\""


async def chat(a, b, *people, checkins=True) -> str:
    """A direct chat in which `people` let April read their messages; `a` wants check-ins, at any hour."""
    conv = await dm(a, b)
    for u in people:
        await u.patch(f"/conversations/{conv}/settings", {"ai_consent": True})
    await a.put("/privacy", {**await a.get("/privacy"), "conflict_checkins": checkins, "quiet_start": 0, "quiet_end": 0})
    return conv


async def settle(conv: str) -> None:
    await sql("update conversations set last_message_at = now() - interval '10 minutes' where id = :c", c=conv)
    await drain()


async def nudges(u, kind="RECONNECT"):
    return [n for n in (await u.get("/notifications"))["items"] if n["kind"] == kind]


async def test_check_in_arrives_by_itself_and_only_to_who_asked(family):
    _, (a, b) = await family("Asha", "Bala")
    conv = await chat(a, b, a, b)
    await say(b, conv, "You never listen, forget it")
    async with db.session() as s:
        await reconnect.settled(s, uuid.UUID(conv))
    assert await a.get("/mediation/signals") == []  # they may still be talking
    await settle(conv)
    found = await a.get("/mediation/signals")
    assert len(found) == 1 and "guess" in found[0]["note"]
    [n] = await nudges(a)
    assert n["link"] == f"/reconnect?signal={found[0]['id']}" and n["is_nudge"]
    assert "Bala" not in n["title"] + n["body"] and "listen" not in n["title"] + n["body"]
    assert await b.get("/mediation/signals") == [] and await nudges(b) == []
    await a.post(f"/mediation/signals/{found[0]['id']}/dismiss")
    await say(b, conv, "whatever")
    await settle(conv)
    assert await a.get("/mediation/signals") == [] and len(await nudges(a)) == 1  # left alone for a few days


async def test_no_check_in_without_opt_in_author_consent_or_safety(family):
    _, (a, b, c, d) = await family("Asha", "Bala", "Chitra", "Deepa")
    off = await chat(a, b, a, b, checkins=False)
    await say(b, off, "You never listen")
    await settle(off)
    unread = await chat(a, c, a)  # Chitra hasn't let April read her messages
    await say(c, unread, "You never listen")
    await settle(unread)
    unsafe = await chat(a, d, a, d)
    await say(d, unsafe, "You never listen. I will hit you, he threatened me")
    await settle(unsafe)
    assert await a.get("/mediation/signals") == [] and await nudges(a) == []


async def test_check_in_waits_for_quiet_hours(family):
    _, (a, b) = await family("Asha", "Bala")
    conv = await chat(a, b, a, b)
    p = await a.get("/privacy")
    hour = (now() + timedelta(hours=5, minutes=30)).hour
    await a.put("/privacy", {**p, "quiet_start": hour, "quiet_end": (hour + 2) % 24})
    await say(b, conv, "You never listen")
    await settle(conv)
    assert len(await a.get("/mediation/signals")) == 1 and await nudges(a) == []
    await a.put("/privacy", p)
    async with db.session() as s:
        await jobs.hourly(s)
        await jobs.hourly(s)
    assert len(await nudges(a)) == 1


async def test_model_reads_other_languages_and_must_quote_real_words(family, stub):
    _, (a, b, c) = await family("Asha", "Bala", "Chitra")
    conv = await chat(a, b, a, b)
    await say(a, conv, "அம்மா, நான் நாளை வர முடியாது")
    await say(b, conv, "நீ என்னைக் கேட்பதே இல்லை, விடு")
    stub.replies = [TENSE] * 4  # "tomorrow" is a possible plan, so notes are asked for as well
    await settle(conv)
    assert [s["kind"] for s in await a.get("/mediation/signals")] == ["FRUSTRATION"]
    other = await chat(a, c, a, c)
    await say(a, other, "Did you call the plumber?")
    await say(c, other, "Yes, tomorrow at ten")
    stub.replies = ["KIND: HURTFUL_WORDS\nQUOTE: I hate this family"]
    await settle(other)
    assert len(await a.get("/mediation/signals")) == 1


async def test_a_check_in_needs_prism_and_april_to_agree(family, stub):
    _, (a, b, c) = await family("Asha", "Bala", "Chitra")
    conv = await chat(a, b, a, b)
    await say(a, conv, "நீ என்னைக் கேட்பதே இல்லை")
    await say(b, conv, "Haha, you say that every day")
    stub.calm, stub.replies = 0.9, [TENSE]
    await settle(conv)
    assert await a.get("/mediation/signals") == [] and stub.replies == [TENSE]  # April wasn't even asked
    other = await chat(a, c, a, c)
    await say(a, other, "Did you eat?")
    await say(c, other, "நீ என்னைக் கேட்பதே இல்லை")
    stub.calm, stub.replies = 0.04, [TENSE]
    await settle(other)
    assert (await sql("select confidence from conflict_signals where user_id = :u", u=a.id))[0][0] == 0.96


async def test_check_ins_still_work_when_prism_is_down(family, stub):
    _, (a, b) = await family("Asha", "Bala")
    conv = await chat(a, b, a, b)
    await say(a, conv, "Did you eat?")
    await say(b, conv, "நீ என்னைக் கேட்பதே இல்லை")
    stub.calm, stub.replies = None, [TENSE]
    await settle(conv)
    assert len(await a.get("/mediation/signals")) == 1


async def test_settled_chat_puts_plans_on_a_private_calendar(family, stub):
    fam, (a, b) = await family("Asha", "Bala")
    conv = await chat(a, b, a, b, checkins=False)
    day = (now().astimezone(IST) + timedelta(days=9)).date()
    lunch, day = f"Lunch at my place next {day:%A}", str(day)
    for u, t in ((a, "Shall we meet?"), (b, lunch), (a, "Yes, I'll bring payasam")):
        await say(u, conv, t)
    calm = "They get along.\nKIND: CALM\nQUOTE: none"
    stub.replies = [calm, f"2 | EVENT | {day} 13:00 | Lunch at Bala's place\n9 | EVENT | {day} | A line nobody wrote", calm, "NONE"]
    await settle(conv)
    ideas = await a.get("/events/suggestions") + await b.get("/events/suggestions")
    # Nobody said an hour, so the model's own guess at one is dropped.
    assert [(i["text"], i["date"], i["time"]) for i in ideas] == [("Lunch at Bala's place", day, None)]
    assert await a.get("/events") == [] == await b.get("/events")  # the family calendar isn't touched
    owner, other = (a, b) if await a.get("/events/suggestions") else (b, a)
    await other.post(f"/events/suggestions/{ideas[0]['memory_id']}/answered", expect=404)
    assert "Lunch at Bala" in (await owner.get("/events/calendar.ics")).decode()
    assert "Lunch at Bala" not in (await other.get("/events/calendar.ics")).decode()
    await owner.post(f"/events/suggestions/{ideas[0]['memory_id']}/answered")
    assert await owner.get("/events/suggestions") == []
    chats = len(stub.chats)
    await settle(conv)  # nothing new was said, so nothing is sent to the model again
    assert len(stub.chats) == chats


async def test_talk_uses_only_readable_messages_and_drafts_an_apology(family, stub):
    _, (a, b) = await family("Asha", "Bala")
    conv = await chat(a, b, a, checkins=False)
    await say(a, conv, "I am busy, stop calling")
    await say(b, conv, "Private words April may not read")
    stub.replies = ["That sounds hard."]
    r = await a.post("/mediation/check-in", {"text": "I snapped at him", "person_id": b.person})
    sent = json.dumps(stub.chats[-1])
    assert "stop calling" in sent and "Private words" not in sent and r["can_rehearse"]
    stub.replies = ["Bala, I snapped at you on the phone. I'm sorry."]
    body = {"session_id": r["session_id"], "person_id": b.person}
    draft = await a.post("/mediation/apology", body)
    assert draft["action"] == "SEND_MESSAGE" and draft["user_id"] == b.id and "sorry" in draft["text"]
    assert len((await b.get(f"/conversations/{conv}/messages"))["items"]) == 2  # nothing was sent
    await b.post("/mediation/apology", body, expect=404)
    unsafe = await a.post("/mediation/check-in", {"text": "He hit me", "person_id": b.person})
    assert unsafe["safety"]
    await a.post("/mediation/apology", {**body, "session_id": unsafe["session_id"]}, expect=403)


async def spoken(user, talk, text):
    out: list = []

    async def js(d):
        out.append(d)

    async def by(d):
        out.append(d)
    v = voice.VoiceSession(user, "en-IN", js, by, talk)
    await v.open()
    await v.to("LISTENING")
    await v.respond(text)
    await v.generation.task
    await v.close()
    return v, "".join(d["delta"] for d in out if isinstance(d, dict) and d.get("type") == "reply")


async def test_voice_talk_keeps_the_safety_rule_and_rehearsal_is_saved(family, stub):
    _, (a, b) = await family("Asha", "Bala")
    v, said = await spoken(uuid.UUID(a.id), voice.ReconnectTalk(uuid.UUID(b.person)), "I am afraid of him")
    assert "112" in said and not stub.chats
    again = await a.post("/mediation/check-in", {"text": "hello", "session_id": str(v.record)})
    assert again["safety"]  # a typed follow-up stays safe too
    s = await a.post("/simulations", {"scenario": "I want to tell him I am moving away", "person_id": b.person})
    stub.replies = ["When did you decide this?"]
    _, said = await spoken(uuid.UUID(a.id), voice.RehearsalTalk(uuid.UUID(s["id"])), "I got a job in Pune")
    assert stub.voices[-1] == "shubh_hi_customer"  # the partner never has April's voice
    lines = (await a.get(f"/simulations/{s['id']}"))["messages"]
    assert [(x["role"], x["body"]) for x in lines] == [("USER", "I got a job in Pune"),
                                                       ("SIMULATED", "When did you decide this?")]


async def test_catch_up_is_private_and_skips_people_who_said_no(family, stub):
    fam, (a, b, c) = await family("Asha", "Bala", "Chitra")
    g = (await a.post("/conversations/groups", {"title": "Trip", "family_id": fam["id"], "member_ids": [b.id, c.id]}))["id"]
    for u in (a, b):
        await u.patch(f"/conversations/{g}/settings", {"ai_consent": True})
    await say(c, g, "My secret plan")
    await say(a, g, "Train at six")
    await say(b, g, "I'll bring lunch")
    await c.post(f"/april/catch-up/{g}", expect=422)
    await say(a, g, "Who has the tickets?")
    stub.replies = ["- Train at six (Asha)"]
    r = await c.post(f"/april/catch-up/{g}")
    assert r["messages"] == 3 and "secret plan" not in json.dumps(stub.chats)


async def test_calendar_file_and_anniversary(family, signup):
    fam, (a, b) = await family("Asha", "Bala")
    out = await signup("Outsider")
    e = await a.post("/events", {"family_id": fam["id"], "title": "Lunch; at Amma's, 12", "kind": "GATHERING",
                                 "starts_at": (now() + timedelta(days=3)).isoformat()})
    assert b"SUMMARY:Lunch\\; at Amma's\\, 12\r\n" in await b.get("/events/calendar.ics")
    assert b"Lunch" in await b.get("/events/calendar.ics", event_id=e["id"])
    await out.get("/events/calendar.ics", expect=404, event_id=e["id"])
    then = now() + timedelta(days=1)
    await a.post("/events", {"family_id": fam["id"], "title": "Amma and Appa", "kind": "ANNIVERSARY",
                             "starts_at": then.replace(year=then.year - 20, day=min(then.day, 28)).isoformat()})
    await b.put("/privacy", {**await b.get("/privacy"), "quiet_start": 0, "quiet_end": 0})
    async with db.session() as s:
        await jobs.hourly(s)
    if then.day <= 28:
        assert any("Amma and Appa" in n["title"] for n in await nudges(b, "ANNIVERSARY"))


async def test_password_change_signs_out_other_devices(signup):
    a = await signup("Asha")
    await a.post("/auth/password", {"current_password": "not the one", "new_password": "a-brand-new-secret-9"}, expect=403)
    await a.post("/auth/password", {"current_password": PASSWORD, "new_password": "a-brand-new-secret-9"})
    assert len(await a.get("/auth/sessions")) == 1


async def test_a_quarrel_never_becomes_a_note(family, stub):
    _, (a, b) = await family("Asha", "Bala")
    conv = await chat(a, b, a, b, checkins=False)
    for u, t in ((a, "You never tell me anything"), (b, "Do what you want then"), (a, "I will bring the papers tomorrow")):
        await say(u, conv, t)
    stub.replies = [TENSE.replace("நீ என்னைக் கேட்பதே இல்லை", "Do what you want then"),
                    "1 | LIFE_UPDATE | none | Bala never tells you anything\n3 | COMMITMENT | none | You promised to bring papers",
                    "KIND: CALM", "NONE"]
    await settle(conv)
    notes = await a.get("/memories") + await b.get("/memories")
    assert [n["content"] for n in notes] == ["You promised to bring papers"]


async def test_a_plan_in_a_group_reaches_only_those_who_switched_april_on(family, stub):
    fam, (a, b, c) = await family("Asha", "Bala", "Chitra")
    group = (await a.post("/conversations/groups", {"title": "Trip", "family_id": fam["id"], "member_ids": [b.id, c.id]}))["id"]
    for u in (a, b):
        await u.patch(f"/conversations/{group}/settings", {"ai_consent": True})
    day = (now().astimezone(IST) + timedelta(days=5)).date()
    await say(b, group, f"We leave for Munnar at 6 on {day:%A} morning")  # one line is enough when it is a plan
    stub.replies = [f"1 | EVENT | {day} 06:00 | You leave for Munnar"] * 2
    await settle(group)
    got = [[(i["text"], i["time"]) for i in await u.get("/events/suggestions")] for u in (a, b, c)]
    assert got == [[("You leave for Munnar", "06:00")], [("You leave for Munnar", "06:00")], []]
    assert await c.get("/events") == []
