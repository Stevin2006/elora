"""April's internal tools. Typed in, typed out, permission-checked against the calling user.

READ tools run freely. PROPOSE tools never act: they return a card the user must confirm through the normal API.
"""
import asyncio
import re
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from difflib import SequenceMatcher, get_close_matches
from typing import Any, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import and_, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from ..authz import not_blocked, person_visible, require_person
from ..errors import ApiError, invalid
from ..infra import audit, rate_limit
from ..kinship.labels import english, explain, native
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
        home = household(kin, told_apart(kin), a.person_id)
        call = [f"The person asking calls {name} their {rel.native_label}."] if (
            rel := kin.person(a.person_id)) and rel.native_label else []
        for r in kin.graph.relationships(kin.me, a.person_id):
            genders = [kin.graph.nodes[i].gender for i in r.path[1:]]
            out.append(Evidence(ref="", type="RELATIONSHIP", id=a.person_id, title=english(r), score=2,
                                text="\n".join([explain(name, r, genders), *(call + home if not out else [])]),
                                link=f"/tree?person={a.person_id}"))
    return EvidenceOut(items=out)


async def _graph(c: Ctx, a: SearchArg) -> EvidenceOut:
    kin = await c.kin()
    out = []
    for p in mentioned(kin, a.query):
        out += (await _relationship(c, PersonArg(person_id=p.id))).items[:2]
    return EvidenceOut(items=out[:a.limit])


def household(kin: KinLookup, names: dict[uuid.UUID, str], who: uuid.UUID) -> list[str]:
    """One person's parents, husband or wife, brothers, sisters and children, and who is older, as whole sentences: from "she is
    your wife" alone April said she didn't know of any sister, and she guessed which of two sisters is the elder."""
    def called(i: uuid.UUID) -> str:
        tag = "the person asking" if i == kin.me else f"your {rel.label}" + (f", {rel.native_label}" if rel.native_label else "") if (rel := kin.person(i)) else ""
        return f"{names[i]} ({tag})" if tag and "(" not in names[i] else names[i]
    def word(r) -> str:
        return f" ({said})" if (said := native(r, kin.language)) else ""
    me, near = names[who], {k: [] for k in ("PARENT", "SPOUSE", "SIBLING", "CHILD")}
    for i in names:
        if i != who and (r := kin.graph.relationships(who, i, limit=1)) and r[0].code in near:
            near[r[0].code].append((i, r[0]))
    lines = [f"{called(i)} is the {english(r)} of {me}." for k in ("PARENT", "SPOUSE", "CHILD") for i, r in near[k]]
    for i, r in near["SIBLING"]:
        lines.append(f"{called(i)} is the {english(r)} of {me}; the tree doesn't show which of them is older." if r.elder is None else
                     f"{called(i)} is the {'elder' if r.elder else 'younger'} {english(r)}{word(r)} of {me}, so {me} is the "
                     f"{'younger' if r.elder else 'elder'} one.")
    return lines + ([] if near["SIBLING"] else [f"The tree has no brother or sister of {me}."])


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
        lines += household(kin, names, who)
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
    "cousin": {"cousin", "cousins"}, 
    "wife": {"wife", "manaivi", "pondatti", "bharya", "biwi", "மனைவி", "பொண்டாட்டி", "வைஃப்", "ஒய்ஃப்", "வொய்ஃப்", "ഭാര്യ", "വൈഫ്", "पत्नी", "बीवी", "वाइफ"},
    "husband": {"husband", "kanavar", "purushan", "bharthavu", "கணவர்", "கணவன்", "புருஷன்", "ஹஸ்பண்ட்", "ഭർത്താവ്", "ഹസ്ബൻഡ്", "पति", "हस्बैंड"},
    "son": {"son"},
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


def _words(text: str) -> set[str]:
    return set(re.findall(r"[^\W_]+", text.casefold(), re.UNICODE)) | {w.strip("?.,!'’") for w in text.casefold().split()}


def by_name(kin: KinLookup, text: str, friends: list[Person] = ()) -> list[Person]:
    words = _words(text)
    return [p for p in [*kin.people.values(), *friends] if p.id != kin.me and (p.display_name.casefold().split() or [""])[0] in words] \
        or _misspelt(kin, words, friends)


def mentioned(kin: KinLookup, text: str, friends: list[Person] = ()) -> list[Person]:
    """People named, or referred to by a kinship word, that this user is allowed to know about."""
    sounds = {_sound(w) for w in _words(text)}
    kins = {k for k, alts in SPOKEN.items() if alts & sounds}
    return by_name(kin, text, friends) or [p for p in [*kin.people.values(), *friends] if kins and p.id != kin.me and (
        rel := kin.person(p.id)) and any(_is_kin(rel.label, k) for k in kins)]


def _misspelt(kin: KinLookup, words: set[str], friends: list[Person]) -> list[Person]:
    """"Sereesh" for Suresh is too far; "meenakshii" is near enough. Only long words that are nearly the whole name, and only when nobody was named exactly."""
    long = [w for w in words if len(w) >= 5]
    return [p for p in [*kin.people.values(), *friends] if p.id != kin.me and len(n := (p.display_name.casefold().split() or [""])[0]) >= 5
            and any(SequenceMatcher(None, w, n).ratio() >= 0.88 for w in long)]


