"""Outbox handlers. Each re-reads state and re-checks consent, because time has passed since it was queued."""
import asyncio
import io
import json
import logging
import subprocess
import tempfile
import time
import uuid
from datetime import timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from livekit import api as lk
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from . import graph, storage, translation
from .april import briefing, index, memory, orchestrator, prompts, provider, reconnect
from .april.retrieval import my_plans
from .config import get_settings
from .consent import active, revoke
from .demo import visits
from .errors import ApiError
from .infra import DEMO, enqueue, publish
from .models import (
    DATED,
    Call,
    CallParticipant,
    CallRecording,
    CallTranscript,
    ConsentRecord,
    Conversation,
    FamilyEvent,
    FamilyMembership,
    MediaAsset,
    Memory,
    MemorySource,
    Message,
    MessageTranslation,
    Notification,
    OutboxEvent,
    Person,
    Post,
    PostAudience,
    Reminder,
    SimulationSession,
    Story,
    StoryMedia,
    TranscriptSegment,
    User,
    UserDevice,
    UserProfile,
    VoiceAuthorization,
    VoiceProfile,
    VoiceSample,
)
from .notify import notify, nudge
from .observability import JOB_LATENCY
from .security import decrypt, now

log = logging.getLogger("elora.jobs")
MAX_ATTEMPTS = 5


# ---------------------------------------------------------------- media
def _ffmpeg(*args: str) -> bytes:
    p = subprocess.run(["ffmpeg", "-v", "error", "-nostdin", *args], capture_output=True, timeout=300)  # noqa: S603, S607
    if p.returncode:
        raise ValueError("unreadable media")
    return p.stdout


def _probe(path: str) -> dict:
    p = subprocess.run(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", path],  # noqa: S603, S607
                       capture_output=True, timeout=60)
    return json.loads(p.stdout or b"{}")


def _image(raw: bytes) -> tuple[bytes, bytes, int, int]:
    """Re-encode: applies rotation, drops EXIF (including GPS) and anything hidden after the pixels."""
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
    im.thumbnail((2048, 2048))
    full, thumb = io.BytesIO(), io.BytesIO()
    im.save(full, "JPEG", quality=86, optimize=True)
    small = im.copy()
    small.thumbnail((480, 480))
    small.save(thumb, "JPEG", quality=78)
    return full.getvalue(), thumb.getvalue(), im.width, im.height


async def media_process(db: AsyncSession, p: dict) -> None:
    m = await db.get(MediaAsset, uuid.UUID(p["media_id"]))
    if not m or m.status == "REJECTED" or (m.kind == "IMAGE" and m.thumb_key):
        return
    raw = await storage.read(m.object_key)
    thumb = f"{m.object_key}-thumb"
    try:
        if m.kind == "IMAGE":
            full, small, m.width, m.height = await asyncio.to_thread(_image, raw)
            await storage.write(m.object_key, full, "image/jpeg")
            await storage.write(thumb, small, "image/jpeg")
            m.content_type, m.size_bytes, m.thumb_key = "image/jpeg", len(full), thumb
        elif m.kind in ("VIDEO", "AUDIO"):
            with tempfile.TemporaryDirectory() as d:
                src = Path(d) / "in"
                await asyncio.to_thread(src.write_bytes, raw)
                info = await asyncio.to_thread(_probe, str(src))
                if dur := info.get("format", {}).get("duration"):
                    m.duration_ms = int(float(dur) * 1000)
                if m.kind == "VIDEO":
                    v = next(s for s in info["streams"] if s["codec_type"] == "video")
                    out = Path(d) / "out.mp4"
                    await asyncio.to_thread(_ffmpeg, "-i", str(src), "-vf", "scale='min(1280,iw)':-2", "-c:v", "libx264",
                                            "-preset", "veryfast", "-crf", "26", "-pix_fmt", "yuv420p", "-c:a", "aac",
                                            "-map_metadata", "-1", "-movflags", "+faststart", str(out))
                    small = await asyncio.to_thread(_ffmpeg, "-i", str(out), "-frames:v", "1", "-vf", "scale=480:-2",
                                                    "-f", "mjpeg", "-")
                    data = await asyncio.to_thread(out.read_bytes)
                    await storage.write(m.object_key, data, "video/mp4")
                    await storage.write(thumb, small, "image/jpeg")
                    m.thumb_key, m.content_type, m.size_bytes = thumb, "video/mp4", len(data)
                    m.width, m.height = v.get("width"), v.get("height")
    except (UnidentifiedImageError, Image.DecompressionBombError, ValueError, StopIteration, OSError):
        m.status = "REJECTED"
        await db.commit()
        await storage.delete(m.object_key)
        return
    m.status = "READY"
    await db.commit()
    await publish([m.owner_id], "media.ready", {"media_id": m.id})


