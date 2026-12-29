"""April Voice: microphone PCM in, spoken replies out, interruptible at any point.

client -> server: first text frame {token, language}; then binary PCM16 mono 16 kHz; {"type":"interrupt"};
                  {"type":"played","generation":n,"ms":m}; {"type":"end"}
server -> client: JSON state / transcript / reply events; binary = 4-byte little-endian generation id + PCM16 24 kHz
"""
import asyncio
import base64
import contextlib
import json
import logging
import re
import struct
import time
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field

import websockets
from sqlalchemy import select
from websockets.asyncio.client import connect

from ..config import get_settings
from ..db import session
from ..errors import ApiError, conflict
from ..models import AprilMessage, AprilSession, Person, PrivacySettings, SimulationMessage
from ..observability import VOICE_STAGE
from ..security import now
from . import emotion, orchestrator, prompts, provider, reconnect

log = logging.getLogger("elora.voice")
OUT_RATE = 24000
LISTENED_MINUTE = 16_000 * 2 * 60  # bytes of 16-bit sound
TRANSITIONS: dict[str, set[str]] = {
    "IDLE": {"LISTENING", "RECONNECTING", "ENDED"},
    "LISTENING": {"USER_SPEAKING", "THINKING", "RECONNECTING", "ENDED"},
    "USER_SPEAKING": {"THINKING", "LISTENING", "RECONNECTING", "ENDED"},
    "THINKING": {"ASSISTANT_SPEAKING", "USER_SPEAKING", "INTERRUPTED", "LISTENING", "RECONNECTING", "ENDED"},
    "ASSISTANT_SPEAKING": {"LISTENING", "INTERRUPTED", "THINKING", "RECONNECTING", "ENDED"},
    "INTERRUPTED": {"USER_SPEAKING", "LISTENING", "THINKING", "RECONNECTING", "ENDED"},
    "RECONNECTING": {"LISTENING", "ENDED"},
    "ENDED": set(),
}
UNFINISHED = re.compile(r"(,|\b(and|but|because|so|or|the|a|to|if|um|uh|with|that|like)|और|लेकिन|ஆனா|மற்றும்|പക്ഷേ)\s*$", re.I)
WORDS = re.compile(r"\w")
HOLD = 1.2  # seconds a finished turn waits when a new sound begins, in case it is the same person going on
SENTENCE = re.compile(r"(.+?[.!?।…]|.+?\n)(?=\s|$)", re.S)


def turn_delay(text: str) -> float:
    """Seconds to wait for more speech after a final transcript: longer when the sentence sounds unfinished."""
    if UNFINISHED.search(text):
        return 0.9
    return 0.05 if re.search(r"[.!?।]\s*$", text) else 0.25


def next_segments(buffer: str, final: bool = False) -> tuple[list[str], str]:
    """Split complete sentences off a growing reply so speech can start before the reply is finished."""
    out = []
    while m := SENTENCE.match(buffer):
        if len(m[0].strip()) < 12 and not final and len(buffer) == m.end():
            break
        out.append(m[0].strip())
        buffer = buffer[m.end():].lstrip()
    if final and buffer.strip():
        out.append(buffer.strip())
        buffer = ""
    return [s for s in out if s], buffer


def speakable(text: str) -> str:
    return re.sub(r"\s*\[S\d+(?:,\s*S\d+)*\]|[*_#`]", "", text).strip()


@dataclass
class Generation:
    id: int
    text: str = ""  # what she is answering
    task: asyncio.Task | None = None
    spoken: list[tuple[str, int]] = field(default_factory=list)  # (sentence, duration ms)
    played_ms: int = 0
    began: float = 0.0  # when its first sound was sent
    done: bool = False

    def delivered(self) -> str:
        """Only what the user actually heard: whole sentences whose audio had started."""
        out, at = [], 0
        for text, ms in self.spoken:
            if at < self.played_ms:
                out.append(text)
            at += ms
        return " ".join(out)


