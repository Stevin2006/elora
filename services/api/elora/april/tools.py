"""April's internal tools. Typed in, typed out, permission-checked against the calling user.

READ tools run freely. PROPOSE tools never act: they return a card the user must confirm through the normal API.
"""
import asyncio
import re
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import and_, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from ..authz import not_blocked, person_visible, require_person
from ..errors import ApiError, invalid
from ..infra import audit, rate_limit
from ..kinship.labels import english, explain
from ..models import ConsentRecord, Memory, Person, Reminder, UserProfile, VoiceAuthorization, VoiceProfile
from ..security import now
from ..views import KinLookup, friend_ids, kin_lookup
from . import briefing, retrieval
from .retrieval import Evidence, Filters, Scope


@dataclass
class Ctx:
    db: AsyncSession
    user_id: uuid.UUID
    scope: Scope
    _kin: KinLookup | None = None
    _friends: list[Person] | None = None

    async def kin(self) -> KinLookup:
        if self._kin is None:
            self._kin = await kin_lookup(self.db, self.user_id, cross_network=self.scope.conversation_id is None)
        return self._kin

    async def friends(self) -> list[Person]:
        """Accepted friends outside the family. April may know who they are; briefings stay a family matter."""
        if self._friends is None:
            family = (await self.kin()).people
            self._friends = [p for p in await self.db.scalars(select(Person).where(
                Person.user_id.in_(friend_ids(self.user_id)), not_blocked(self.user_id, Person.user_id))
                .order_by(Person.display_name).limit(40)) if p.id not in family]
        return self._friends


class In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Empty(In):
    pass


class PersonArg(In):
    person_id: uuid.UUID


class SearchArg(In):
    query: str = Field(max_length=500)
    since: datetime | None = None
    until: datetime | None = None
    author_ids: list[uuid.UUID] = []
    limit: int = Field(10, ge=1, le=20)


class CommitmentArg(In):
    person_ids: list[uuid.UUID] = []


class TreeArg(In):
    person_ids: list[uuid.UUID] = Field([], description="Also say how others are related to these people")


class ReminderArg(In):
    text: str = Field(min_length=1, max_length=300)
    due_at: AwareDatetime
    person_id: uuid.UUID | None = None
    reminder_id: uuid.UUID | None = Field(None, description="Set when an existing reminder is being corrected")


class DraftArg(In):
    person_id: uuid.UUID
    text: str = Field(min_length=1, max_length=2000)


class RehearseArg(In):
    person_id: uuid.UUID | None = None
    scenario: str = Field("", max_length=1000)


class Proposal(BaseModel):
    """Something April suggests. Nothing has happened yet."""

    action: Literal["CREATE_REMINDER", "SEND_MESSAGE", "START_CALL", "START_REHEARSAL"]
    title: str
    person_id: uuid.UUID | None = None
    user_id: uuid.UUID | None = None
    text: str = ""
    due_at: datetime | None = None
    reminder_id: uuid.UUID | None = None  # the saved reminder this would change, instead of making another


class ProfileOut(BaseModel):
    name: str
    relationship: str | None
    birth_date: str | None
    language: str | None


class EvidenceOut(BaseModel):
    model_config = ConfigDict(arbitrary_types_allowed=True)
    items: list[Evidence]


class VoicesOut(BaseModel):
    owners: list[uuid.UUID]


async def _profile(c: Ctx, a: PersonArg) -> ProfileOut:
    p = await require_person(c.db, c.user_id, a.person_id)
    kin = (await c.kin()).person(p.id)
    lang = await c.db.scalar(select(UserProfile.communication_language).where(UserProfile.user_id == p.user_id)) \
        if p.user_id else None
    return ProfileOut(name=p.display_name, relationship=kin.label if kin else None, language=lang,
                      birth_date=p.birth_date.isoformat() if p.birth_date else None)


async def _relationship(c: Ctx, a: PersonArg) -> EvidenceOut:
    kin = await c.kin()
    out = []
    if kin.me and a.person_id in kin.people:
        name = kin.people[a.person_id].display_name
        for r in kin.graph.relationships(kin.me, a.person_id):
            genders = [kin.graph.nodes[i].gender for i in r.path[1:]]
            out.append(Evidence(ref="", type="RELATIONSHIP", id=a.person_id, title=english(r), score=2,
                                text=explain(name, r, genders), link=f"/tree?person={a.person_id}"))
    return EvidenceOut(items=out)