async def media_delete(db: AsyncSession, p: dict) -> None:
    if m := await db.get(MediaAsset, uuid.UUID(p["media_id"])):
        await storage.delete(m.object_key, m.thumb_key)
        await db.delete(m)


async def transcribe_long(raw: bytes, language: str = "unknown") -> tuple[list[tuple[int, int, str]], str | None]:
    """Splits at 28 s, under the 30 s REST limit. Returns (start ms, end ms, text) per clip."""
    out, lang = [], None
    with tempfile.TemporaryDirectory() as d:
        src = Path(d) / "in"
        await asyncio.to_thread(src.write_bytes, raw)
        await asyncio.to_thread(_ffmpeg, "-i", str(src), "-ac", "1", "-ar", "16000", "-f", "segment", "-segment_time",
                                "28", f"{d}/p%04d.wav")
        for i, part in enumerate(sorted(await asyncio.to_thread(lambda: list(Path(d).glob("p*.wav"))))):
            data = await asyncio.to_thread(part.read_bytes)
            if len(data) < 16_000:  # under half a second
                continue
            text, found = await provider.transcribe(data, "audio/wav", language)
            lang = lang or found
            if text.strip():
                out.append((i * 28_000, i * 28_000 + len(data) // 32, text.strip()))
    return out, lang


def voice_sample(raw: bytes, seconds: int = 14) -> bytes | None:
    """Up to 14 seconds of the speaker for a voice copy, or None if they said too little. Sarvam takes 15 at most."""
    with tempfile.TemporaryDirectory() as d:
        src, out = Path(d) / "in", Path(d) / "out.wav"
        src.write_bytes(raw)
        _ffmpeg("-i", str(src), "-ac", "1", "-ar", "24000", "-af",
                "silenceremove=start_periods=1:start_threshold=-45dB", "-t", str(seconds), str(out))
        data = out.read_bytes()
    return data if len(data) > 2 * 48_000 else None


# ---------------------------------------------------------------- calls
async def call_timeout(db: AsyncSession, p: dict) -> None:
    from .routers.calls import finish
    call = await db.scalar(select(Call).where(Call.id == uuid.UUID(p["call_id"])).with_for_update())
    if not call or call.status not in ("RINGING", "ACTIVE"):
        return
    ringing = list(await db.scalars(select(CallParticipant).where(CallParticipant.call_id == call.id,
                                                                  CallParticipant.status == "RINGING")))
    for part in ringing:
        part.status = "MISSED"
        name = await db.scalar(select(UserProfile.display_name).where(UserProfile.user_id == call.initiated_by))
        await notify(db, part.user_id, "MISSED_CALL", f"Missed call from {name}", "",
                     f"/messages/{call.conversation_id}", dedupe=f"missed:{call.id}")
    if call.status == "RINGING":
        await finish(db, call, "MISSED")
    await db.commit()
    everyone = list(await db.scalars(select(CallParticipant.user_id).where(CallParticipant.call_id == call.id)))
    await publish(everyone, "call.changed", {"call_id": call.id, "status": call.status})


def _livekit() -> lk.LiveKitAPI:
    st = get_settings()
    url = (st.livekit_internal_url or st.livekit_url).replace("ws", "http", 1)
    return lk.LiveKitAPI(url if url.startswith("http") else st.livekit_internal_url, st.livekit_api_key,
                         st.livekit_api_secret)


async def livekit_close(db: AsyncSession, p: dict) -> None:
    async with _livekit() as api:
        try:
            await api.room.delete_room(lk.DeleteRoomRequest(room=p["room"]))
        except lk.TwirpError as exc:
            if exc.code != "not_found":
                raise


async def sweep_calls(db: AsyncSession) -> None:
    """Ends calls whose apps vanished without hanging up."""
    from .routers.calls import finish
    stale = list(await db.scalars(select(Call).where(Call.status == "ACTIVE",
                                                     Call.answered_at < now() - timedelta(minutes=2))))
    if not stale:
        return
    async with _livekit() as api:
        rooms = {r.name: r.num_participants for r in
                 (await api.room.list_rooms(lk.ListRoomsRequest(names=[c.room_name for c in stale]))).rooms}
    for c in stale:
        if rooms.get(c.room_name, 0) < 1:
            await finish(db, c, "ENDED")
            await db.commit()


async def call_transcribe(db: AsyncSession, p: dict) -> None:
    rec = await db.get(CallRecording, uuid.UUID(p["recording_id"]))
    if not rec or not rec.media_id or not provider.enabled():
        return
    if not await active(db, rec.speaker_id, "TRANSCRIPTION", context_id=rec.call_id):
        return
    if await db.scalar(select(TranscriptSegment.id).where(TranscriptSegment.recording_id == rec.id).limit(1)):
        return
    media = await db.get(MediaAsset, rec.media_id)
    segments, lang = await transcribe_long(await storage.read(media.object_key))
    # Consent may have been withdrawn while the audio was being processed.
    if not await active(db, rec.speaker_id, "TRANSCRIPTION", context_id=rec.call_id):
        return
    t = await db.scalar(select(CallTranscript).where(CallTranscript.call_id == rec.call_id))
    if not t:
        t = CallTranscript(id=uuid.uuid4(), call_id=rec.call_id, language=lang)
        db.add(t)
        await db.flush()
    for a, b, text in segments:
        seg = TranscriptSegment(id=uuid.uuid4(), transcript_id=t.id, speaker_id=rec.speaker_id, recording_id=rec.id,
                                start_ms=rec.offset_ms + a, end_ms=rec.offset_ms + b, text=text)
        db.add(seg)
        await db.flush()
        await enqueue(db, "index", {"type": "TRANSCRIPT", "id": seg.id})
    rec.status = "TRANSCRIBED"
    # Wait briefly so everyone's track is in. If a later track finishes, only its job (higher count) does the work.
    await db.flush()
    done = await _transcribed(db, rec.call_id)
    await enqueue(db, "memory.call", {"call_id": rec.call_id, "tracks": done},
                  dedupe=f"memory-call:{rec.call_id}:{rec.id}", at=now() + timedelta(seconds=60))


async def _transcribed(db: AsyncSession, call_id: uuid.UUID) -> int:
    return await db.scalar(select(func.count()).select_from(CallRecording).where(
        CallRecording.call_id == call_id, CallRecording.status == "TRANSCRIBED"))


async def memory_call(db: AsyncSession, p: dict) -> None:
    call = await db.get(Call, uuid.UUID(p["call_id"]))
    t = await db.scalar(select(CallTranscript).where(CallTranscript.call_id == call.id)) if call else None
    if not t or await _transcribed(db, call.id) > p.get("tracks", 0):
        return
    parts = list(await db.scalars(select(CallParticipant.user_id).where(CallParticipant.call_id == call.id,
                                                                        CallParticipant.joined_at.is_not(None))))
    agreed = {u for u in parts if await active(db, u, "AI_MEMORY", context_id=call.id)}
    rows = [(s.speaker_id, s.text) for s in await db.scalars(select(TranscriptSegment).where(
        TranscriptSegment.transcript_id == t.id).order_by(TranscriptSegment.start_ms)) if s.speaker_id in agreed]
    for owner in agreed:
        n = await memory.extract(db, owner, rows, source_type="CALL", source_id=call.id, at=call.started_at,
                                 call_id=call.id)
        if n:
            await notify(db, owner, "MEMORY", "April noted a few things from your call",
                         "Review, correct or delete them any time.", "/memories", dedupe=f"memories:{call.id}")
    await briefing.touch(*agreed)


async def memory_conversation(db: AsyncSession, p: dict) -> None:
    """Requested by one member. Uses only recent messages from members who let April read them."""
    owner, cid = uuid.UUID(p["user_id"]), uuid.UUID(p["conversation_id"])
    from .april.retrieval import _author_consents
    from .authz import message_visible
    rows = list(await db.scalars(select(Message).where(
        Message.conversation_id == cid, message_visible(owner), _author_consents(), Message.deleted_at.is_(None),
        Message.kind == "TEXT").order_by(Message.seq.desc()).limit(80)))[::-1]
    if rows:
        await memory.extract(db, owner, [(m.sender_id, m.body) for m in rows], source_type="MESSAGE",
                             source_id=rows[-1].id, at=rows[-1].created_at)
        await briefing.touch(owner)


async def chat_settled(db: AsyncSession, p: dict) -> None:
    await reconnect.settled(db, uuid.UUID(p["conversation_id"]))


# ---------------------------------------------------------------- retrieval index and deletion
async def index_source(db: AsyncSession, p: dict) -> None:
    kind, sid = p["type"], uuid.UUID(p["id"])
    await index.index(db, kind, sid)
    author = {"POST": Post.author_id, "MESSAGE": Message.sender_id, "MEMORY": Memory.owner_user_id}.get(kind)
    if author is not None:
        await briefing.touch(await db.scalar(select(author).where(author.class_.id == sid)))


async def purge(db: AsyncSession, p: dict) -> None:
    kind, sid = p["type"], uuid.UUID(p["id"])
    await index.purge_source(db, kind, sid)
    if kind == "POST":
        from .models import Comment, PostMedia
        for cid in await db.scalars(select(Comment.id).where(Comment.post_id == sid)):
            await index.purge_source(db, "COMMENT", cid)
        media = PostMedia.media_id, PostMedia.post_id
    elif kind == "MESSAGE":
        from .models import MessageAttachment
        media = MessageAttachment.media_id, MessageAttachment.message_id
        await storage.delete(*await translation.drop(db, MessageTranslation.message_id == sid))
    elif kind == "STORY":
        media = StoryMedia.media_id, StoryMedia.story_id
    else:
        return
    for mid in await db.scalars(select(media[0]).where(media[1] == sid)):
        if not await _in_use(db, mid, except_source=sid):
            await media_delete(db, {"media_id": str(mid)})


async def _in_use(db: AsyncSession, media_id: uuid.UUID, except_source: uuid.UUID) -> bool:
    from .models import MessageAttachment, PostMedia
    for a, b in ((PostMedia.media_id, PostMedia.post_id), (MessageAttachment.media_id, MessageAttachment.message_id),
                 (StoryMedia.media_id, StoryMedia.story_id)):
        if await db.scalar(select(a).where(a == media_id, b != except_source).limit(1)):
            return True
    return bool(await db.scalar(select(VoiceSample.id).where(VoiceSample.media_id == media_id).limit(1))
                or await db.scalar(select(UserProfile.user_id).where(UserProfile.avatar_media_id == media_id)))


async def conversation_reindex(db: AsyncSession, p: dict) -> None:
    """A member switched April's access on or off for what they wrote here."""
    for mid in list(await db.scalars(select(Message.id).where(
            Message.conversation_id == uuid.UUID(p["conversation_id"]), Message.sender_id == uuid.UUID(p["user_id"]),
            Message.deleted_at.is_(None)))):
        await index.index(db, "MESSAGE", mid)
        # Memories that rested on these messages go as well when access is withdrawn.
        from .models import ConversationMember
        member = await db.get(ConversationMember, (uuid.UUID(p["conversation_id"]), uuid.UUID(p["user_id"])))
        if not member or not member.ai_consent:
            await index.purge_source(db, "MESSAGE", mid)


async def consent_revoked(db: AsyncSession, p: dict) -> None:
    c = await db.get(ConsentRecord, uuid.UUID(p["consent_id"]))
    if not c or c.status == "ACTIVE":
        return
    if c.context_type == "CALL":
        recs = list(await db.scalars(select(CallRecording).where(CallRecording.call_id == c.context_id,
                                                                 CallRecording.speaker_id == c.subject_id)))
        if c.scope in ("AUDIO_RECORDING", "TRANSCRIPTION"):
            for r in recs:
                for sid in list(await db.scalars(select(TranscriptSegment.id).where(
                        TranscriptSegment.recording_id == r.id))):
                    await index.purge_source(db, "TRANSCRIPT", sid)
                await db.execute(delete(TranscriptSegment).where(TranscriptSegment.recording_id == r.id))
                if c.scope == "AUDIO_RECORDING":
                    media_id = r.media_id
                    await db.delete(r)
                    await db.flush()
                    if media_id:
                        await media_delete(db, {"media_id": str(media_id)})
        # Everyone's memories from this call may quote this speaker, so they all go.
        await index.purge_source(db, "CALL", c.context_id)
    elif c.context_type in ("VOICE_PROFILE", "CHAT"):
        await db.execute(delete(VoiceAuthorization).where(VoiceAuthorization.consent_id == c.id))
        if c.artifact_key:
            await storage.delete(c.artifact_key)
            c.artifact_key = None
        if c.scope in ("VOICE_CLONING", "VOICE_ARCHIVE"):
            prof = await db.scalar(select(VoiceProfile).where(VoiceProfile.owner_id == c.subject_id))
            if prof and prof.provider_voice_encrypted and not await active(db, c.subject_id, "VOICE_CLONING"):
                if (cl := provider.cloner()) is None:
                    raise ApiError(503, "cloner_missing", "The provider copy still needs deleting")
                await cl.delete(decrypt(prof.provider_voice_encrypted.encode()).decode())
                prof.provider_voice_encrypted, prof.provider, prof.status = None, None, "ARCHIVE_ONLY"
            if prof and c.scope == "VOICE_ARCHIVE":
                for s in list(await db.scalars(select(VoiceSample).where(VoiceSample.voice_profile_id == prof.id))):
                    mid = s.media_id
                    await db.delete(s)
                    await db.flush()
                    await media_delete(db, {"media_id": str(mid)})
    if c.scope == "CHAT_TRANSLATION" and not await active(db, c.subject_id, "CHAT_TRANSLATION"):
        await storage.delete(*await translation.drop(db, translation.by(c.subject_id)))
    if c.scope == "VOICE_TRANSLATION" and not await active(db, c.subject_id, "VOICE_TRANSLATION"):
        await storage.delete(*await translation.drop(db, translation.by(c.subject_id), MessageTranslation.voice == "CLONED"))
        await enqueue(db, "messages.translate_recent", {"user_id": c.subject_id})  # again, in a stock voice
    if c.scope == "BEHAVIORAL_SIMULATION":
        await db.execute(update(SimulationSession).where(SimulationSession.consent_id == c.id,
                                                         SimulationSession.ended_at.is_(None)).values(ended_at=now()))


async def account_delete(db: AsyncSession, p: dict) -> None:
    uid = uuid.UUID(p["user_id"])
    user = await db.get(User, uid)
    if not user or user.status != "DELETING":
        return
    prof = await db.scalar(select(VoiceProfile).where(VoiceProfile.owner_id == uid))
    if prof and prof.provider_voice_encrypted and (cl := provider.cloner()):
        await cl.delete(decrypt(prof.provider_voice_encrypted.encode()).decode())
    for key in await db.scalars(select(ConsentRecord.artifact_key).where(ConsentRecord.subject_id == uid)):
        await storage.delete(key)
    # Voices others let this person rehearse with have nobody left to use them.
    for c in list(await db.scalars(select(ConsentRecord).where(ConsentRecord.context_type == "CHAT",
                                                               ConsentRecord.recipient_ids.contains([uid])))):
        await revoke(db, c, None)
    for kind, model, col in (("POST", Post, Post.author_id), ("MESSAGE", Message, Message.sender_id),
                             ("STORY", Story, Story.created_by), ("MEMORY", Memory, Memory.owner_user_id)):
        for sid in list(await db.scalars(select(model.id).where(col == uid))):
            await index.purge_source(db, kind, sid)
    for cid in await db.scalars(select(CallRecording.call_id).where(CallRecording.speaker_id == uid)):
        await index.purge_source(db, "CALL", cid)
    for m in list(await db.scalars(select(MediaAsset).where(MediaAsset.owner_id == uid))):
        await storage.delete(m.object_key, m.thumb_key)
    await db.execute(delete(TranscriptSegment).where(TranscriptSegment.speaker_id == uid))
    await db.execute(delete(MessageTranslation).where(translation.by(uid)))
    await db.execute(update(Message).where(Message.sender_id == uid).values(deleted_at=now(), body="", data={}))
    await db.execute(update(Story).where(Story.created_by == uid).values(deleted_at=now(), original_text="", summary=None,
                                                                        translations={}))
    # The tree keeps an unclaimed placeholder so other relatives stay connected, without personal details.
    person = await db.scalar(select(Person).where(Person.user_id == uid))
    if person:
        person.user_id, person.birth_date, person.display_name = None, None, "Former member"
        await db.execute(update(FamilyMembership).where(FamilyMembership.person_id == person.id).values(user_id=None))
        await enqueue(db, "graph.sync", {"kind": "person", "id": person.id})
    await db.flush()
    await db.delete(user)


# ---------------------------------------------------------------- stories
async def _read_story(db: AsyncSession, s: Story, pages: list[uuid.UUID]) -> None:
    text, status = "", "UNAVAILABLE"
    if provider.enabled():
        keys = dict((await db.execute(select(MediaAsset.id, MediaAsset.object_key).join(
            StoryMedia, StoryMedia.media_id == MediaAsset.id).where(StoryMedia.story_id == s.id))).all())
        try:
            # Turned upright and made a JPEG here too, because the photo's own job may not have run yet.
            files = [(await asyncio.to_thread(_image, await storage.read(keys[i])))[0] for i in pages if i in keys]
            text, status = (await provider.read_pages(files, s.language))[:50_000], "READY"
        except (ValueError, OSError, Image.DecompressionBombError):
            status = "FAILED"
        except ApiError as exc:
            if exc.code not in ("ai_credits_exhausted", "ai_key_rejected"):
                raise  # worth another try
    await db.refresh(s, with_for_update=True)  # reading takes a while: it may have been deleted or typed in meanwhile
    if not s.deleted_at and s.transcription_status == "PENDING":
        s.original_text, s.transcription_status = text, status


async def story_process(db: AsyncSession, p: dict) -> None:
    s = await db.get(Story, uuid.UUID(p["story_id"]))
    if not s or s.deleted_at:
        return
    if s.transcription_status == "PENDING" and s.text_origin == "READ":
        if not p.get("pages"):
            return  # only the title changed; the job that knows the order of the pages does the rest
        await _read_story(db, s, [uuid.UUID(str(x)) for x in p["pages"]])
        if s.deleted_at or s.transcription_status == "PENDING":
            return
    elif s.transcription_status == "PENDING":
        if not provider.enabled():
            s.transcription_status = "UNAVAILABLE"
        else:
            m = await db.scalar(select(MediaAsset).join(StoryMedia, StoryMedia.media_id == MediaAsset.id).where(
                StoryMedia.story_id == s.id, StoryMedia.role == "ORIGINAL", MediaAsset.kind == "AUDIO").limit(1))
            try:
                parts, lang = await transcribe_long(await storage.read(m.object_key), "unknown")
                s.original_text, s.text_origin = "\n".join(t for *_, t in parts), "TRANSCRIBED"
                s.language, s.transcription_status = lang or s.language, "READY"
            except ValueError:
                s.transcription_status = "FAILED"
    if provider.enabled() and s.original_text and not s.summary:
        try:
            out = await provider.chat_json([{"role": "system", "content": prompts.STORY},
                                            {"role": "user", "content": s.original_text[:24_000]}], prompts.STORY_SCHEMA)
            s.summary = out["summary"][:1500]
            if s.title == "Untitled story":
                s.title, s.category = out["title"][:160], out["category"]
        except ApiError as exc:
            log.warning("story summary skipped", extra={"fields": {"code": exc.code}})
    await enqueue(db, "index", {"type": "STORY", "id": s.id})
    await db.commit()
    if s.created_by:
        await publish([s.created_by], "story.ready", {"story_id": s.id})


# ---------------------------------------------------------------- April in groups, notifications, nudges
async def april_group(db: AsyncSession, p: dict) -> None:
    from .messaging import APRIL_MENTION, post_message
    src = await db.get(Message, uuid.UUID(p["message_id"]))
    conv = await db.get(Conversation, src.conversation_id) if src else None
    if not src or src.deleted_at or not conv.april_enabled or not src.sender_id:
        return
    question = APRIL_MENTION.sub(" ", src.body).strip(" ,:") or "What can you help with?"
    await provider.spend(src.sender_id)
    turn = await orchestrator.prepare(db, src.sender_id, question, conversation_id=conv.id)
    turn.evidence = [e for e in turn.evidence if e.id != src.id]
    for i, e in enumerate(turn.evidence, 1):
        e.ref = f"S{i}"
    text = "".join([d async for d in orchestrator.answer(turn, [], extra=prompts.GROUP)])
    clean, sources = orchestrator.cite(turn, text)
    if not (await db.get(Conversation, conv.id, populate_existing=True)).april_enabled:
        return
    await post_message(db, conv, None, clean, kind="APRIL", reply_to=src.id, client_id=None,
                       data={"sources": sources, "mode": "sarvam" if provider.enabled() else "extractive"})


async def notify_deliver(db: AsyncSession, p: dict) -> None:
    n = await db.get(Notification, uuid.UUID(p["notification_id"]))
    if n and not n.dismissed_at:
        await publish([n.user_id], "notification.new", {"id": n.id, "title": n.title, "body": n.body, "link": n.link})
        await push(db, [n.user_id], n.title, n.body, n.link)


async def push(db: AsyncSession, users, title: str, body: str, link: str, category: str = "default") -> None:
    """Expo push service, which relays to FCM. Bodies stay generic for chats, so lock screens don't leak them."""
    import httpx
    tokens = list(await db.scalars(select(UserDevice.push_token).where(
        UserDevice.user_id.in_(users), UserDevice.push_token.startswith("ExponentPushToken"))))
    if not tokens:
        return
    async with httpx.AsyncClient(timeout=10) as c:
        r = await c.post("https://exp.host/--/api/v2/push/send", json=[
            {"to": t, "title": title, "body": body, "data": {"link": link}, "channelId": category,
             "priority": "high" if category == "calls" else "default"} for t in tokens])
        for t, res in zip(tokens, r.json().get("data", []), strict=False):
            if res.get("details", {}).get("error") == "DeviceNotRegistered":
                await db.execute(delete(UserDevice).where(UserDevice.push_token == t))


async def push_message(db: AsyncSession, p: dict) -> None:
    from .infra import redis_client
    users = [uuid.UUID(u) for u in p["user_ids"]]
    if users:
        here = await redis_client().mget([f"presence:{u}" for u in users])
        away = [u for u, h in zip(users, here, strict=True) if not h]
        await push(db, away, p["title"], "Sent you a message", f"/messages/{p['conversation_id']}")


async def push_call(db: AsyncSession, p: dict) -> None:
    call = await db.get(Call, uuid.UUID(p["call_id"]))
    if call and call.status == "RINGING":
        name = await db.scalar(select(UserProfile.display_name).where(UserProfile.user_id == call.initiated_by))
        users = list(await db.scalars(select(CallParticipant.user_id).where(
            CallParticipant.call_id == call.id, CallParticipant.status == "RINGING")))
        await push(db, users, f"{name} is calling", "Tap to answer", f"/call/{call.id}", "calls")


async def graph_sync(db: AsyncSession, p: dict) -> None:
    await graph.sync_entity(db, p["kind"], uuid.UUID(p["id"]))


HANDLERS = {
    "media.process": media_process, "media.delete": media_delete, "call.timeout": call_timeout,
    "livekit.close": livekit_close, "call.transcribe": call_transcribe, "memory.call": memory_call,
    "memory.conversation": memory_conversation, "index": index_source, "purge": purge,
    "conversation.reindex": conversation_reindex, "consent.revoked": consent_revoked, "account.delete": account_delete,
    "story.process": story_process, "april.group": april_group, "chat.settled": chat_settled, "notify.deliver": notify_deliver,
    "push.message": push_message, "push.call": push_call, "graph.sync": graph_sync,
    "demo.index": visits.index_copy, "demo.delete": visits.delete_copy,
    "message.translate": translation.translate_message, "messages.translate_recent": translation.translate_recent,
}


async def process(event_id: uuid.UUID) -> str:
    """Runs one outbox event. A failure is retried with backoff up to MAX_ATTEMPTS, then parked as FAILED."""
    from .db import session
    async with session() as db:
        ev = await db.scalar(select(OutboxEvent).where(OutboxEvent.id == event_id, OutboxEvent.status != "DONE")
                             .with_for_update(skip_locked=True))
        if not ev:
            return "SKIPPED"
        topic, payload, start = ev.topic, ev.payload, time.perf_counter()
        ev.attempts += 1
        attempts = ev.attempts
        await db.commit()
        whose = DEMO.set(bool(payload.get("demo")))
        try:
            await HANDLERS[topic](db, payload)
            await db.execute(update(OutboxEvent).where(OutboxEvent.id == event_id).values(status="DONE", last_error=None))
            await db.commit()
            outcome = "DONE"
        except Exception as exc:
            await db.rollback()
            if getattr(exc, "code", "") == provider.SERVER_LIMIT:  # not a failure: it waits for tomorrow, spread over an hour
                await db.execute(update(OutboxEvent).where(OutboxEvent.id == event_id).values(
                    status="PENDING", attempts=attempts - 1, last_error=provider.SERVER_LIMIT,
                    available_at=provider.next_day() + timedelta(seconds=event_id.int % 3600)))
                await db.commit()
                return "PENDING"
            outcome = "FAILED" if attempts >= MAX_ATTEMPTS else "PENDING"
            await db.execute(update(OutboxEvent).where(OutboxEvent.id == event_id).values(
                status=outcome, last_error=f"{type(exc).__name__}: {getattr(exc, 'code', '')}"[:300],
                available_at=now() + timedelta(seconds=5 * 4**attempts)))
            await db.commit()
            log.warning("job failed", exc_info=not isinstance(exc, ApiError),
                        extra={"fields": {"topic": topic, "attempt": attempts, "error": type(exc).__name__}})
        finally:
            DEMO.reset(whose)
        JOB_LATENCY.labels(topic, outcome).observe(time.perf_counter() - start)
        return outcome


async def claim_ready(limit: int = 100) -> list[uuid.UUID]:
    """Marks due events as dispatched; anything dispatched but unfinished after five minutes is picked up again."""
    from .db import session
    async with session() as db:
        ids = list(await db.scalars(select(OutboxEvent.id).where(or_(
            (OutboxEvent.status == "PENDING") & (OutboxEvent.available_at <= now()),
            (OutboxEvent.status == "DISPATCHED") & (OutboxEvent.available_at <= now() - timedelta(minutes=5))))
            .order_by(OutboxEvent.available_at).limit(limit).with_for_update(skip_locked=True)))
        if ids:
            await db.execute(update(OutboxEvent).where(OutboxEvent.id.in_(ids)).values(
                status="DISPATCHED", available_at=now()))
        await db.commit()
        return ids


# ---------------------------------------------------------------- schedules
async def every_minute(db: AsyncSession) -> None:
    for r in list(await db.scalars(select(Reminder).where(Reminder.status == "SCHEDULED", Reminder.due_at <= now())
                                   .limit(200).with_for_update(skip_locked=True))):
        await notify(db, r.user_id, "REMINDER", r.text, "", "/notifications", dedupe=f"rem:{r.id}:{r.due_at:%Y%m%d%H%M}")
        if r.repeat_days:
            while r.due_at <= now():
                r.due_at += timedelta(days=r.repeat_days)
        else:
            r.status = "SENT"
    for c in list(await db.scalars(select(ConsentRecord).where(
            or_(ConsentRecord.status == "ACTIVE", (ConsentRecord.status == "PENDING") & (ConsentRecord.context_type == "CHAT")),
            ConsentRecord.expires_at <= now()))):
        await revoke(db, c, None, "EXPIRED")
    await db.execute(update(ConsentRecord).where(ConsentRecord.status == "PENDING", ConsentRecord.context_type != "CHAT",
                                                 ConsentRecord.challenge_expires_at <= now()).values(status="EXPIRED"))
    for m in list(await db.scalars(select(Memory).where(Memory.status == "ACTIVE", Memory.expires_at <= now()))):
        m.status, m.content = "EXPIRED", ""
        await db.execute(delete(MemorySource).where(MemorySource.memory_id == m.id))
        await index.remove(db, "MEMORY", m.id)
    await db.commit()
    await sweep_calls(db)


async def hourly(db: AsyncSession) -> None:
    """Gentle, opt-out suggestions. Never based on how often people talk."""
    from .routers.events import next_occurrence
    await visits.delete_old(db)
    users = (await db.execute(select(User.id, UserProfile.time_zone).join(
        UserProfile, UserProfile.user_id == User.id).where(
        User.status == "ACTIVE", User.demo_id.is_(None)))).all()  # a demo lasts a day; its relatives read nothing
    for uid, tz in users:
        today = now().astimezone(ZoneInfo(tz)).date()
        fams = select(FamilyMembership.family_network_id).where(FamilyMembership.user_id == uid,
                                                                FamilyMembership.status == "ACTIVE")
        for p in await db.scalars(select(Person).join(FamilyMembership, FamilyMembership.person_id == Person.id).where(
                FamilyMembership.family_network_id.in_(fams), FamilyMembership.status == "ACTIVE",
                Person.birth_date.is_not(None), Person.is_deceased.is_(False),
                or_(Person.user_id.is_(None), Person.user_id != uid)).distinct()):
            day = next_occurrence(p.birth_date, today)
            if (n := (day - today).days) <= 2:
                when = ("today", "tomorrow", "in two days")[n]
                await nudge(db, uid, p.id, "BIRTHDAY", f"{p.display_name}'s birthday is {when}", "", "/events",
                            f"bday:{p.id}:{day.year}")
        for e in await db.scalars(select(FamilyEvent).where(FamilyEvent.family_network_id.in_(fams),
                                                            FamilyEvent.starts_at.between(now(), now() + timedelta(days=1)))):
            await nudge(db, uid, None, "EVENT", f"{e.title} is coming up", e.location, "/events", f"event:{e.id}")
        for e in await db.scalars(select(FamilyEvent).where(
                FamilyEvent.family_network_id.in_(fams), FamilyEvent.kind.in_(["ANNIVERSARY", "WEDDING"]),
                FamilyEvent.starts_at < now() - timedelta(days=300))):
            day = next_occurrence(e.starts_at.astimezone(ZoneInfo(tz)).date(), today)
            if (n := (day - today).days) <= 2:
                await nudge(db, uid, None, "ANNIVERSARY", f"Anniversary {('today', 'tomorrow', 'in two days')[n]}: {e.title}",
                            "", "/events", f"anniv:{e.id}:{day.year}")
        await reconnect.tell_waiting(db, uid)
        for m in await db.scalars(select(Memory).where(
                Memory.owner_user_id == uid, Memory.status == "ACTIVE", Memory.memory_type.in_(DATED),
                Memory.event_date > today, Memory.calendar_answered.is_(False),
                Memory.created_at > now() - timedelta(days=7))):
            await nudge(db, uid, None, "CALENDAR", "April added this to your calendar", m.content, "/events", f"cal:{m.id}")
        for m in await my_plans(db, uid):
            if (n := (m.event_date - today).days) <= 1 and m.created_at < now() - timedelta(hours=12):
                await nudge(db, uid, None, "PLAN", ("Today", "Tomorrow")[max(n, 0)] + (
                    f" at {m.event_time:%-I:%M %p}" if m.event_time else ""), m.content, "/events", f"plan:{m.id}:{n}")
        for m in await db.scalars(select(Memory).where(Memory.owner_user_id == uid, Memory.status == "ACTIVE",
                                                       Memory.follow_up_date <= today)):
            await nudge(db, uid, next(iter(m.related_person_ids), None), "FOLLOW_UP", "Something you may want to ask about",
                        m.content, "/memories", f"follow:{m.id}")
        for post in await db.scalars(select(Post).join(PostAudience, PostAudience.post_id == Post.id).where(
                PostAudience.family_network_id.in_(fams), Post.type == "MILESTONE", Post.deleted_at.is_(None),
                Post.author_id != uid, Post.created_at > now() - timedelta(days=2)).distinct().limit(3)):
            person = await db.scalar(select(Person).where(Person.user_id == post.author_id))
            from .authz import is_blocked
            if person and not await is_blocked(db, uid, post.author_id):
                await nudge(db, uid, person.id, "MILESTONE", f"{person.display_name} shared some news", post.body[:120],
                            f"/posts/{post.id}", f"mile:{post.id}")
        await db.commit()
