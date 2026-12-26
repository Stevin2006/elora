"""The family circle on the home page, and dates that were said out loud."""
from datetime import UTC, date, datetime

import pytest

from elora.april.memory import _date, _event_date, _when, planned_day


@pytest.mark.parametrize(("said", "model", "expect"), [
    ("Amma's check-up is on 9 January at 10", "2026-12-25", date(2027, 1, 9)),  # the model's own slip
    ("See you on January 9th", None, date(2027, 1, 9)),
    ("the wedding was on 20 Dec", "2026-12-20", date(2026, 12, 20)),
    ("lunch next Sunday", "2027-01-03", date(2027, 1, 3)),
    ("9 January or 10 January", "2027-01-10", date(2027, 1, 10)),
    ("on 31 February", "bad", None)])
def test_a_spoken_date_beats_the_models_arithmetic(said, model, expect):
    assert _event_date(_date(model), said, datetime(2026, 12, 25, tzinfo=UTC)) == expect


async def test_circle_orders_by_last_talk_and_leaves_out_strangers(family):
    _, (a, b, c) = await family("Asha", "Bala", "Chitra")
    _, (stranger, _) = await family("Zoya", "Yash")
    conv = (await a.post("/conversations/direct", {"user_id": c.id}))["id"]
    await a.post(f"/conversations/{conv}/messages", {"client_id": "x1x1x1x1", "body": "Hello"})
    rows = await a.get("/april/circle")
    assert [r["person"]["name"] for r in rows] == ["Chitra", "Bala"]
    assert rows[0]["last_talked_at"] and rows[1]["last_talked_at"] is None
    assert [r["person"]["name"] for r in await stranger.get("/april/circle")] == ["Yash"]
    await a.put(f"/people/{rows[1]['person']['id']}/preferences", {"nudges": False, "briefings": True})
    assert [r["person"]["name"] for r in await a.get("/april/circle")] == ["Chitra"]


async def test_a_briefing_follows_the_readers_language(family):
    fam, (a, b) = await family("Asha", "Bala")
    await b.post("/posts", {"body": "New house keys", "type": "MILESTONE", "audience": {"family_ids": [fam["id"]]}})
    texts = [i["text"] for i in (await a.get(f"/april/briefing/{b.person}"))["items"]]
    assert "Posted: “New house keys”" in texts
    await a.patch("/users/me", {"preferred_language": "ta-IN"})
    texts = [i["text"] for i in (await a.get(f"/april/briefing/{b.person}"))["items"]]
    assert "பதிவு: “New house keys”" in texts


@pytest.mark.parametrize("said,model,expect", [
    ("We leave on Saturday evening at 6", "2026-12-26 18:00", date(2026, 12, 26)),
    ("We leave at 6 on Saturday morning", "2026-12-26 06:00", date(2027, 1, 2)),  # six has passed
    ("Lunch at ours on Saturday", "2026-12-26", date(2026, 12, 26)),
    ("Lunch at ours next Saturday", "2026-12-26", date(2027, 1, 2)),
    ("Lunch at ours next Saturday", "2027-01-02", date(2027, 1, 2)),
    ("Let us start today at 6 itself", "2026-12-26 06:00", date(2026, 12, 26)),
    ("Lunch at ours on Sunday", "2026-12-26", date(2026, 12, 27)),
    ("I will bring 2 boxes", "2026-12-26", None),  # no day was said: the model fell back on today
    ("We leave on Saturday", "none", None),
])
def test_a_weekday_said_on_that_same_day(said, model, expect):
    saturday_11am = datetime(2026, 12, 26, 5, 30, tzinfo=UTC)
    assert planned_day(said, *_when(model), saturday_11am) == expect
