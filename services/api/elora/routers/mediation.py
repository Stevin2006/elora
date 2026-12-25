"""April Reconnect: private check-ins and, only when both people ask for it, a shared session."""
import uuid
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter
from pydantic import Field
from sqlalchemy import or_, select, update

from ..april import orchestrator, prompts, provider, reconnect
from ..april.tools import Proposal
from ..authz import is_blocked, require_person, shares_family
from ..deps import DB, Me
from ..errors import conflict, forbidden, invalid, not_found
from ..infra import audit, publish
from ..models import (
    AprilMessage,
    AprilSession,
    ConflictSignal,
    MediationMessage,
    MediationSession,
    Person,
    UserProfile,
)
from ..notify import notify
from ..security import now
from ..views import Model, Ok, UserCard, user_cards

router = APIRouter(prefix="/mediation", tags=["reconnect"])


class SignalView(Model):
    id: uuid.UUID
    person_id: uuid.UUID
    person_name: str
    kind: str
    note: str = "This is only a guess from the wording. You may see it differently."
    created_at: datetime


class CheckIn(Model):
    text: str = Field(min_length=1, max_length=3000)
    session_id: uuid.UUID | None = None
    person_id: uuid.UUID | None = None


class ApologyIn(Model):
    session_id: uuid.UUID
    person_id: uuid.UUID


class CheckInReply(Model):
    session_id: uuid.UUID
    text: str
    safety: bool = False
    can_rehearse: bool


class SessionIn(Model):
    partner_id: uuid.UUID
    topic: str = Field(min_length=3, max_length=300)


class Statement(Model):
    text: str = Field(min_length=1, max_length=3000)


class MediationLine(Model):
    id: uuid.UUID
    author: UserCard | None
    body: str
    created_at: datetime


class MediationView(Model):
    id: uuid.UUID
    topic: str
    status: str
    initiator: UserCard
    partner: UserCard
    my_turn: bool
    messages: list[MediationLine]
    summary: str | None
    created_at: datetime


@router.get("/signals", response_model=list[SignalView])
async def signals(me: Me, db: DB):
    rows = await db.execute(select(ConflictSignal, Person).join(Person, Person.id == ConflictSignal.person_id).where(
        ConflictSignal.user_id == me.id, ConflictSignal.status == "OPEN").order_by(ConflictSignal.created_at.desc()))
    return [SignalView(id=s.id, person_id=p.id, person_name=p.display_name, kind=s.kind, created_at=s.created_at)
            for s, p in rows if not p.user_id or not await is_blocked(db, me.id, p.user_id)]


@router.post("/signals/{signal_id}/dismiss", response_model=Ok)
async def dismiss(signal_id: uuid.UUID, me: Me, db: DB):
    s = await db.get(ConflictSignal, signal_id)
    if not s or s.user_id != me.id:
        raise not_found("Check-in")
    s.status = "DISMISSED"
    await db.commit()
    return Ok()


@router.post("/check-in", response_model=CheckInReply)
async def check_in(body: CheckIn, me: Me, db: DB):
    """A private conversation about a disagreement. Never shared with the other person."""
    if body.session_id:
        s = await db.get(AprilSession, body.session_id)
        if not s or s.user_id != me.id or s.mode != "RECONNECT":
            raise not_found("Conversation")
    else:
        s = AprilSession(id=uuid.uuid4(), user_id=me.id, title="Talking it through", mode="RECONNECT")
        db.add(s)
        await db.flush()
    if body.person_id:
        await db.execute(update(ConflictSignal).where(
            ConflictSignal.user_id == me.id, ConflictSignal.person_id == body.person_id,
            ConflictSignal.status == "OPEN").values(status="DISCUSSED"))
    t = await reconnect.prepare(db, me.id, s.id, body.text, body.person_id)
    if t.unsafe:
        reply = reconnect.SAFE_REPLY
    else:
        await provider.spend(me.id)
        reply = (await provider.chat(t.messages, max_tokens=600, temperature=0.5)).strip()
    db.add(AprilMessage(session_id=s.id, role="USER", body=body.text, created_at=now(), meta={"safety": t.unsafe}))
    await db.flush()
    db.add(AprilMessage(session_id=s.id, role="ASSISTANT", body=reply, created_at=now(), meta={"safety": t.unsafe}))
    await db.commit()
    return CheckInReply(session_id=s.id, text=reply, safety=t.unsafe, can_rehearse=not t.unsafe and not t.blocked)


