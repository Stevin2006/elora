"""Turns consented conversation into memories, privately for one owner, with provenance."""
import re
import uuid
from datetime import date, datetime, timedelta
from datetime import time as clock
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..consent import active
from ..infra import enqueue
from ..models import Memory, MemorySource, Person, UserProfile
from ..security import now
from . import prompts, provider

SENSITIVE_DAYS = 90
IST = ZoneInfo("Asia/Kolkata")
KINDS = set(prompts.NOTE_KINDS)
WEIGHT = {"COMMITMENT": 0.9, "EVENT": 0.8, "HEALTH_UPDATE": 0.8, "FOLLOW_UP": 0.7, "PERSONAL_MILESTONE": 0.7}
NOTE = re.compile(r"^\W*(\d+)\s*\|\s*([A-Z_]+)\s*\|\s*([^|]*?)\s*\|\s*(.+?)\s*$", re.M)
# A date is only believed when the line it came from talks about time at all, in any of the four languages.
WHEN = re.compile(r"\d|\b(mon|tues?|wednes|thurs?|fri|satur|sun)day|\b(today|tonight|tomorrow|weekend|next|month|week)\b|"
                  r"\b(naal[ai]|naalaikku|innaikku|naale|innu|kal|aaj|parso|agle|adutha|"
                  r"(thinga|chevva|budha?n?|vyaazha|velli|sani|nyaayi[rt]u?)\w*|(som|mangal|budh|guru|shukra?|shani|ravi)vaar)\b|"
                  r"நாளை|இன்று|இன்னைக்கு|அடுத்த|கிழமை|மாதம்|വാരം|നാളെ|ഇന്ന്|അടുത്ത|ആഴ്ച|മാസം|कल|आज|परसों|अगले|वार|महीन", re.I)
TODAY = re.compile(r"\b(today|tonight|now|innaikku|innu|aaj)\b|இன்று|இன்னைக்கு|ഇന്ന്|आज", re.I)


# An hour is only believed when the line has a number, or a word for noon, in it.
HOUR = re.compile(r"\d|\b(noon|midday|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b|மணி|മണി|बजे|"
                  r"\b(mani|baje|manikku)\b", re.I)


def _when(raw: str) -> tuple[date | None, clock | None]:
    """'2026-12-30 18:30' or only the day."""
    day, _, hour = raw.strip().replace("T", " ").partition(" ")
    try:
        at = clock.fromisoformat(hour.strip()) if hour.strip() else None
    except ValueError:
        at = None
    return _date(day), at.replace(tzinfo=None) if at else None


def _date(raw) -> date | None:
    try:
        return date.fromisoformat(raw) if raw else None
    except (ValueError, TypeError):
        return None


_MONTHS = ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
_M = r"(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*"
_SAID = re.compile(rf"\b(\d{{1,2}})(?:st|nd|rd|th)?(?:\s+of)?\s+{_M}\b|\b{_M}\s+(\d{{1,2}})(?:st|nd|rd|th)?\b", re.I)


def spoken_date(text: str, today: date, back: int = 0) -> date | None:
    """The one day and month named in the text, in the coming year unless it was at most `back` days ago."""
    said = _SAID.findall(text)
    if len(said) != 1:
        return None
    d1, m1, m2, d2 = said[0]
    for year in (today.year, today.year + 1):
        try:
            day = date(year, _MONTHS.index((m1 or m2).lower()) + 1, int(d1 or d2))
        except ValueError:
            continue
        if day >= today - timedelta(days=back):
            return day
    return None


# Monday first. Written as people say them; Tamil also typed in English letters.
_DAYS = [r"\bmon(day)?\b|\bthinga\w*|\bsom(vaar|war)\b|திங்க|തിങ്കള|सोमवार", r"\btue(s|sday)?\b|\bchevva\w*|\bmangal(vaar|war)\b|செவ்வா|ചൊവ്വ|मंगलवार",
         r"\bwed(nesday)?\b|\bbudh?a[nr]?\w*|\bbudh(vaar|war)\b|புதன்|ബുധന|बुधवार", r"\bthu(rs|rsday)?\b|\bvyaazha\w*|\bguru(vaar|war)\b|வியாழ|വ്യാഴ|गुरुवार",
         r"\bfri(day)?\b|\bvelli\w*|\bshukra?(vaar|war)\b|வெள்ளிக்கிழமை|വെള്ളിയാഴ്ച|शुक्रवार", r"\bsat(urday)?\b|\bsani\w*|\bshani(vaar|war)\b|சனிக்கிழமை|ശനിയാഴ്ച|शनिवार",
         r"\bsun(day)?\b|\bnyaayi\w*|\bravi(vaar|war)\b|ஞாயி|ഞായ|रविवार|इतवार"]
_LATER = re.compile(r"\bnext\b|\b(adutha|agle|agla)\b|அடுத்த|அடுத்து|അടുത്ത|अगल", re.I)


def named_day(text: str, today: date, guess: date | None) -> date | None:
    """The model sometimes copies the wrong date for a weekday. If one weekday was said, the date must fall on it, and
    without "next" it is the coming one."""
    said = [i for i, pat in enumerate(_DAYS) if re.search(pat, text, re.I)]
    if len(said) != 1 or not guess:
        return guess
    coming = today + timedelta(days=(said[0] - today.weekday()) % 7)
    if guess.weekday() == said[0] and today <= guess and (_LATER.search(text) or guess - coming < timedelta(days=7)):
        return guess
    return coming


def _event_date(model: date | None, excerpt: str, at: datetime) -> date | None:
    """A day and month that were actually said win over the model's own arithmetic, which it sometimes gets wrong."""
    day = spoken_date(excerpt, at.date(), back=60)
    if not day or model and (model.month, model.day) == (day.month, day.day):
        return model
    return day


