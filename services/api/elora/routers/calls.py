import uuid
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Query
from livekit import api as lk
from pydantic import Field
from sqlalchemy import func, select, tuple_

from ..authz import can_contact, member_ids, require_member
from ..config import get_settings
from ..consent import CALL_SCOPES, active, revoke
from ..deps import DB, Me
from ..errors import conflict, forbidden, invalid, not_found, unavailable
from ..infra import audit, enqueue, publish, rate_limit
from ..messaging import post_message
from ..models import (
    Call,
    CallParticipant,
    CallRecording,
    CallTranscript,
    ConsentRecord,
    Conversation,
    ConversationMember,
    MediaAsset,
    TranscriptSegment,
    UserProfile,
)
from ..notify import notify
from ..observability import CALLS
from ..security import now
from ..views import Model, Ok, UserCard, decode_cursor, encode_cursor, kin_lookup, user_cards

router = APIRouter(prefix="/calls", tags=["calls"])
Scope = Literal["AUDIO_RECORDING", "TRANSCRIPTION", "AI_MEMORY", "HEALTH_MEMORY"]


class CallIn(Model):
    conversation_id: uuid.UUID
    kind: Literal["AUDIO", "VIDEO"] = "AUDIO"


class ParticipantView(Model):
    user: UserCard
    status: str
    scopes: list[str] = Field(description="What this person has agreed to for this call")


class RecordingState(Model):
    requested: bool
    purpose: str | None
    requested_by: uuid.UUID | None
    active: bool = Field(description="True only while everyone in the call has agreed")
    by_choice: list[uuid.UUID] = Field(description="People whose own side is written down for April, because they "
                                                   "switched that on in this chat")
    mine: bool = Field(description="Whether this device should capture its owner's microphone now")
    waiting_for: list[uuid.UUID]


class CallView(Model):
    id: uuid.UUID
    conversation_id: uuid.UUID
    title: str
    kind: str
    status: str
    initiated_by: uuid.UUID | None
    participants: list[ParticipantView]
    recording: RecordingState
    started_at: datetime
    answered_at: datetime | None
    ended_at: datetime | None
    duration_seconds: int | None
    has_transcript: bool = False


class JoinInfo(Model):
    call: CallView
    url: str
    token: str


class CallPage(Model):
    items: list[CallView]
    next_cursor: str | None


class RecordingRequest(Model):
    purpose: str = Field("Keep a private transcript and follow-ups", min_length=3, max_length=200)


class ConsentIn(Model):
    scopes: list[Scope] = Field(description="Exactly what I agree to; anything omitted is withdrawn")


class TrackIn(Model):
    media_id: uuid.UUID
    offset_ms: int = Field(ge=0, le=24 * 3600 * 1000)


class SegmentView(Model):
    speaker: UserCard | None
    start_ms: int
    end_ms: int
    text: str


class TranscriptView(Model):
    language: str | None
    source: str
    segments: list[SegmentView]


def _token(user_id: uuid.UUID, name: str, room: str, video: bool) -> str:
    st = get_settings()
    if not st.livekit_api_key:
        raise unavailable("Calling isn't set up on this server", "calls_not_configured")
    sources = ["microphone"] + (["camera"] if video else [])
    return (lk.AccessToken(st.livekit_api_key, st.livekit_api_secret).with_identity(str(user_id)).with_name(name)
            .with_ttl(timedelta(minutes=10)).with_grants(lk.VideoGrants(
                room_join=True, room=room, can_publish=True, can_subscribe=True, can_publish_data=False,
                can_publish_sources=sources)).to_jwt())