# Said about one of two: "is she his elder sister". Without the endings, which are written onto the word.
ELDER = re.compile(r"\b(?:ak+a|an+an|anna|che+chi|chettan|didi|bhaiya|elder|older)|அக்கா|அண்ணன்|அண்ணா|ചേച്ചി|ചേട്ടൻ|बड़[ाी]|दीदी", re.I)
YOUNGER = re.compile(r"\b(?:thang(?:ai|ach+i)|thamb?i|aniyan|aniyath?i|younger)|தங்கை|தங்கச்சி|தம்பி|അനിയൻ|അനിയത്തി|छोट[ाी]", re.I)
_PARTNERS = {"husband", "wife", "father", "mother"}
# "Who is Sereesh?", "sereesh yaaru ennaku": nothing but a name and the question, or it is about something else.
_WHO = re.compile(r"\W*who(?:'s|’s| is| was)\s+(\w{3,})(?: to me)?\W*|"
                  r"\W*(?:\w+ku )?(\w{3,})\s+(?:yaaru?|yaru?h?|aaranu|aar[au]|kaun)(?: (?:hai|da|di|en+aku|en+akku|avan|aval|avar|avanga))?\W*", re.I)
_NOT_NAMES = {"this", "that", "she", "they", "you", "there", "next", "here", "older", "elder", "younger", "avan", "aval", "avar", "avanga", "ivan", "ival",
              "ivar", "ivanga", "nee", "neenga", "adhu", "idhu", "athu", "ithu", "vera", "april", "coming", "family", "tum", "aap", "woh", "yeh", "naan"}


_IS = {"MALE": "brother", "FEMALE": "sister"}


def between(kin: KinLookup, text: str, people: list[Person] = ()) -> tuple[str, str]:
    """How the people in one question stand to each other: "Sudha wife kku akka" is about Sudha and my wife. Left to the model,
    the word order made my wife's sister somebody with a wife of her own. `people` is who the form found, for a name in
    another script than the tree's. Also gives the question again in plain words, when its own order can be misread."""
    words = [_sound(w.strip("?.,!'’")) for w in text.casefold().split()]
    kins = {k for k in _PARTNERS if any(w == a or len(a) > 3 and w.startswith(a.rstrip("்്")) for w in words for a in SPOKEN[k])}  # மனைவிக்கு
    named = by_name(kin, text) or [p for p in people if p.id in kin.people and (rel := kin.person(p.id)) and rel.label not in _PARTNERS][:1]
    near = [p for p in kin.people.values() if p.id != kin.me and (rel := kin.person(p.id)) and rel.label in kins]
    if len(near) == 1 and near[0] not in named and len(named) == 1:
        pair = [named[0], near[0]]
    elif len(named) == 2:  # in the order they were said
        pair = sorted(named, key=lambda p: text.casefold().find(p.display_name.casefold().split()[0]))
    else:
        return "", ""
    names, (x, y) = told_apart(kin), pair
    claim = "older" if ELDER.search(text) and not YOUNGER.search(text) else "younger" if YOUNGER.search(text) and not ELDER.search(text) else ""
    asked = ""
    if claim and y in near and y not in named:
        asked = f"Is {names[x.id]} the {claim} {_IS.get(x.gender, 'brother or sister')} of my {kin.person(y.id).label} {names[y.id]}?"
    label = f" (your {rel.label})" if (rel := kin.person(y.id)) and "(" not in names[y.id] else ""
    if not (found := kin.graph.relationships(y.id, x.id, limit=1)):
        return f"The tree shows no relation between {names[x.id]} and {names[y.id]}{label}.", asked
    r = found[0]
    if r.code != "SIBLING" or r.elder is None:
        return (f"{names[x.id]} is the {english(r).replace('your ', '')} of {names[y.id]}{label}."
                + (" The tree doesn't show which of them is older." if r.code == "SIBLING" else "")), asked
    old, young = (x, y) if r.elder else (y, x)
    said = (f"{names[x.id]} is the {'elder' if r.elder else 'younger'} {english(r)} of {names[y.id]}{label}: {names[old.id]} is older, "
            f"{names[young.id]} is younger.")
    if claim:  # one of the two was claimed or asked
        said += (f" If they ask or say that {names[x.id]} is the {'elder' if claim == 'older' else 'younger'} one, that is "
                 f"{'right: say yes' if (claim == 'older') == r.elder else 'wrong: say no'}.")
    return said, asked


def unknown_name(kin: KinLookup, text: str, friends: list[Person]) -> str:
    """"Who is Sereesh?", when nobody has that name. Asked without this, she made up an uncle. Only for English letters: a name
    in Tamil script may well be somebody whose name is in English letters in the tree."""
    asked = _WHO.fullmatch(retrieval.without_filler(text).strip())
    name = asked and (asked[1] or asked[2])
    if not name or not name.isascii() or name.casefold() in _NOT_NAMES or name.casefold().endswith("ing") or mentioned(kin, text, friends) \
            or any(_sound(name.casefold()) in alts for alts in SPOKEN.values()):
        return ""
    firsts = {p.display_name.split()[0].casefold(): p.display_name for p in [*kin.people.values(), *friends] if p.id != kin.me and p.display_name.split()}
    like = [firsts[n] for n in get_close_matches(name.casefold(), firsts, n=2, cutoff=0.6)]
    return (f"Nobody called {name} is in the family tree or among their friends. Say that, and don't guess who it could be." +
            (f" Ask if they mean {' or '.join(like)}." if like else ""))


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
