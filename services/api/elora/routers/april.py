import json
import logging
import re
import uuid
from datetime import datetime
from typing import Any, Literal

from fastapi import APIRouter, Response
from fastapi.responses import StreamingResponse
from pydantic import Field
from sqlalchemy import select

from ..april import briefing, orchestrator, prompts, provider, reconnect, tools
from ..authz import require_member, require_person
from ..db import session
from ..deps import DB, Me
from ..errors import ApiError, invalid, not_found
from ..infra import rate_limit
from ..models import AprilMessage, AprilSession, UserProfile
from ..security import now
from ..views import Model, Ok, PersonCard, kin_lookup, person_cards

router = APIRouter(prefix="/april", tags=["april"])
log = logging.getLogger("elora.april")


class Status(Model):
    mode: Literal["sarvam", "extractive"]
    voice: bool
    cloning: bool


class Ask(Model):
    text: str = Field(min_length=1, max_length=2000)
    session_id: uuid.UUID | None = None


class Source(Model):
    ref: str
    type: str
    id: uuid.UUID
    title: str
    author: str
    excerpt: str
    link: str
    inferred: bool
    when: datetime | None


class AprilLine(Model):
    id: uuid.UUID
    role: Literal["USER", "ASSISTANT"]
    body: str
    sources: list[Source]
    proposal: tools.Proposal | None
    mode: str | None
    created_at: datetime


class SessionRow(Model):
    id: uuid.UUID
    title: str
    mode: str
    updated_at: datetime


class SpeakIn(Model):
    message_id: uuid.UUID


def _line(m: AprilMessage) -> AprilLine:
    return AprilLine(id=m.id, role=m.role, body=m.body, sources=m.sources.get("items", []),
                     proposal=m.meta.get("proposal"), mode=m.meta.get("mode"), created_at=m.created_at)


@router.get("/status", response_model=Status)
async def status(me: Me):
    return Status(mode="sarvam" if provider.enabled() else "extractive", voice=provider.enabled(),
                  cloning=provider.cloner() is not None)


@router.get("/sessions", response_model=list[SessionRow])
async def sessions(me: Me, db: DB):
    return list(await db.scalars(select(AprilSession).where(AprilSession.user_id == me.id)
                                 .order_by(AprilSession.updated_at.desc()).limit(50)))


async def _session(db: DB, me: uuid.UUID, sid: uuid.UUID) -> AprilSession:
    s = await db.get(AprilSession, sid)
    if not s or s.user_id != me:
        raise not_found("Conversation")
    return s


@router.get("/sessions/{session_id}", response_model=list[AprilLine])
async def get_session(session_id: uuid.UUID, me: Me, db: DB):
    await _session(db, me.id, session_id)
    return [_line(m) for m in await db.scalars(select(AprilMessage).where(AprilMessage.session_id == session_id)
                                               .order_by(AprilMessage.created_at))]


@router.delete("/sessions/{session_id}", response_model=Ok)
async def delete_session(session_id: uuid.UUID, me: Me, db: DB):
    await db.delete(await _session(db, me.id, session_id))
    await db.commit()
    return Ok()


def _card(past: list[AprilMessage]) -> orchestrator.Card | None:
    """The newest reminder April suggested in the last few lines, so that "no, on the 3rd" changes that one."""
    for m in reversed(past[-6:]):
        if (p := m.meta.get("proposal")) and p["action"] == "CREATE_REMINDER":
            return orchestrator.Card(tools.Proposal.model_validate(p), m.created_at)
    return None


async def _begin(db: DB, me: uuid.UUID, body: Ask):
    await rate_limit(f"april:{me}", 30, 60)
    if provider.enabled():
        await provider.spend(me)
    s = await _session(db, me, body.session_id) if body.session_id else AprilSession(
        id=uuid.uuid4(), user_id=me, title=body.text[:80], mode="TEXT")
    if not body.session_id:
        db.add(s)
        await db.flush()
    past = list(await db.scalars(select(AprilMessage).where(AprilMessage.session_id == s.id)
                                 .order_by(AprilMessage.created_at.desc()).limit(10)))[::-1]
    history = [{"role": "user" if m.role == "USER" else "assistant", "content": m.body} for m in past]
    turn = await orchestrator.prepare(db, me, body.text, history=history, card=_card(past))
    db.add(AprilMessage(session_id=s.id, role="USER", body=body.text, created_at=now()))
    s.updated_at = now()
    await db.commit()
    return s.id, turn, history


async def _store(sid: uuid.UUID, turn: orchestrator.Turn, text: str) -> AprilLine:
    clean, sources = orchestrator.cite(turn, text)
    async with session() as db:
        m = AprilMessage(id=uuid.uuid4(), session_id=sid, role="ASSISTANT", body=clean, sources={"items": sources},
                         created_at=now(), meta={
                             "mode": "sarvam" if provider.enabled() else "extractive", "route": turn.route,
                             "proposal": turn.proposal.model_dump(mode="json") if turn.proposal else None})
        db.add(m)
        await db.commit()
        return _line(m)


@router.post("/ask", response_model=AprilLine)
async def ask(body: Ask, me: Me, db: DB):
    sid, turn, history = await _begin(db, me.id, body)
    return await _store(sid, turn, "".join([d async for d in orchestrator.answer(turn, history)]))