async def recording_state(db: DB, me: uuid.UUID, call: Call, parts: list[CallParticipant]) -> tuple[RecordingState, dict]:
    grants: dict[uuid.UUID, list[str]] = {}
    for c in await db.scalars(select(ConsentRecord).where(
            ConsentRecord.context_type == "CALL", ConsentRecord.context_id == call.id,
            ConsentRecord.status == "ACTIVE")):
        grants.setdefault(c.subject_id, []).append(c.scope)
    joined = [p.user_id for p in parts if p.status == "JOINED"]
    waiting = [u for u in joined if "AUDIO_RECORDING" not in grants.get(u, [])]
    wanted = call.recording_requested_by is not None
    talking = call.status == "ACTIVE" and len(joined) > 1
    chose = list(await db.scalars(select(ConversationMember.user_id).where(
        ConversationMember.conversation_id == call.conversation_id, ConversationMember.call_consent.is_(True),
        ConversationMember.user_id.in_([u for u in joined if "AUDIO_RECORDING" in grants.get(u, [])])))) if talking else []
    everyone = wanted and talking and not waiting
    return RecordingState(by_choice=chose, mine=me in joined and (everyone or me in chose), requested=wanted, purpose=call.recording_purpose, requested_by=call.recording_requested_by,
                          active=everyone,
                          waiting_for=waiting if wanted else []), grants


async def present(db: DB, me: uuid.UUID, calls: list[Call]) -> list[CallView]:
    ids = [c.id for c in calls]
    parts: dict[uuid.UUID, list[CallParticipant]] = {}
    for p in await db.scalars(select(CallParticipant).where(CallParticipant.call_id.in_(ids))):
        parts.setdefault(p.call_id, []).append(p)
    cards = await user_cards(db, {p.user_id for ps in parts.values() for p in ps}, await kin_lookup(db, me))
    titles = dict((await db.execute(select(Conversation.id, Conversation.title).where(
        Conversation.id.in_({c.conversation_id for c in calls})))).all())
    transcribed = set(await db.scalars(select(CallTranscript.call_id).where(CallTranscript.call_id.in_(ids))))
    out = []
    for c in calls:
        ps = parts.get(c.id, [])
        state, grants = await recording_state(db, me, c, ps)
        other = next((cards[p.user_id].name for p in ps if p.user_id != me and p.user_id in cards), "Family call")
        out.append(CallView(
            id=c.id, conversation_id=c.conversation_id, title=titles.get(c.conversation_id) or other, kind=c.kind,
            status=c.status, initiated_by=c.initiated_by, recording=state, started_at=c.started_at,
            answered_at=c.answered_at, ended_at=c.ended_at, has_transcript=c.id in transcribed,
            duration_seconds=int((c.ended_at - c.answered_at).total_seconds()) if c.ended_at and c.answered_at else None,
            participants=[ParticipantView(user=cards[p.user_id], status=p.status, scopes=grants.get(p.user_id, []))
                          for p in ps if p.user_id in cards]))
    return out


async def _as_chosen(db: DB, me: uuid.UUID, call: Call) -> None:
    """Someone who switched it on in this chat agrees to the same three things for each call, but only for their own
    side: their device sends only their microphone. Taking it back during a call lasts for that call."""
    if not await db.scalar(select(ConversationMember.call_consent).where(
            ConversationMember.conversation_id == call.conversation_id, ConversationMember.user_id == me)):
        return
    if await db.scalar(select(ConsentRecord.id).where(ConsentRecord.subject_id == me, ConsentRecord.context_type == "CALL",
                                                      ConsentRecord.context_id == call.id).limit(1)):
        return
    for scope in ("AUDIO_RECORDING", "TRANSCRIPTION", "AI_MEMORY"):
        db.add(ConsentRecord(subject_id=me, scope=scope, context_type="CALL", context_id=call.id,
                             purposes=["April learns from my calls in this chat"]))
    audit(db, me, "consent.grant", "call", call.id, scope="CALLS_IN_CHAT")


async def _participant(db: DB, me: uuid.UUID, call_id: uuid.UUID, lock: bool = False) -> tuple[Call, CallParticipant]:
    q = select(Call).where(Call.id == call_id)
    call = await db.scalar(q.with_for_update() if lock else q)
    part = await db.get(CallParticipant, (call_id, me)) if call else None
    if not part:
        raise not_found("Call")
    return call, part