async def _graph(c: Ctx, a: SearchArg) -> EvidenceOut:
    kin = await c.kin()
    out = []
    for p in mentioned(kin, a.query):
        out += (await _relationship(c, PersonArg(person_id=p.id))).items[:2]
    return EvidenceOut(items=out[:a.limit])


def told_apart(kin: KinLookup) -> dict[uuid.UUID, str]:
    """Everyone's name. Two people called Meera become "Meera (your aunt)" and "Meera (your cousin's wife)", or one of them
    would seem to be married to her own son."""
    same: dict[str, list[uuid.UUID]] = {}
    for i, p in kin.people.items():
        same.setdefault((p.display_name.casefold().split() or [""])[0], []).append(i)
    out = {i: p.display_name for i, p in kin.people.items()}
    for ids in same.values():
        if len(ids) < 2 or len({out[i].casefold() for i in ids}) == len(ids) and all(len(out[i].split()) > 1 for i in ids):
            continue
        tags: dict[uuid.UUID, str] = {}
        for i in ids:
            near = {s.kind: kin.people[s.to].display_name for s in kin.graph.adj[i] if s.to in kin.people}
            tags[i] = "the person asking" if i == kin.me else f"your {rel.label}" if (rel := kin.person(i)) else ""
            if not tags[i] or list(tags.values()).count(tags[i]) > 1:
                more = next((f"{word} {near[k]}" for k, word in (("P", "married to"), ("U", "child of"), ("D", "parent of")) if k in near), "")
                tags[i] = ", ".join(x for x in (tags[i], more) if x)
        for i in ids:
            if tags[i]:
                out[i] = f"{out[i]} ({tags[i]})"
    return out


async def _tree(c: Ctx, a: TreeArg) -> EvidenceOut:
    """The tree as one source, by side of the family: everyone I may know of, how they are related to me, and their
    closest links. Every relation is worked out by the kinship engine, also between two others when they are named."""
    kin, own = await c.kin(), (await kin_lookup(c.db, c.user_id)).people
    g, names = kin.graph, told_apart(kin)
    if not kin.me or len(names) < 2:
        return EvidenceOut(items=[Evidence(ref="", type="RELATIONSHIP", id=kin.me or c.user_id, title="Family tree", score=2,
                                           link="/tree", text="Nobody else is in their family tree yet. They can add "
                                                              "relatives in Family.")])
    found = {i: r[0] for i in names if i != kin.me and (r := g.relationships(kin.me, i, limit=1))}
    order = [*sorted(found, key=lambda i: (len(found[i].path), names[i])), *(i for i in names if i != kin.me and i not in found)][:80]

    def line(i: uuid.UUID) -> str:
        p, rel = kin.people[i], kin.person(i)
        bits = [rel.label + (f" ({rel.native_label})" if rel.native_label else "")] if rel else []
        for kind, word in (("U", "child of"), ("P", "married to")):
            if near := [names[s.to] for s in g.adj[i] if s.kind == kind]:
                bits.append(f"{word} {' and '.join(near)}")
        if i not in own:
            bits.append("in a relative's other family")  # found through someone, so no birthday
        elif p.birth_date:
            bits.append(f"born {p.birth_date:%d %B %Y}" if i in a.person_ids else f"born in {p.birth_date.year}")
        if p.is_deceased:
            bits.append("has died")
        return f"- {names[i]}: {'; '.join(bits)}"

    def side(i: uuid.UUID) -> str:
        label = kin.person(i).label if i in found else ""
        return ("Relation not known" if not label else "Father's side" if "paternal" in label else
                "Mother's side" if "maternal" in label else "Closest family, and others by marriage")
    groups: dict[str, list[str]] = {}
    for i in order:
        groups.setdefault(side(i), []).append(line(i))
    lines = [f"{names[kin.me]} is asking. {len(names) - 1} others are in the tree."]
    for who in [i for i in a.person_ids if i in names and i != kin.me][:3]:
        everyone = [kin.me, *order]
        theirs = {i: english(r[0]).replace("your ", "their ") for i in everyone if i != who and (r := g.relationships(who, i, limit=1))}
        lines.append(f"To {names[who]}: " + "; ".join(f"{names[i]} is the {label}" for i, label in theirs.items()) + ".")
        if none := [names[i] for i in everyone if i != who and i not in theirs]:  # said outright, or she works one out herself
            lines.append(f"Not related to {names[who]} by any name the tree has: {', '.join(none)}.")
    counted = []
    for word in KIN_WORDS:  # counted here, because she miscounts a long list
        if who := [names[i] for i in order if i in found and _is_kin(kin.person(i).label, word)]:
            counted.append(f"{word}: {len(who)} ({', '.join(who)})")
    if counted:
        lines.append("Counted: " + "; ".join(counted) + ".")
    for head in ("Closest family, and others by marriage", "Father's side", "Mother's side", "Relation not known"):
        if head in groups:
            lines += [f"{head} ({len(groups[head])}):", *groups[head]]
    return EvidenceOut(items=[Evidence(ref="", type="RELATIONSHIP", id=kin.me, title="Family tree", score=2,
                                       text="\n".join(lines), link="/tree")])