@router.post("/apology", response_model=Proposal)
async def apology(body: ApologyIn, me: Me, db: DB):
    """A draft in the user's own name, from their own words. It is only sent if they send it."""
    lines = await reconnect.said(db, me.id, body.session_id)
    if lines is None:
        raise not_found("Conversation")
    if not lines:
        raise invalid("Tell April what happened first")
    if any(m.meta.get("safety") for m in lines):
        raise forbidden("April won't draft a message here. Your safety comes first.")
    person = await require_person(db, me.id, body.person_id)
    if not person.user_id or await is_blocked(db, me.id, person.user_id):
        raise forbidden("You can't message this person on Elora")
    await provider.spend(me.id)
    p = await db.get(UserProfile, me.id)
    text = await provider.chat([
        {"role": "system", "content": prompts.APOLOGY.format(name=p.display_name, other=person.display_name,
                                                             language=orchestrator.LANG[p.communication_language])
         + prompts.everyday(p.communication_language)},
        {"role": "user", "content": "\n".join(m.body for m in lines[-8:])}], max_tokens=400, temperature=0.4)
    return Proposal(action="SEND_MESSAGE", title=f"A message you could send to {person.display_name}",
                    person_id=person.id, user_id=person.user_id, text=text.strip().strip('"')[:2000])


# ---------------------------------------------------------------- shared sessions
async def _session(db: DB, me: uuid.UUID, sid: uuid.UUID, lock: bool = False) -> MediationSession:
    q = select(MediationSession).where(MediationSession.id == sid,
                                       or_(MediationSession.initiator_id == me, MediationSession.partner_id == me))
    s = await db.scalar(q.with_for_update() if lock else q)
    if not s:
        raise not_found("Session")
    if await is_blocked(db, s.initiator_id, s.partner_id):
        s.status, s.ended_at = "ENDED", s.ended_at or now()
        await db.commit()
        raise not_found("Session")
    return s


async def present(db: DB, me: uuid.UUID, s: MediationSession) -> MediationView:
    cards = await user_cards(db, [s.initiator_id, s.partner_id])
    rows = await db.scalars(select(MediationMessage).where(MediationMessage.session_id == s.id)
                            .order_by(MediationMessage.created_at)) if s.status != "INVITED" else []
    return MediationView(id=s.id, topic=s.topic, status=s.status, initiator=cards[s.initiator_id],
                         partner=cards[s.partner_id], my_turn=s.status == "ACTIVE" and s.turn_user_id == me,
                         summary=s.summary, created_at=s.created_at, messages=[
                             MediationLine(id=m.id, author=cards.get(m.author_id), body=m.body, created_at=m.created_at)
                             for m in rows])


@router.get("/sessions", response_model=list[MediationView])
async def list_sessions(me: Me, db: DB):
    rows = await db.scalars(select(MediationSession).where(
        or_(MediationSession.initiator_id == me.id, MediationSession.partner_id == me.id),
        MediationSession.status != "DECLINED").order_by(MediationSession.created_at.desc()).limit(20))
    return [await present(db, me.id, s) for s in rows if not await is_blocked(db, s.initiator_id, s.partner_id)]


@router.post("/sessions", response_model=MediationView, status_code=201)
async def invite(body: SessionIn, me: Me, db: DB):
    provider.require()
    if body.partner_id == me.id or not await shares_family(db, me.id, body.partner_id) or \
            await is_blocked(db, me.id, body.partner_id):
        raise not_found("Relative")
    recent = await db.scalar(select(MediationSession.id).where(
        MediationSession.initiator_id == me.id, MediationSession.partner_id == body.partner_id,
        MediationSession.created_at > now() - timedelta(days=30), MediationSession.status.in_(["INVITED", "DECLINED"])))
    if recent:  # one invitation a month; a no is a no
        raise conflict("You've already asked recently. Give them some time.", "recently_invited")
    s = MediationSession(id=uuid.uuid4(), initiator_id=me.id, partner_id=body.partner_id, topic=body.topic,
                         created_at=now(), status="INVITED")
    db.add(s)
    name = await db.scalar(select(UserProfile.display_name).where(UserProfile.user_id == me.id))
    await notify(db, body.partner_id, "MEDIATION", f"{name} would like to talk something through with April's help",
                 "It's your choice. You can decline without giving a reason.", f"/reconnect/{s.id}")
    audit(db, me.id, "mediation.invite", "mediation", s.id)
    await db.commit()
    return await present(db, me.id, s)