async def _everyone(db: DB, call_id: uuid.UUID) -> list[uuid.UUID]:
    return list(await db.scalars(select(CallParticipant.user_id).where(CallParticipant.call_id == call_id)))


async def _broadcast(db: DB, call: Call, event: str = "call.changed") -> None:
    await publish(await _everyone(db, call.id), event, {"call_id": call.id, "status": call.status})


@router.post("", response_model=JoinInfo, status_code=201)
async def start_call(body: CallIn, me: Me, db: DB):
    await rate_limit(f"call:{me.id}", 20, 600)
    conv, _ = await require_member(db, me.id, body.conversation_id)
    members = await member_ids(db, conv.id)
    if conv.type == "DIRECT" and not all([await can_contact(db, me.id, u) for u in members if u != me.id]):
        raise forbidden("You can't call this person. You need to be in a family together, or friends.")
    if len(members) < 2:
        raise invalid("There's nobody else here to call")
    await db.execute(select(func.pg_advisory_xact_lock(conv.id.int & 0x7FFFFFFFFFFFFFFF)))
    live = await db.scalar(select(Call).where(Call.conversation_id == conv.id, Call.status.in_(["RINGING", "ACTIVE"])))
    if live:
        raise conflict("There's already a call here", "call_in_progress", call_id=str(live.id))
    call = Call(id=uuid.uuid4(), conversation_id=conv.id, initiated_by=me.id, kind=body.kind,
                room_name=f"call-{uuid.uuid4().hex}", started_at=now(), status="RINGING")
    db.add(call)
    await db.flush()
    db.add_all([CallParticipant(call_id=call.id, user_id=u, status="JOINED" if u == me.id else "RINGING",
                                joined_at=now() if u == me.id else None) for u in members])
    await _as_chosen(db, me.id, call)
    await enqueue(db, "call.timeout", {"call_id": call.id}, at=now() + timedelta(seconds=45))
    await enqueue(db, "push.call", {"call_id": call.id})
    await db.commit()
    view = (await present(db, me.id, [call]))[0]
    await publish([u for u in members if u != me.id], "call.incoming", {"call_id": call.id})
    name = next(p.user.name for p in view.participants if p.user.id == me.id)
    return JoinInfo(call=view, url=get_settings().livekit_url,
                    token=_token(me.id, name, call.room_name, call.kind == "VIDEO"))


@router.get("", response_model=CallPage)
async def history(me: Me, db: DB, missed: bool = False, kind: Literal["AUDIO", "VIDEO"] | None = None,
                  cursor: str | None = None, limit: int = Query(30, ge=1, le=50)):
    q = select(Call).join(CallParticipant, CallParticipant.call_id == Call.id).where(CallParticipant.user_id == me.id)
    if missed:
        q = q.where(CallParticipant.status == "MISSED")
    if kind:
        q = q.where(Call.kind == kind)
    if cursor:
        q = q.where(tuple_(Call.started_at, Call.id) < decode_cursor(cursor))
    rows = list(await db.scalars(q.order_by(Call.started_at.desc(), Call.id.desc()).limit(limit + 1)))
    page = rows[:limit]
    return CallPage(items=await present(db, me.id, page),
                    next_cursor=encode_cursor(page[-1].started_at, page[-1].id) if len(rows) > limit else None)


@router.get("/{call_id}", response_model=CallView)
async def get_call(call_id: uuid.UUID, me: Me, db: DB):
    call, _ = await _participant(db, me.id, call_id)
    return (await present(db, me.id, [call]))[0]