def _searcher(types: set[str]) -> Callable[[Ctx, SearchArg], Awaitable[EvidenceOut]]:
    async def run(c: Ctx, a: SearchArg) -> EvidenceOut:
        return EvidenceOut(items=await retrieval.search(c.db, c.scope, a.query, Filters(
            a.since, a.until, set(a.author_ids), types), a.limit))
    return run


async def _events(c: Ctx, a: Empty) -> EvidenceOut:
    return EvidenceOut(items=await retrieval.upcoming_events(c.db, c.scope))


async def _commitments(c: Ctx, a: CommitmentArg) -> EvidenceOut:
    about = Memory.related_person_ids.overlap(a.person_ids) if a.person_ids else true()
    rows = await c.db.scalars(select(Memory).where(
        about,
        Memory.owner_user_id == c.user_id, Memory.status == "ACTIVE",
        Memory.memory_type.in_(["COMMITMENT", "FOLLOW_UP", "UNRESOLVED_TOPIC"]))
        .order_by(Memory.follow_up_date.nulls_last(), Memory.importance_score.desc()).limit(8))
    return EvidenceOut(items=[Evidence(ref="", type="MEMORY", id=m.id, text=m.content, when=m.created_at, score=1,
                                       title=m.memory_type, link="/memories", inferred=m.extraction_confidence < 1)
                              for m in rows])


async def _brief(c: Ctx, a: PersonArg) -> briefing.Briefing:
    return await briefing.build(c.db, c.user_id, a.person_id)


async def _voices(c: Ctx, a: Empty) -> VoicesOut:
    return VoicesOut(owners=list(await c.db.scalars(select(VoiceProfile.owner_id).join(
        VoiceAuthorization, VoiceAuthorization.voice_profile_id == VoiceProfile.id).join(
        ConsentRecord, ConsentRecord.id == VoiceAuthorization.consent_id).where(
        VoiceAuthorization.recipient_id == c.user_id, ConsentRecord.status == "ACTIVE",
        VoiceProfile.status == "ENROLLED"))))


async def _reminder(c: Ctx, a: ReminderArg) -> Proposal:
    if a.person_id:
        await require_person(c.db, c.user_id, a.person_id)
    if a.due_at < now() - timedelta(minutes=5):
        raise invalid("That time has already passed")
    if a.reminder_id and not await c.db.scalar(select(Reminder.id).where(
            Reminder.id == a.reminder_id, Reminder.user_id == c.user_id, Reminder.status.in_(["SCHEDULED", "SENT"]))):
        a.reminder_id = None  # done or removed since: this makes a new one
    return Proposal(action="CREATE_REMINDER", title="Change this reminder?" if a.reminder_id else "Set this reminder?",
                    person_id=a.person_id, text=a.text, due_at=a.due_at, reminder_id=a.reminder_id)


async def _reminders(c: Ctx, a: Empty) -> EvidenceOut:
    rows = await c.db.scalars(select(Reminder).where(Reminder.user_id == c.user_id, Reminder.status == "SCHEDULED")
                              .order_by(Reminder.due_at).limit(8))
    return EvidenceOut(items=[Evidence(ref="", type="EVENT", id=r.id, text=f"Reminder set by the person asking: {r.text}", when=r.due_at,
                                       title="REMINDER", link="/april/reminders", score=1) for r in rows])