def planned_day(said: str, guess: date | None, hour: clock | None, at: datetime) -> date | None:
    """The day a line said at `at` is about. The model falls back on today when no day was said, so today is believed
    only if the line says so, or names today's weekday: then it is today, or in a week if that hour has passed."""
    local = at.astimezone(IST)
    today = local.date()
    if not spoken_date(said, today, back=60):
        guess = named_day(said, today, guess)
        named = [i for i, pat in enumerate(_DAYS) if re.search(pat, said, re.I)]
        if guess == today and named == [today.weekday()] and not TODAY.search(said):
            return today + timedelta(days=7) if _LATER.search(said) or hour and hour <= local.time() else today
    return _event_date(None if guess == today and not TODAY.search(said) else guess, said, at)


def _numbered(owner: uuid.UUID, lines: list[tuple[uuid.UUID, str]], names: dict) -> list[str]:
    return [f"{i}. {'You' if who == owner else names.get(who, 'Someone').split()[0]}: {' '.join(text.split())[:600]}"
            for i, (who, text) in enumerate(lines, 1)]


async def extract(db: AsyncSession, owner: uuid.UUID, lines: list[tuple[uuid.UUID, str]], *, source_type: str,
                  source_id: uuid.UUID, at: datetime, call_id: uuid.UUID | None = None, tense: bool = False) -> int:
    """`lines` must already contain only speakers who consented. After a tense chat only plans and promises are kept,
    so nobody meets the quarrel again as a note. Returns how many memories were saved."""
    if not lines or not provider.enabled():
        return 0
    speakers = {s for s, _ in lines} | {owner}
    names = dict((await db.execute(select(UserProfile.user_id, UserProfile.display_name).where(
        UserProfile.user_id.in_(speakers)))).all())
    day = at.astimezone(IST).date()
    raw = await provider.chat([
        {"role": "system", "content": prompts.NOTES.format(
            today=f"{day:%A %d %B %Y}", most=12 if call_id else 6,
            days=", ".join(f"{d:%A} {d}" for d in (day + timedelta(days=i) for i in range(1, 15))))},
        {"role": "user", "content": "\n".join(_numbered(owner, lines, names))[:24_000]}],
        max_tokens=900, temperature=0.1, direct=True)
    found = []
    for n, kind, when, note in NOTE.findall(raw):
        if not 1 <= int(n) <= len(lines) or len(lines[int(n) - 1][1].split()) < 3:
            continue
        said = lines[int(n) - 1][1]
        guess, hour = _when(when) if WHEN.search(said) else (None, None)
        hour = hour if HOUR.search(said) else None
        date_ = planned_day(said, guess, hour, at)
        if tense and not date_ and kind != "COMMITMENT":
            continue
        if any(m["line"] == n and m["event_date"] == date_ for m in found):
            continue  # the same line told twice
        found.append({"line": n, "type": kind, "content": note, "excerpt": " ".join(said.split()), "confidence": 0.8,
                      "importance": WEIGHT.get(kind, 0.6), "event_date": date_,
                      "event_time": hour if date_ else None})
    for m in found:  # an outing and the promise to come to it are one thing on the calendar
        same = next((e for e in found if e["type"] == "EVENT" and e["event_date"] == m["event_date"]), None)
        if m["type"] == "COMMITMENT" and m["event_date"] and same:
            same["event_time"] = same["event_time"] or m["event_time"]
            m["event_date"] = m["event_time"] = None
    others = list(await db.scalars(select(Person.id).where(Person.user_id.in_(speakers - {owner}))))
    return await save(db, owner, found, others, source_type=source_type, source_id=source_id, at=at, call_id=call_id,
                      speakers=speakers)


async def save(db: AsyncSession, owner, found: list[dict], people: list[uuid.UUID], *, source_type, source_id, at,
               call_id, speakers) -> int:
    kept = 0
    for m in found[:20]:
        kind, content, excerpt = m["type"], m["content"].strip()[:600], m["excerpt"][:300]
        if kind not in KINDS or not content:
            continue
        expires = None
        if kind == "HEALTH_UPDATE":
            if not call_id or not all([await active(db, s, "HEALTH_MEMORY", context_id=call_id) for s in speakers]):
                continue
            expires = now() + timedelta(days=SENSITIVE_DAYS)
        twin = await db.scalar(select(Memory).where(
            Memory.owner_user_id == owner, Memory.memory_type == kind, Memory.status != "DELETED",
            func.similarity(Memory.content, content) > 0.6).limit(1))
        source = {"source_type": source_type, "source_id": source_id, "source_timestamp": at, "excerpt": excerpt}
        if twin:
            if not await db.scalar(select(MemorySource.id).where(MemorySource.memory_id == twin.id,
                                                                 MemorySource.source_id == source_id)):
                db.add(MemorySource(memory_id=twin.id, **source))
            continue
        consent = await active(db, owner, "AI_MEMORY", context_id=call_id) if call_id else None
        mem = Memory(id=uuid.uuid4(), owner_user_id=owner, related_person_ids=people, memory_type=kind, content=content,
                     importance_score=m["importance"], status="ACTIVE", extraction_confidence=m["confidence"],
                     event_date=m["event_date"], event_time=m["event_time"], consent_id=consent.id if consent else None, expires_at=expires)
        db.add(mem)
        await db.flush()
        db.add(MemorySource(memory_id=mem.id, **source))
        await enqueue(db, "index", {"type": "MEMORY", "id": mem.id})
        kept += 1
    return kept