@router.get("/sessions/{session_id}", response_model=MediationView)
async def get_session(session_id: uuid.UUID, me: Me, db: DB):
    return await present(db, me.id, await _session(db, me.id, session_id))


@router.post("/sessions/{session_id}/respond", response_model=MediationView)
async def respond(session_id: uuid.UUID, me: Me, db: DB, answer: Literal["accept", "decline"]):
    s = await _session(db, me.id, session_id, lock=True)
    if s.partner_id != me.id or s.status != "INVITED":
        raise conflict("This invitation is no longer open", "not_open")
    s.status = "ACTIVE" if answer == "accept" else "DECLINED"
    s.turn_user_id = s.initiator_id if answer == "accept" else None
    await db.commit()
    await publish([s.initiator_id, s.partner_id], "mediation.changed", {"session_id": s.id})
    return await present(db, me.id, s)


@router.post("/sessions/{session_id}/statements", response_model=MediationView)
async def state(session_id: uuid.UUID, body: Statement, me: Me, db: DB):
    """Turn-taking. April replies after both have spoken, using only what was written here."""
    s = await _session(db, me.id, session_id, lock=True)
    if s.status != "ACTIVE":
        raise conflict("This session isn't open", "not_open")
    if s.turn_user_id != me.id:
        raise conflict("It's the other person's turn", "not_your_turn")
    db.add(MediationMessage(session_id=s.id, author_id=me.id, body=body.text, created_at=now()))
    s.turn_user_id = s.partner_id if me.id == s.initiator_id else s.initiator_id
    if reconnect.UNSAFE.search(body.text):
        s.status, s.ended_at = "ENDED", now()
        db.add(MediationMessage(session_id=s.id, author_id=None, created_at=now() + timedelta(milliseconds=1), body=(
            "I'm going to stop this session here. A shared conversation isn't the right place for this. "
            "If anyone feels unsafe, please call 112 or talk to someone you trust.")))
    elif me.id == s.partner_id:
        await db.flush()
        text = await _facilitate(db, me.id, s, "")
        db.add(MediationMessage(session_id=s.id, author_id=None, body=text, created_at=now()))
    await db.commit()
    await publish([s.initiator_id, s.partner_id], "mediation.changed", {"session_id": s.id})
    return await present(db, me.id, s)


async def _facilitate(db: DB, me: uuid.UUID, s: MediationSession, extra: str) -> str:
    names = dict((await db.execute(select(UserProfile.user_id, UserProfile.display_name).where(
        UserProfile.user_id.in_([s.initiator_id, s.partner_id])))).all())
    lang = await db.scalar(select(UserProfile.communication_language).where(UserProfile.user_id == me))
    lines = "\n".join(f"{names.get(m.author_id, 'April')}: {m.body}" for m in await db.scalars(
        select(MediationMessage).where(MediationMessage.session_id == s.id).order_by(MediationMessage.created_at)))
    await provider.spend(me)
    return (await provider.chat([
        {"role": "system", "content": prompts.MEDIATE.format(a=names[s.initiator_id], b=names[s.partner_id],
                                                            language=orchestrator.LANG[lang])
         + prompts.everyday(lang) + extra},
        {"role": "user", "content": f"Topic: {s.topic}\n{lines}"}], max_tokens=700)).strip()


@router.post("/sessions/{session_id}/end", response_model=MediationView)
async def end(session_id: uuid.UUID, me: Me, db: DB):
    """Either person can end it at any time, for any reason."""
    s = await _session(db, me.id, session_id, lock=True)
    if s.status in ("ACTIVE", "INVITED"):
        spoke = set(await db.scalars(select(MediationMessage.author_id).where(MediationMessage.session_id == s.id)))
        if s.status == "ACTIVE" and {s.initiator_id, s.partner_id} <= spoke and provider.enabled():
            s.summary = await _facilitate(db, me.id, s, "\nThe session is ending. List only next steps both people "
                                                        "explicitly agreed to. If there were none, say so kindly.")
        s.status, s.ended_at = "ENDED", now()
        await db.commit()
        await publish([s.initiator_id, s.partner_id], "mediation.changed", {"session_id": s.id})
    return await present(db, me.id, s)