async def _reachable(c: Ctx, person_id: uuid.UUID) -> Person:
    p = await require_person(c.db, c.user_id, person_id, or_(person_visible(c.user_id), and_(
        Person.user_id.in_(friend_ids(c.user_id)), not_blocked(c.user_id, Person.user_id))))
    if not p.user_id or p.user_id == c.user_id:
        raise invalid(f"{p.display_name} isn't on Elora yet")
    return p


async def _draft(c: Ctx, a: DraftArg) -> Proposal:
    p = await _reachable(c, a.person_id)
    return Proposal(action="SEND_MESSAGE", title=f"Send this to {p.display_name}?", person_id=p.id, user_id=p.user_id,
                    text=a.text)


async def _call(c: Ctx, a: PersonArg) -> Proposal:
    p = await _reachable(c, a.person_id)
    return Proposal(action="START_CALL", title=f"Call {p.display_name}?", person_id=p.id, user_id=p.user_id)


async def _rehearse(c: Ctx, a: RehearseArg) -> Proposal:
    return Proposal(action="START_REHEARSAL", title="Practise this conversation first?", person_id=a.person_id,
                    text=a.scenario)


@dataclass(frozen=True)
class Tool:
    args: type[In]
    out: type[BaseModel]
    fn: Callable[[Ctx, Any], Awaitable[Any]]
    proposes: bool = False
    group_safe: bool = False  # may run when a whole chat will read the answer
    timeout: float = 8


TOOLS: dict[str, Tool] = {
    "get_user_profile": Tool(PersonArg, ProfileOut, _profile),
    "get_family_relationship": Tool(PersonArg, EvidenceOut, _relationship),
    "get_family_tree": Tool(TreeArg, EvidenceOut, _tree),
    "search_family_graph": Tool(SearchArg, EvidenceOut, _graph),
    "search_family_posts": Tool(SearchArg, EvidenceOut, _searcher({"POST", "COMMENT"}), group_safe=True),
    "search_authorized_messages": Tool(SearchArg, EvidenceOut, _searcher({"MESSAGE"}), group_safe=True),
    "search_call_memories": Tool(SearchArg, EvidenceOut, _searcher({"TRANSCRIPT", "MEMORY"})),
    "search_family_stories": Tool(SearchArg, EvidenceOut, _searcher({"STORY"})),
    "search_everything": Tool(SearchArg, EvidenceOut, _searcher(set()), group_safe=True),
    "get_upcoming_events": Tool(Empty, EvidenceOut, _events, group_safe=True),
    "get_reminders": Tool(Empty, EvidenceOut, _reminders),
    "get_unresolved_commitments": Tool(CommitmentArg, EvidenceOut, _commitments),
    "get_precall_briefing": Tool(PersonArg, briefing.Briefing, _brief),
    "get_authorized_voice_profiles": Tool(Empty, VoicesOut, _voices),
    "create_rehearsal_session": Tool(RehearseArg, Proposal, _rehearse, proposes=True),
    "draft_message": Tool(DraftArg, Proposal, _draft, proposes=True),
    "create_reminder": Tool(ReminderArg, Proposal, _reminder, proposes=True),
    "request_call_confirmation": Tool(PersonArg, Proposal, _call, proposes=True),
}


async def run(c: Ctx, name: str, **args):
    tool = TOOLS[name]
    if c.scope.conversation_id and not tool.group_safe:
        raise ApiError(403, "tool_not_allowed_here", "April can't use that in a group chat")
    await rate_limit(f"tool:{c.user_id}", 240, 60)
    try:
        parsed = tool.args(**args)
    except ValidationError as exc:
        raise invalid("April couldn't use that information") from exc
    try:
        result = await asyncio.wait_for(tool.fn(c, parsed), tool.timeout)
    except TimeoutError as exc:
        raise ApiError(504, "tool_timeout", "That took too long. Please try again.") from exc
    if tool.proposes:
        audit(c.db, c.user_id, f"april.propose.{name}")
    if not isinstance(result, tool.out):
        raise TypeError(f"{name} returned {type(result).__name__}")
    return result