class AprilTalk:
    """Who is speaking and what they may use. The base is April herself, answering about the family."""

    partner = False  # the rehearsal partner's voice instead of April's
    mode, title = "VOICE", "Voice conversation"
    meta: dict = {}
    card: "orchestrator.Card | None" = None  # the last reminder she suggested, so that it can be corrected
    record: uuid.UUID

    async def open(self, db, me: uuid.UUID) -> uuid.UUID:
        rec = AprilSession(id=uuid.uuid4(), user_id=me, title=self.title, mode=self.mode)
        db.add(rec)
        await db.commit()
        self.record = rec.id
        return rec.id

    async def reply(self, db, me: uuid.UUID, text: str, history: list[dict], extra: str):
        turn = await orchestrator.prepare(db, me, text, history=history, card=self.card)
        if turn.proposal and turn.proposal.action == "CREATE_REMINDER":
            self.card = orchestrator.Card(turn.proposal, now())
        return turn, orchestrator.answer(turn, history, extra=extra, direct=True)

    def say(self, me: uuid.UUID, text: str, language: str, pace: float) -> AsyncIterator[bytes]:
        return provider.speak_stream(text, language, pace=pace, rate=OUT_RATE, partner=self.partner)

    async def save(self, db, role: str, body: str, meta: dict) -> None:
        db.add(AprilMessage(session_id=self.record, role=role, body=body, meta={**meta, **self.meta}))


class ReconnectTalk(AprilTalk):
    mode, title = "RECONNECT", "Talking it through"

    def __init__(self, person_id: uuid.UUID | None):
        self.person_id = person_id

    async def reply(self, db, me, text, history, extra):
        t = await reconnect.prepare(db, me, self.record, text, self.person_id, extra)
        self.meta = {"safety": t.unsafe}
        return None, reconnect.stream(t, direct=True)


class RehearsalTalk(AprilTalk):
    """The practice partner, in a stock voice. Consent for a relative's style is re-checked on every line."""

    def __init__(self, session_id: uuid.UUID):
        self.record, self.partner, self.owner = session_id, True, None

    async def open(self, db, me):
        from ..routers.simulations import _session
        await _session(db, me, self.record, open_only=True)
        return self.record

    def say(self, me, text, language, pace):
        """The partner's own voice, copied, for a rehearsal that began with their yes. It never falls back silently."""
        from ..routers.rehearsal_voice import speak_line
        if self.owner:
            return speak_line(self.owner, me, text, language, codec="linear16", rate=OUT_RATE)
        return super().say(me, text, language, pace)

    async def reply(self, db, me, text, history, extra):
        from ..routers.rehearsal_voice import grant
        from ..routers.simulations import _history, _session, _system
        s = await _session(db, me, self.record, open_only=True)
        self.owner = None
        if s.mode == "VOICE_SIMULATION" and s.person_id:
            owner = await db.scalar(select(Person.user_id).where(Person.id == s.person_id))
            if not owner or not await grant(db, owner, me):
                raise conflict("They're no longer sharing their voice with you. Start a new rehearsal to go on without it.")
            self.owner = owner
        messages = [{"role": "system", "content": await _system(db, me, s, s.reaction_style) + extra},
                    *(await _history(db, s.id))[-16:], {"role": "user", "content": text}]
        return None, provider.chat_stream(messages, direct=True, temperature=0.7)

    async def save(self, db, role, body, meta):
        db.add(SimulationMessage(session_id=self.record, role="USER" if role == "USER" else "SIMULATED", body=body))