@router.post("/{call_id}/join", response_model=JoinInfo)
async def join(call_id: uuid.UUID, me: Me, db: DB):
    call, part = await _participant(db, me.id, call_id, lock=True)
    await require_member(db, me.id, call.conversation_id)  # removed members can't rejoin
    if call.status not in ("RINGING", "ACTIVE"):
        raise conflict("This call has ended", "call_ended")
    part.status, part.joined_at, part.left_at = "JOINED", part.joined_at or now(), None
    if call.status == "RINGING" and call.initiated_by != me.id:
        call.status, call.answered_at = "ACTIVE", now()
        CALLS.labels("answered").inc()
    await _as_chosen(db, me.id, call)
    await db.commit()
    await _broadcast(db, call)  # a newcomer without consent flips recording.active to false for everyone
    view = (await present(db, me.id, [call]))[0]
    name = next(p.user.name for p in view.participants if p.user.id == me.id)
    return JoinInfo(call=view, url=get_settings().livekit_url,
                    token=_token(me.id, name, call.room_name, call.kind == "VIDEO"))


@router.post("/{call_id}/decline", response_model=Ok)
async def decline(call_id: uuid.UUID, me: Me, db: DB):
    call, part = await _participant(db, me.id, call_id, lock=True)
    if part.status == "RINGING":
        part.status = "DECLINED"
        await db.flush()
        ringing = await db.scalar(select(func.count()).where(CallParticipant.call_id == call.id,
                                                             CallParticipant.status == "RINGING"))
        if call.status == "RINGING" and not ringing:
            await finish(db, call, "DECLINED")
        await db.commit()
        await _broadcast(db, call)
    return Ok()


@router.post("/{call_id}/leave", response_model=Ok)
async def leave(call_id: uuid.UUID, me: Me, db: DB):
    call, part = await _participant(db, me.id, call_id, lock=True)
    if part.status == "JOINED":
        part.status, part.left_at = "LEFT", now()
        await db.flush()
        joined = await db.scalar(select(func.count()).where(CallParticipant.call_id == call.id,
                                                            CallParticipant.status == "JOINED"))
        if call.status == "RINGING" or (call.status == "ACTIVE" and joined < 2):
            await finish(db, call, "MISSED" if call.status == "RINGING" else "ENDED")
        await db.commit()
        await _broadcast(db, call)
    return Ok()


async def missed(db: DB, call: Call, part: CallParticipant) -> None:
    """It rang out, or the caller gave up first. On a closed phone this replaces "is calling"."""
    part.status = "MISSED"
    name = await db.scalar(select(UserProfile.display_name).where(UserProfile.user_id == call.initiated_by))
    await notify(db, part.user_id, "MISSED_CALL", f"Missed call from {name}", "", f"/messages/{call.conversation_id}",
                 dedupe=f"missed:{call.id}")


async def finish(db: DB, call: Call, status: str) -> None:
    """Closes a call and writes its line into the chat. Caller commits through post_message."""
    if call.status not in ("RINGING", "ACTIVE"):
        return
    call.status, call.ended_at = status, now()
    for p in await db.scalars(select(CallParticipant).where(CallParticipant.call_id == call.id)):
        if p.status == "RINGING":
            await missed(db, call, p)
        elif p.status == "JOINED":
            p.status, p.left_at = "LEFT", now()
    CALLS.labels(status.lower()).inc()
    word = "Video call" if call.kind == "VIDEO" else "Voice call"
    if status == "ENDED" and call.answered_at:
        s = int((call.ended_at - call.answered_at).total_seconds())
        text = f"{word} · {s // 60}:{s % 60:02d}"
    else:
        text = f"{word} · {'declined' if status == 'DECLINED' else 'no answer'}"
    conv = await db.get(Conversation, call.conversation_id)
    await enqueue(db, "livekit.close", {"room": call.room_name})
    await post_message(db, conv, call.initiated_by, text, kind="CALL", data={"call_id": str(call.id), "status": status})