# ---------------------------------------------------------------- who is the user talking about?
KIN_WORDS = {
    "father": {"dad", "daddy", "papa", "appa", "achan", "father", "pita", "அப்பா", "അച്ഛൻ", "पापा", "पिता"},
    "mother": {"mom", "mum", "mummy", "amma", "mother", "maa", "அம்மா", "അമ്മ", "माँ", "मम्मी"},
    "brother": {"brother", "anna", "thambi", "chettan", "bhai", "அண்ணன்", "தம்பி"},
    "sister": {"sister", "akka", "thangai", "chechi", "didi", "அக்கா", "தங்கை"},
    "grandmother": {"grandma", "grandmother", "granny", "paati", "nani", "dadi", "ammamma", "ammachi", "muthassi", "பாட்டி", "அம்மாச்சி",
                    "മുത്തശ്ശി", "അമ്മൂമ്മ", "അമ്മമ്മ", "दादी", "नानी"},
    "grandfather": {"grandpa", "grandfather", "thatha", "nana", "dada", "appooppan", "muthachan", "தாத்தா", "മുത്തച്ഛൻ", "അപ്പൂപ്പൻ",
                    "दादा", "नाना"},
    "uncle": {"uncle", "mama", "chacha", "chithappa", "periyappa", "மாமா"},
    "aunt": {"aunt", "aunty", "auntie", "athai", "chithi", "mausi", "bua", "அத்தை", "சித்தி"},
    "cousin": {"cousin", "cousins"}, "wife": {"wife"}, "husband": {"husband"}, "son": {"son"},
    "daughter": {"daughter"},
}


# Which language a word for a relative comes from, when several relatives fit it. Tamil and Malayalam script speak for themselves.
WORD_LANGUAGE = {"ta-IN": {"appa", "paati", "thatha", "athai", "chithi", "chithappa", "periyappa", "akka", "thangai", "anna", "thambi"},
                 "ml-IN": {"achan", "ammamma", "ammachi", "muthassi", "appooppan", "muthachan", "chechi", "chettan"},
                 "hi-IN": {"dadi", "nani", "dada", "nana", "chacha", "mausi", "bua", "didi", "bhai"}}
SCRIPTS = (("ta-IN", "\u0b80", "\u0bff"), ("ml-IN", "\u0d00", "\u0d7f"), ("hi-IN", "\u0900", "\u097f"))


def _sound(word: str) -> str:
    """Paatti, paati and patti are one word: spellings in English letters differ mostly in doubled letters."""
    return re.sub(r"([a-z])\1+", r"\1", word)


def _is_kin(label: str, word: str) -> bool:
    return bool(re.search(rf"\b{word}\b", label)) and "in-law" not in label and not label.startswith("spouse")


SPOKEN = {kin: {_sound(w) for w in alts} for kin, alts in KIN_WORDS.items()}


def mentioned(kin: KinLookup, text: str, friends: list[Person] = ()) -> list[Person]:
    """People named, or referred to by a kinship word, that this user is allowed to know about."""
    words = set(re.findall(r"[^\W_]+", text.casefold(), re.UNICODE)) | {w.strip("?.,!'’") for w in text.split()}
    sounds = {_sound(w) for w in words}
    kins = {k for k, alts in SPOKEN.items() if alts & sounds}
    out, by_kin = [], []
    for p in [*kin.people.values(), *friends]:
        if p.id == kin.me:
            continue
        names = p.display_name.casefold().split()
        if names and names[0] in words:
            out.append(p)
        elif kins and (rel := kin.person(p.id)) and any(_is_kin(rel.label, k) for k in kins):
            by_kin.append(p)
    return out or by_kin


async def called(c: Ctx, text: str, people: list[Person]) -> list[Person]:
    """With a Tamil and a Malayali grandmother, "Paatti" is the first and "Ammamma" the second. The language each relative
    uses decides; if it doesn't settle anything, everybody who fits is kept."""
    if len(people) < 2:
        return people
    words = [w for x in text.casefold().split() if (w := _sound(x.strip("?.,!'’\"")))]
    known = {_sound(w) for alts in KIN_WORDS.values() for w in alts}
    # Endings are written onto the word: பாட்டிக்கு and Paattikku are both "to Paatti".
    langs = {lang for lang, alts in WORD_LANGUAGE.items() if any(w.startswith(_sound(a)) for w in words for a in alts)}
    langs |= {lang for w in words for lang, a, b in SCRIPTS if a <= w[0] <= b and any(w.startswith(k) for k in known)}
    if len(langs) != 1:
        return people
    theirs = set(await c.db.scalars(select(UserProfile.user_id).where(
        UserProfile.user_id.in_([p.user_id for p in people if p.user_id]), UserProfile.communication_language == langs.pop())))
    return [p for p in people if p.user_id in theirs] or people