class VoiceSession:
    def __init__(self, user_id: uuid.UUID, language: str, send_json: Callable[[dict], Awaitable[None]],
                 send_bytes: Callable[[bytes], Awaitable[None]], talk: AprilTalk | None = None,
                 second: str | None = None):
        # `language` is the one being spoken now. With a second one, each thing said decides which it is.
        self.user_id, self.language, self.heard = user_id, language, language
        self.languages = {language, second or language}
        self.send_json, self.send_bytes = send_json, send_bytes
        self.talk = talk or AprilTalk()
        self.state = "IDLE"
        self.generation = Generation(0)
        self.history: list[dict] = []
        self.pending = ""
        self.turn_task: asyncio.Task | None = None
        self.audio: asyncio.Queue[bytes | None] = asyncio.Queue(maxsize=200)
        self.utterance = bytearray()
        self.speech_end = 0.0
        self.adapt = False
        self.record: uuid.UUID | None = None

    async def to(self, state: str) -> None:
        if state == self.state:
            return
        if state not in TRANSITIONS[self.state]:
            log.warning("voice transition refused", extra={"fields": {"from": self.state, "to": state}})
            return
        self.state = state
        await self.send_json({"type": "state", "state": state})

    async def open(self) -> None:
        async with session() as db:
            p = await db.get(PrivacySettings, self.user_id)
            self.adapt = p.emotion_adaptation
            self.record = await self.talk.open(db, self.user_id)
        await self.send_json({"type": "ready", "session_id": str(self.record), "sample_rate": OUT_RATE})

    # ------------------------------------------------------------ recognition
    async def listen(self) -> None:
        """Keeps a recognition stream open, reconnecting with backoff when the network drops."""
        failures = 0
        while self.state != "ENDED":
            try:
                await self._recognise()
                return
            except ApiError as exc:
                await self._stop(exc)
                return
            except (OSError, websockets.WebSocketException, TimeoutError) as exc:
                failures += 1
                log.warning("stt dropped", extra={"fields": {"error": type(exc).__name__, "attempt": failures}})
                if failures > 4:
                    await self.send_json({"type": "error", "code": "speech_unavailable",
                                          "message": "April can't hear you right now. Please try again shortly."})
                    await self.to("ENDED")
                    return
                await self.to("RECONNECTING")
                await asyncio.sleep(min(0.5 * 2**failures, 5))

    async def _stop(self, exc: ApiError) -> None:
        await self.send_json({"type": "error", "code": exc.code, "message": exc.message})
        await self.to("ENDED")

    async def _recognise(self) -> None:
        st = get_settings()
        await provider.reserve("stt_live")
        either = len(self.languages) > 1
        listen = "auto" if either else "or-IN" if self.language == "od-IN" else self.language  # Odia's code differs here
        url = st.sarvam_base_url.replace("http", "ws", 1) + (
            f"/speech-to-text-realtime/ws?language_code={listen}&model={st.sarvam_stt_model}"
            "&stream_type=balanced&endpointing=vad&encoding=linear16&sample_rate=16000&silence_duration_ms=500")
        async with connect(url, additional_headers={"API-SUBSCRIPTION-KEY": st.sarvam_api_key}, open_timeout=8) as ws:
            await self.to("LISTENING")

            async def pump() -> None:
                sent = 0
                while (frame := await self.audio.get()) is not None:
                    sent += len(frame)
                    if sent >= LISTENED_MINUTE:  # an open line costs money too, so every minute counts as a request
                        sent = 0
                        try:
                            await provider.reserve("stt_live")
                        except ApiError as exc:
                            await self._stop(exc)
                            await ws.close()
                            return
                    await ws.send(json.dumps({"event": "audio_input", "audio": base64.b64encode(frame).decode()}))
                await ws.send(json.dumps({"event": "end"}))

            pumping = asyncio.create_task(pump())
            try:
                async for raw in ws:
                    event = json.loads(raw)
                    if await self.on_speech_event(event):
                        return
                    if either and event.get("event") == "transcript.final":  # otherwise it stays with the first it heard
                        await ws.send(json.dumps({"event": "config.update", "language_code": "auto"}))
                if self.state != "ENDED":
                    raise ConnectionError("recognition stream closed")
            finally:
                pumping.cancel()
                with contextlib.suppress(asyncio.CancelledError, websockets.WebSocketException):
                    await pumping

    async def on_speech_event(self, e: dict) -> bool:
        kind = e.get("event")
        if kind == "vad.speech_start":
            # A sound isn't yet someone speaking: a fan or a cough must not cost April her answer. Words decide (`_words`).
            if self.state not in ("ASSISTANT_SPEAKING", "THINKING"):
                if self.turn_task:
                    self._turn_in(HOLD)
                else:
                    self.utterance.clear()
                await self.to("USER_SPEAKING")
        elif kind == "vad.speech_end":
            self.speech_end = time.perf_counter()
        elif kind == "transcript.partial":
            if WORDS.search(e.get("text", "")):
                await self._words()
            await self.send_json({"type": "partial", "text": f"{self.pending} {e.get('text', '')}".strip()})
        elif kind == "transcript.final" and WORDS.search(e.get("text", "")):
            await self._words()
            VOICE_STAGE.labels("stt_final").observe(max(time.perf_counter() - self.speech_end, 0) if self.speech_end else 0)
            self.pending = f"{self.pending} {e['text']}".strip()
            said = "od-IN" if e.get("language") == "or-IN" else e.get("language")
            if said in self.languages:  # anything else is taken for a mishearing of the two
                self.heard = said
            self._turn_in(turn_delay(self.pending))
        elif kind == "transcript.final" and self.pending:  # nothing after all, so what came before is the whole question
            self._turn_in(turn_delay(self.pending))
        elif kind == "error":
            if e.get("is_fatal"):
                raise ConnectionError("recognition error")
        return kind == "session.end"

    async def _words(self) -> None:
        """Someone is really speaking: April stops, and a turn that was about to end waits for the rest."""
        if self.state in ("ASSISTANT_SPEAKING", "THINKING"):
            await self.interrupt(carry=True)
            await self.to("USER_SPEAKING")
        if self.turn_task:
            self.turn_task.cancel()
            self.turn_task = None

    def _turn_in(self, seconds: float) -> None:
        if self.turn_task:
            self.turn_task.cancel()
        self.turn_task = asyncio.create_task(self._end_of_turn(seconds))

    async def _end_of_turn(self, seconds: float) -> None:
        await asyncio.sleep(seconds)
        text, self.pending, self.language = self.pending, "", self.heard
        self.turn_task = None  # from here only `interrupt` may stop it, which keeps the question
        VOICE_STAGE.labels("turn_detection").observe(max(time.perf_counter() - self.speech_end, 0) if self.speech_end else 0)
        await self.send_json({"type": "final", "text": text})
        await self.respond(text)

    # ------------------------------------------------------------ replying
    async def interrupt(self, carry: bool = False) -> None:
        """Barge-in: silence the client first, then cancel the model and the synthesiser. With `carry`, a question she
        hadn't begun to answer is kept and joined to what is being said now."""
        started = time.perf_counter()
        gen = self.generation
        if not gen.task or gen.done:
            return
        await self.send_json({"type": "stop_audio", "generation": gen.id})
        gen.task.cancel()
        await asyncio.gather(gen.task, return_exceptions=True)
        if carry and not gen.began:
            self.pending = f"{gen.text} {self.pending}".strip()
            gen.done = True
        else:
            await self._remember(gen, interrupted=True)
        await self.to("INTERRUPTED")
        VOICE_STAGE.labels("interrupt").observe(time.perf_counter() - started)

    async def respond(self, text: str) -> None:
        if self.generation.task and not self.generation.done:
            await self.interrupt(carry=True)
            text, self.pending = f"{self.pending} {text}".strip(), ""
        if self.state == "ENDED":
            return
        gen = self.generation = Generation(self.generation.id + 1, text)
        audio = bytes(self.utterance)
        self.utterance.clear()
        await self.to("THINKING")
        gen.task = asyncio.create_task(self._generate(gen, text, audio))

    async def _generate(self, gen: Generation, text: str, audio: bytes) -> None:
        t0 = self.speech_end or time.perf_counter()
        try:
            await provider.spend(self.user_id)
            extra, pace = emotion.style(emotion.read(audio, text)) if self.adapt else ("", 1.0)
            if len(self.languages) > 1:
                spoken = provider.SPOKEN[self.language]
                extra += f"\nThe user is speaking {spoken} now, so reply in {spoken}, whatever language came before." \
                    + prompts.everyday(self.language)
            r0 = time.perf_counter()
            async with session() as db:
                turn, stream = await self.talk.reply(db, self.user_id, text, list(self.history), prompts.VOICE + extra)
                await db.commit()
            VOICE_STAGE.labels("retrieval").observe(time.perf_counter() - r0)
            if turn and turn.proposal:
                await self.send_json({"type": "proposal", "proposal": turn.proposal.model_dump(mode="json")})
            segments: asyncio.Queue[str | None] = asyncio.Queue()
            speaking = asyncio.create_task(self._speak(gen, segments, pace, t0))
            try:
                buffer, full, first = "", "", True
                l0 = time.perf_counter()
                async for delta in stream:
                    if first:
                        VOICE_STAGE.labels("llm_first_token").observe(time.perf_counter() - l0)
                        first = False
                    buffer, full = buffer + delta, full + delta
                    await self.send_json({"type": "reply", "generation": gen.id, "delta": delta})
                    ready, buffer = next_segments(buffer)
                    for s in ready:
                        await segments.put(s)
                for s in next_segments(buffer, final=True)[0]:
                    await segments.put(s)
                await segments.put(None)
                await speaking
            finally:
                speaking.cancel()
                await asyncio.gather(speaking, return_exceptions=True)
            sources = orchestrator.cite(turn, full)[1] if turn else []
            await self.send_json({"type": "reply_done", "generation": gen.id, "sources": sources})
            await self._heard_out(gen)
            gen.done = True
            await self._remember(gen, interrupted=False)
            if gen is self.generation:
                await self.to("LISTENING")
        except ApiError as exc:
            await self._remember(gen, interrupted=True)
            await self.send_json({"type": "error", "code": exc.code, "message": exc.message})
            await self.to("LISTENING")
        except Exception:  # without this she would stay on "Thinking" for good
            gen.done = True
            if self.state == "ENDED":
                return
            log.exception("april voice failed")
            with contextlib.suppress(Exception):  # the app may have gone
                await self._remember(gen, interrupted=True)
                await self.send_json({"type": "error", "code": "internal_error",
                                      "message": "April stopped unexpectedly. Please try again."})
                await self.to("LISTENING")

    async def _speak(self, gen: Generation, segments: asyncio.Queue, pace: float, t0: float) -> None:
        first = True
        while (sentence := await segments.get()) is not None:
            clean = speakable(sentence)
            if not clean:
                continue
            size = 0
            gen.spoken.append((clean, 0))
            tail = b""
            async for chunk in self.talk.say(self.user_id, clean, self.language, pace):
                if gen is not self.generation:
                    return
                if first:
                    VOICE_STAGE.labels("end_to_end").observe(time.perf_counter() - t0)
                    first = False
                    gen.began = time.perf_counter()
                    await self.to("ASSISTANT_SPEAKING")
                chunk = tail + chunk
                cut = len(chunk) // 2 * 2
                tail = chunk[cut:]
                size += cut
                gen.spoken[-1] = (clean, size * 1000 // (2 * OUT_RATE))
                await self.send_bytes(struct.pack("<I", gen.id) + chunk[:cut])

    async def _heard_out(self, gen: Generation) -> None:
        """Speech is made faster than it plays, so April's turn lasts until it has been heard. Until then the user
        can still talk over her. Clients report how far they've played; without reports the clock decides."""
        total = sum(ms for _, ms in gen.spoken)
        last, still = gen.played_ms, time.perf_counter()
        while total and (at := time.perf_counter()) < gen.began + total / 1000 + (3 if gen.played_ms else 0.3):
            if gen.played_ms != last:
                last, still = gen.played_ms, at
            if last >= total - 200 and at - still > 0.35:  # pauses between sentences count as played, so wait for rest
                return
            await asyncio.sleep(0.05)

    async def _remember(self, gen: Generation, interrupted: bool) -> None:
        gen.done = True
        self.history.append({"role": "user", "content": gen.text})
        await self._save("USER", gen.text)
        heard = gen.delivered() if interrupted else " ".join(t for t, _ in gen.spoken)
        if heard:
            self.history.append({"role": "assistant", "content": heard + (" —" if interrupted else "")})
            self.history = self.history[-12:]
            await self._save("ASSISTANT", heard, {"interrupted": interrupted})

    async def _save(self, role: str, body: str, meta: dict | None = None) -> None:
        async with session() as db:
            await self.talk.save(db, role, body, meta or {})
            await db.commit()

    # ------------------------------------------------------------ client input
    async def feed(self, pcm: bytes) -> None:
        if len(pcm) > 16_000 or len(pcm) % 2:
            raise ValueError("bad audio frame")
        if self.state == "USER_SPEAKING" and self.adapt and len(self.utterance) < 16_000 * 2 * 20:
            self.utterance += pcm
        if self.audio.full():  # while reconnecting keep only recent audio
            self.audio.get_nowait()
        self.audio.put_nowait(pcm)

    async def on_client(self, msg: dict) -> None:
        kind = msg.get("type")
        if kind == "interrupt":
            await self.interrupt()
            await self.to("LISTENING")
        elif kind == "played" and msg.get("generation") == self.generation.id:
            self.generation.played_ms = max(self.generation.played_ms, int(msg["ms"]))
        elif kind == "text" and str(msg.get("text", "")).strip():
            self.speech_end = time.perf_counter()
            await self.respond(str(msg["text"])[:1000])

    async def close(self) -> None:
        self.state = "ENDED"
        for t in (self.turn_task, self.generation.task):
            if t:
                t.cancel()
        await asyncio.gather(*[t for t in (self.turn_task, self.generation.task) if t], return_exceptions=True)
        if self.generation.task and not self.generation.done:
            await self._remember(self.generation, interrupted=True)