@router.post("/ask/stream", response_class=StreamingResponse,
             responses={200: {"content": {"text/event-stream": {}}}})
async def ask_stream(body: Ask, me: Me, db: DB):
    """Server-sent events: `start` {session_id, route}, `delta` {text}, `done` AprilLine, or `error`."""
    sid, turn, history = await _begin(db, me.id, body)

    def frame(event: str, data: Any) -> str:
        return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"

    async def events():
        yield frame("start", {"session_id": str(sid), "route": turn.route})
        text = ""
        try:
            async for d in orchestrator.answer(turn, history):
                text += d
                yield frame("delta", {"text": d})
            yield frame("done", (await _store(sid, turn, text)).model_dump(mode="json"))
        except ApiError as exc:
            yield frame("error", {"code": exc.code, "message": exc.message})
        except Exception:
            log.exception("april stream failed")
            yield frame("error", {"code": "internal_error", "message": "April stopped unexpectedly. Please try again."})

    return StreamingResponse(events(), media_type="text/event-stream", headers={"x-accel-buffering": "no"})


@router.post("/speak", response_class=Response)
async def speak(body: SpeakIn, me: Me, db: DB):
    """April's own synthetic voice, reading one of her replies back."""
    m = await db.get(AprilMessage, body.message_id)
    if not m or m.role != "ASSISTANT":
        raise not_found("Reply")
    await _session(db, me.id, m.session_id)
    return await _tts(db, me.id, re.sub(r"\s*\[S\d+\]", "", m.body))


async def _tts(db: DB, me: uuid.UUID, text: str) -> Response:
    await provider.spend(me)
    lang = await db.scalar(select(UserProfile.communication_language).where(UserProfile.user_id == me))
    audio = b"".join([c async for c in provider.speak_stream(text, provider.read_in(text, lang), codec="mp3")])
    return Response(audio, media_type="audio/mpeg", headers={"x-elora-synthetic": "true"})


class Suggestion(Model):
    person: PersonCard
    item: briefing.BriefItem | None
    last_talked_at: datetime | None


@router.get("/suggestion", response_model=Suggestion | None)
async def suggestion(me: Me, db: DB):
    """Who to call next, and one thing to ask about. Only ever shown to the caller."""
    b = await briefing.suggest(db, me.id)
    if not b:
        return None
    card = (await person_cards(db, [await require_person(db, me.id, b.person_id)], await kin_lookup(db, me.id)))[b.person_id]
    return Suggestion(person=card, item=b.items[0] if b.items else None, last_talked_at=b.last_talked_at)


class Near(Model):
    person: PersonCard
    last_talked_at: datetime | None


@router.get("/circle", response_model=list[Near])
async def circle(me: Me, db: DB):
    """The closest relatives, most recently talked to first. Only ever shown to the caller, and never as a score."""
    rows = await briefing.circle(db, me.id)
    if not rows:
        return []
    cards = await person_cards(db, [await require_person(db, me.id, pid) for pid, _ in rows], await kin_lookup(db, me.id))
    return [Near(person=cards[pid], last_talked_at=at) for pid, at in rows]


@router.get("/briefing/{person_id}", response_model=briefing.Briefing)
async def get_briefing(person_id: uuid.UUID, me: Me, db: DB):
    return await briefing.build(db, me.id, person_id)


class CatchUp(Model):
    text: str
    messages: int


@router.post("/catch-up/{conversation_id}", response_model=CatchUp)
async def catch_up(conversation_id: uuid.UUID, me: Me, db: DB):
    """A private summary for one member, from the last two weeks of messages whose authors let April read them."""
    provider.require()
    await require_member(db, me.id, conversation_id)
    lines = await reconnect.readable(db, me.id, conversation_id, 14, 100)
    if len(lines) < 3:
        raise invalid("There's too little here that April may read. Each person decides about their own messages in the "
                      "chat's details.")
    await provider.spend(me.id)
    names = await reconnect.names(db, {m.sender_id for m in lines} | {me.id})
    lang = await db.scalar(select(UserProfile.communication_language).where(UserProfile.user_id == me.id))
    text = await provider.chat([
        {"role": "system", "content": prompts.CATCH_UP.format(name=names[me.id], language=orchestrator.LANG[lang])
         + prompts.everyday(lang)},
        {"role": "user", "content": "\n".join(f"[{m.created_at:%d %b}] {names.get(m.sender_id, 'Someone')}: {m.body[:400]}"
                                              for m in lines)}], max_tokens=600)
    return CatchUp(text=text.strip(), messages=len(lines))


@router.post("/briefing/{person_id}/speak", response_class=Response)
async def speak_briefing(person_id: uuid.UUID, me: Me, db: DB):
    b = await briefing.build(db, me.id, person_id)
    lines = [f"You're about to call {b.person_name}."] + [i.text.rstrip(".") + "." for i in b.items[:3]]
    return await _tts(db, me.id, " ".join(lines))


@router.get("/commitments", response_model=list[Source])
async def commitments(me: Me, db: DB):
    ctx = tools.Ctx(db, me.id, orchestrator.Scope(me.id))
    items = (await tools.run(ctx, "get_unresolved_commitments")).items
    return [Source(ref=f"S{i + 1}", type=e.type, id=e.id, title=e.title, author="", excerpt=e.text, link=e.link,
                   inferred=e.inferred, when=e.when) for i, e in enumerate(items)]