# ---------------------------------------------------------------- recording consent
@router.post("/{call_id}/recording", response_model=CallView)
async def request_recording(call_id: uuid.UUID, body: RecordingRequest, me: Me, db: DB):
    """Asks everyone. Nothing is captured until each person in the call has agreed for themselves."""
    call, part = await _participant(db, me.id, call_id, lock=True)
    if call.status != "ACTIVE" or part.status != "JOINED":
        raise conflict("Recording can only be requested during a call", "call_not_active")
    call.recording_requested_by, call.recording_purpose = me.id, body.purpose
    audit(db, me.id, "call.recording_requested", "call", call.id)
    await db.commit()
    await _broadcast(db, call)
    return (await present(db, me.id, [call]))[0]


@router.delete("/{call_id}/recording", response_model=CallView)
async def stop_recording(call_id: uuid.UUID, me: Me, db: DB):
    """Anyone in the call may stop recording. What was already agreed and captured is kept."""
    call, _ = await _participant(db, me.id, call_id, lock=True)
    call.recording_requested_by = None
    await db.commit()
    await _broadcast(db, call)
    return (await present(db, me.id, [call]))[0]


@router.put("/{call_id}/consent", response_model=CallView)
async def set_consent(call_id: uuid.UUID, body: ConsentIn, me: Me, db: DB):
    call, _ = await _participant(db, me.id, call_id)
    want = set(body.scopes)
    if ("TRANSCRIPTION" in want and "AUDIO_RECORDING" not in want) or \
            ("AI_MEMORY" in want and "TRANSCRIPTION" not in want) or \
            ("HEALTH_MEMORY" in want and "AI_MEMORY" not in want):
        raise invalid("Transcription needs recording, and April's memory needs transcription")
    for scope in CALL_SCOPES:
        current = await active(db, me.id, scope, context_id=call.id)
        if scope in want and not current:
            if call.status not in ("RINGING", "ACTIVE"):
                raise conflict("You can withdraw consent after a call, but not add it", "call_ended")
            db.add(ConsentRecord(subject_id=me.id, scope=scope, context_type="CALL", context_id=call.id,
                                 purposes=[call.recording_purpose or "Call recording"]))
            audit(db, me.id, "consent.grant", "call", call.id, scope=scope)
        elif scope not in want and current:
            await revoke(db, current, me.id)
    await db.commit()
    await _broadcast(db, call)
    return (await present(db, me.id, [call]))[0]


@router.post("/{call_id}/tracks", response_model=Ok, status_code=201)
async def add_track(call_id: uuid.UUID, body: TrackIn, me: Me, db: DB):
    """Each device uploads only its owner's microphone, so consent and speaker identity are exact."""
    call, _ = await _participant(db, me.id, call_id)
    m = await db.get(MediaAsset, body.media_id)
    if not m or m.owner_id != me.id or m.kind != "AUDIO" or m.status != "READY":
        raise not_found("Upload")
    if not await active(db, me.id, "AUDIO_RECORDING", context_id=call.id):
        await enqueue(db, "media.delete", {"media_id": m.id})
        await db.commit()
        raise forbidden("Recording consent was withdrawn, so this audio was discarded")
    rec = CallRecording(id=uuid.uuid4(), call_id=call.id, speaker_id=me.id, media_id=m.id, offset_ms=body.offset_ms)
    db.add(rec)
    await db.flush()
    await enqueue(db, "call.transcribe", {"recording_id": rec.id})
    await db.commit()
    return Ok()


@router.get("/{call_id}/transcript", response_model=TranscriptView)
async def transcript(call_id: uuid.UUID, me: Me, db: DB):
    await _participant(db, me.id, call_id)
    t = await db.scalar(select(CallTranscript).where(CallTranscript.call_id == call_id))
    if not t:
        raise not_found("Transcript")
    rows = list(await db.scalars(select(TranscriptSegment).where(TranscriptSegment.transcript_id == t.id)
                                 .order_by(TranscriptSegment.start_ms)))
    cards = await user_cards(db, {s.speaker_id for s in rows})
    return TranscriptView(language=t.language, source=t.source, segments=[
        SegmentView(speaker=cards.get(s.speaker_id), start_ms=s.start_ms, end_ms=s.end_ms, text=s.text) for s in rows])


