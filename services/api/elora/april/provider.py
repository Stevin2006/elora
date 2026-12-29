"""Sarvam AI adapter. Endpoints and fields follow docs.sarvam.ai as read on 2026-12-26 (docs/APRIL_ARCHITECTURE.md)."""
import asyncio
import base64
import html
import json
import logging
import re
import time
import unicodedata
import uuid
from collections.abc import AsyncIterator
from datetime import date, datetime, timedelta
from datetime import time as clock
from zoneinfo import ZoneInfo

import httpx

from ..config import get_settings
from ..errors import ApiError, unavailable
from ..infra import DEMO, redis_client
from ..observability import AI_CALLS, AI_LATENCY, AI_TOKENS

log = logging.getLogger("elora.ai")
TIMEOUT = httpx.Timeout(45, connect=5)
# sarvam-105b thinks before it answers, and those tokens count towards max_tokens. Without room for them the
# answer comes back empty. Callers give the length of the answer; this is added on top.
THINKING_ROOM = 2500
# Only "none" stops the thinking. Sarvam's documentation says null, but measured on 2026-12-29 null thinks as usual.
NO_THINKING = "none"


def require() -> None:
    _headers()


def enabled() -> bool:
    return get_settings().ai_enabled


async def spend(user_id: uuid.UUID | None, what: str = "ai") -> None:
    """Per-user daily request budget. Chat translation has its own, so a busy chat can't use up April."""
    if user_id is None:
        return
    key = f"{what}:{user_id}:{date.today()}"
    r = redis_client()
    n = await r.incr(key)
    if n == 1:
        await r.expire(key, 90_000)
    st = get_settings()
    if n > (st.ai_daily_request_limit if what == "ai" else st.translation_daily_limit):
        raise ApiError(429, "ai_budget_reached", "April has reached today's limit for your account. Try again tomorrow.")


INDIA = ZoneInfo("Asia/Kolkata")
SERVER_LIMIT = "server_ai_limit"


def next_day() -> datetime:
    """When today's limit for the whole server ends."""
    return datetime.combine(datetime.now(INDIA).date() + timedelta(days=1), clock(), INDIA)


async def _count(who: str) -> int:
    key, r = f"ai-{who}:{datetime.now(INDIA).date()}", redis_client()
    n = await r.incr(key)
    if n == 1:
        await r.expire(key, 100_000)
    return n


async def reserve(op: str) -> None:
    """Counts one request to Sarvam before it is sent, for everyone together. This is what keeps a public link from
    running up a bill, so every paid request must come through here, background jobs included."""
    st = get_settings()
    if DEMO.get() and await _count("demo") > st.demo_daily_ai_limit:
        AI_CALLS.labels(op, "demo_limit").inc()
        raise ApiError(429, SERVER_LIMIT, "April has reached today's limit for the demo. She's back tomorrow. "
                                          "You can still look around, or create your own account.")
    limit = st.server_daily_ai_limit
    if not limit:
        return
    if (n := await _count("server")) > limit:
        if n == limit + 1:
            log.warning("server's daily AI limit reached", extra={"fields": {"limit": limit}})
        AI_CALLS.labels(op, "server_limit").inc()
        raise ApiError(429, SERVER_LIMIT, "April and translations have reached today's limit for everyone on Elora. "
                                          "They're back tomorrow. Chats and calls still work.")


def _headers(key: str | None = None) -> dict:
    k = key or get_settings().sarvam_api_key
    if not k:
        raise unavailable("April's AI provider isn't configured on this server", "ai_not_configured")
    return {"api-subscription-key": k}


def _client(key: str | None = None) -> httpx.AsyncClient:
    return httpx.AsyncClient(base_url=get_settings().sarvam_base_url, headers=_headers(key), timeout=TIMEOUT)


def _check(op: str, r: httpx.Response) -> None:
    if r.is_success:
        AI_CALLS.labels(op, "ok").inc()
        return
    AI_CALLS.labels(op, str(r.status_code)).inc()
    log.warning("provider error", extra={"fields": {"op": op, "status": r.status_code}})
    if r.status_code == 402:
        raise unavailable("April's AI credits have run out", "ai_credits_exhausted")
    if r.status_code == 429:
        raise unavailable("April is busy right now. Try again in a moment.", "ai_rate_limited")
    if r.status_code in (401, 403):
        raise unavailable("April's AI provider rejected this server's key", "ai_key_rejected")
    raise unavailable("April couldn't reach its AI provider", "ai_failed")


def _no_answer(op: str) -> ApiError:
    AI_CALLS.labels(op, "empty").inc()
    return unavailable("April couldn't find the words that time. Please ask again.", "ai_empty")


async def _send(op: str, client: httpx.AsyncClient, method: str, url: str, **kw) -> httpx.Response:
    if op != "clone_delete":  # taking back a voice must always work
        await reserve(op)
    start = time.perf_counter()
    try:
        r = await client.request(method, url, **kw)
    except httpx.HTTPError as exc:
        AI_CALLS.labels(op, "network").inc()
        raise unavailable("April couldn't reach its AI provider", "ai_failed") from exc
    AI_LATENCY.labels(op).observe(time.perf_counter() - start)
    _check(op, r)
    return r


# ---------------------------------------------------------------- language model
def _thinking(max_tokens: int, direct: bool) -> dict:
    return {"max_tokens": max_tokens, "reasoning_effort": NO_THINKING} if direct else \
        {"max_tokens": max_tokens + THINKING_ROOM, "reasoning_effort": "low"}


async def chat(messages: list[dict], *, schema: dict | None = None, max_tokens: int = 1200,
               temperature: float = 0.3, direct: bool = False) -> str:
    """`direct` answers without thinking first: quicker, and it can't use up its room before saying anything."""
    st = get_settings()
    body: dict = {"model": st.sarvam_llm_model, "messages": messages, "temperature": temperature, **_thinking(max_tokens, direct)}
    if schema:
        body["response_format"] = {"type": "json_schema", "json_schema": {"name": "result", "schema": schema,
                                                                          "strict": True}}
    async with _client() as c:
        data = (await _send("chat", c, "POST", "/v2/chat/completions", json=body)).json()
    usage = data.get("usage") or {}
    for kind in ("prompt_tokens", "completion_tokens"):
        AI_TOKENS.labels(kind).inc(usage.get(kind) or 0)
    text = data["choices"][0]["message"].get("content") or ""
    if not text.strip():
        if not direct:  # it thought until the room ran out
            return await chat(messages, schema=schema, max_tokens=max_tokens, temperature=temperature, direct=True)
        raise _no_answer("chat")
    return text


async def chat_json(messages: list[dict], schema: dict, **kw) -> dict:
    raw = await chat(messages, schema=schema, **kw)
    try:
        return json.loads(raw)
    except ValueError as exc:
        raise unavailable("April returned something unreadable. Please try again.", "ai_bad_output") from exc


async def chat_stream(messages: list[dict], *, direct: bool = False, max_tokens: int = 900,
                      temperature: float = 0.4, again: bool = False) -> AsyncIterator[str]:
    """`direct` begins to answer at once. An answer that comes back empty is asked for once more, without thinking."""
    body: dict = {"model": get_settings().sarvam_llm_model, "messages": messages, "temperature": temperature,
                  "stream": True, "stream_options": {"include_usage": True}, **_thinking(max_tokens, direct)}
    await reserve("chat_stream")
    start, first = time.perf_counter(), True
    try:
        async with _client() as c, c.stream("POST", "/v2/chat/completions", json=body) as r:
            if not r.is_success:
                await r.aread()
            _check("chat_stream", r)
            async for line in r.aiter_lines():
                if not line.startswith("data:"):
                    continue
                payload = line[5:].strip()
                if payload == "[DONE]":
                    break
                chunk = json.loads(payload)
                if usage := chunk.get("usage"):
                    for kind in ("prompt_tokens", "completion_tokens"):
                        AI_TOKENS.labels(kind).inc(usage.get(kind) or 0)
                for choice in chunk.get("choices") or []:
                    if text := (choice.get("delta") or {}).get("content"):
                        if first:
                            AI_LATENCY.labels("first_token").observe(time.perf_counter() - start)
                            first = False
                        yield text
        if first and not again:  # it thought until the room ran out
            async for text in chat_stream(messages, direct=True, max_tokens=max_tokens, temperature=temperature, again=True):
                yield text
        elif first:
            raise _no_answer("chat_stream")
    except httpx.HTTPError as exc:
        AI_CALLS.labels("chat_stream", "network").inc()
        raise unavailable("April lost its connection mid-answer. Please try again.", "ai_failed") from exc


async def embed(texts: list[str], *, query: bool = False) -> list[list[float]]:
    st = get_settings()
    prefix = "task: search result | query: " if query else "title: none | text: "
    async with _client() as c:
        data = (await _send("embed", c, "POST", "/v2/embeddings", json={
            "model": st.sarvam_embedding_model, "input": [prefix + t[:12_000] for t in texts]})).json()
    vectors = [d["embedding"] for d in sorted(data["data"], key=lambda d: d["index"])]
    if any(len(v) != st.embedding_dimension for v in vectors):
        raise unavailable("Embedding size doesn't match EMBEDDING_DIMENSION", "embedding_dimension_mismatch")
    return vectors


# ---------------------------------------------------------------- speech
async def transcribe(audio: bytes, content_type: str, language: str = "unknown") -> tuple[str, str | None]:
    """One clip of at most 30 seconds, the REST limit. Longer audio is split by jobs.transcribe_long."""
    async with _client() as c:
        data = (await _send("stt", c, "POST", "/speech-to-text", files={"file": ("audio", audio, content_type)}, data={
            "model": get_settings().sarvam_stt_model, "mode": "transcribe", "language_code": language})).json()
    return data.get("transcript") or "", data.get("language_code")


# A voice made for each language, from Sarvam's list: April's, then the rehearsal partner's, who must never sound like
# her. The language is the middle part of a Bulbul v4 name; Shubh is the man's voice Sarvam ranks first for friendly English. Punjabi has no conversational woman's voice there, so April
# keeps the Bulbul v3 one Sarvam recommends for it.
VOICES = {"en-IN": ("aparna_en_companion", "shubh_hi_customer"), "hi-IN": ("aparna_hi_customer", "shubh_hi_customer"),
          "ta-IN": ("nila_ta_customer", "arun_ta_customer"), "te-IN": ("sravani_te_companion", "charan_te_companion"),
          "kn-IN": ("chaitra_kn_conversation", "chetan_kn_conversation"),
          "ml-IN": ("anagha_ml_companion", "midhun_ml_companion"),
          "mr-IN": ("ishita_mr_conversational", "nilesh_mr_conversation"),
          "gu-IN": ("pooja_gu_conversational", "bhavik_gu_conversation"),
          "bn-IN": ("roopa_bn_conversational", "arnab_bn_conversation"), "pa-IN": ("roopa", "anand_pa_conversation"),
          "od-IN": ("rashmita_or_companion", "niranjan_or_companion")}


async def speak_stream(text: str, language: str, *, pace: float = 1.0, codec: str = "linear16",
                       rate: int = 24000, partner: bool = False) -> AsyncIterator[bytes]:
    speaker = VOICES[language][partner]
    body = {"text": text[:3500], "language_code": language, "speaker": speaker, "pace": pace,
            "model": "bulbul:v4-flash" if "_" in speaker else "bulbul:v3", "enable_preprocessing": True, "output_audio_codec": codec, "speech_sample_rate": rate}
    await reserve("tts")
    start, first = time.perf_counter(), True
    try:
        async with _client() as c, c.stream("POST", "/text-to-speech/stream", json=body) as r:
            if not r.is_success:
                await r.aread()
            _check("tts", r)
            async for chunk in r.aiter_bytes():
                if first:
                    AI_LATENCY.labels("first_audio").observe(time.perf_counter() - start)
                    first = False
                yield chunk
    except httpx.HTTPError as exc:
        raise unavailable("April's voice is unavailable right now", "ai_failed") from exc


async def translate(text: str, source: str, target: str) -> str:
    out = []
    async with _client() as c:
        for part in split_text(text, 1900):
            data = (await _send("translate", c, "POST", "/translate", json={
                "input": part, "source_language_code": source, "target_language_code": target,
                "model": "sarvam-translate:v1", "mode": "formal"})).json()
            out.append(data["translated_text"])
    return "\n".join(out)


# The languages Sarvam can hear, translate, speak and speak in a copied voice.
SPOKEN = {"en-IN": "English", "hi-IN": "Hindi", "ta-IN": "Tamil", "te-IN": "Telugu", "kn-IN": "Kannada",
          "ml-IN": "Malayalam", "mr-IN": "Marathi", "gu-IN": "Gujarati", "bn-IN": "Bengali", "pa-IN": "Punjabi",
          "od-IN": "Odia"}
_SCRIPTS = ((0x0900, "hi-IN"), (0x0980, "bn-IN"), (0x0A00, "pa-IN"), (0x0A80, "gu-IN"), (0x0B00, "od-IN"),
            (0x0B80, "ta-IN"), (0x0C00, "te-IN"), (0x0C80, "kn-IN"), (0x0D00, "ml-IN"))


_ROWS = {0x16: 0x15, 0x17: 0x15, 0x18: 0x15, 0x1b: 0x1a, 0x1d: 0x1c, 0x20: 0x1f, 0x21: 0x1f, 0x22: 0x1f,
         0x25: 0x24, 0x26: 0x24, 0x27: 0x24, 0x2b: 0x2a, 0x2c: 0x2a, 0x2d: 0x2a}


def one_script(text: str) -> str:
    """The model now and then slips letters of a neighbouring script into a word, as in "ரাজু" with a Bengali middle. India's
    scripts are laid out alike in Unicode, so such a letter has its twin at the same place of the word's own block."""
    def fix(m: re.Match) -> str:
        word, blocks = m[0], [(ord(ch) - 0x900) // 0x80 for ch in m[0]]
        if len(set(blocks)) < 2:
            return word
        own = blocks[0]
        out = [ch if b == own else chr(ord(ch) + (own - b) * 0x80) for ch, b in zip(word, blocks, strict=True)]
        # Tamil writes ka, kha, ga and gha with one letter, so three of them have no twin there.
        out = [ch if unicodedata.name(ch, "") else chr(ord(ch) - ord(ch) % 0x80 + _ROWS.get(ord(ch) % 0x80, ord(ch) % 0x80)) for ch in out]
        return "".join(new if unicodedata.name(new, "") else ch for new, ch in zip(out, word, strict=True))
    text = re.sub(r"(?<=[\u0b80-\u0bff])gh?(?=[\u0b80-\u0bff])", "க", text)  # "ராghவன்"
    return re.sub(r"[\u0900-\u0963\u0966-\u0d7f]+", fix, text)


def written_in(text: str) -> str | None:
    """The language an Indian script points to, "latin" for English letters, or None without any letters."""
    seen: dict[str, int] = {}
    for ch in text:
        lang = next((code for start, code in _SCRIPTS if start <= ord(ch) < start + 0x80), None) \
            or ("latin" if ch.isascii() and ch.isalpha() else None)
        if lang:
            seen[lang] = seen.get(lang, 0) + 1
    indian = {k: n for k, n in seen.items() if k != "latin"}
    if indian and sum(indian.values()) * 3 >= seen.get("latin", 0):  # "doctor" inside a Tamil line is still Tamil
        return max(indian, key=indian.get)
    return "latin" if seen else None


def read_in(text: str, expected: str) -> str:
    """The voice to read a whole reply in: people may ask April in another language than the one they chose."""
    script = written_in(text)
    if script in (None, "latin"):
        return "en-IN" if script else expected
    return expected if (script, expected) == ("hi-IN", "mr-IN") else script  # Hindi and Marathi share their letters


async def detect(text: str) -> str | None:
    async with _client() as c:
        return (await _send("detect", c, "POST", "/text-lid", json={"input": text[:1000]})).json().get("language_code")


async def translate_chat(text: str, target: str, source: str | None = None) -> tuple[str, str] | None:
    """(translation, language it was in), or None when it needs none. People often type Indian languages in English
    letters. Mayura recognises that; Sarvam Translate is more exact for everything else, English included."""
    script = written_in(text)
    if script is None:
        return None
    if script != "latin":
        if script in ("hi-IN", "bn-IN") and not source:  # shared with Marathi and Assamese
            source = await detect(text) or script
        source = source or script
        if source == target:
            return None
        out = await translate(text, source, target)
    else:
        if source == target:
            return None
        if source == "en-IN":  # speech recognition already told us
            return (await translate(text, source, target)).strip(), source
        parts, source = [], None
        async with _client() as c:
            for part in split_text(text, 950):
                data = (await _send("translate", c, "POST", "/translate", json={
                    "input": part, "source_language_code": "auto", "target_language_code": target, "model": "mayura:v1",
                    "mode": "modern-colloquial"})).json()
                parts.append(data["translated_text"])
                source = source or data["source_language_code"]
        out = "\n".join(parts)
        if source == target:
            return None
        if source == "en-IN":
            out = await translate(text, source, target)
    return None if out.strip().casefold() == text.strip().casefold() else (out.strip(), source)


def split_text(text: str, limit: int) -> list[str]:
    parts, cur = [], ""
    for para in text.splitlines():
        while len(para) > limit:
            cut = max(para.rfind(x, 0, limit) for x in (". ", "। ", "? ", "! ", " "))
            cut = cut + 1 if cut > 0 else limit
            parts.append((cur + "\n" + para[:cut]).strip() if cur else para[:cut])
            cur, para = "", para[cut:].lstrip()
        if len(cur) + len(para) + 1 > limit:
            parts.append(cur)
            cur = para
        else:
            cur = f"{cur}\n{para}" if cur else para
    if cur.strip():
        parts.append(cur)
    return [p for p in parts if p.strip()]


# ---------------------------------------------------------------- decisions
async def decide(state: str, question: str, options: dict[str, str]) -> dict[str, float]:
    """Sarvam Prism: how likely each option is. It writes nothing, so there is no text to misread."""
    async with _client() as c:
        data = (await _send("decide", c, "POST", "/v2/systemone", json={"model": "sarvam-prism", "state": state, "questions": {
            "q": {"type": "choice", "instructions": question, "criteria": options}}})).json()
    return data["answers"]["q"]["probabilities"]


# ---------------------------------------------------------------- pages of handwriting or print
PAGES_WAIT = 150  # seconds. One page takes a few
PICTURES = ("image", "photo", "chart", "diagram", "signature")  # their text describes the picture; nobody wrote it


def _plain(block: str) -> str:
    """Tables come back as HTML; a story is plain text, one row to a line."""
    if "<t" not in block:
        return block.strip()
    block = re.sub(r"</t[dh]>\s*<t[dh][^>]*>", " - ", block)
    lines = re.sub(r"<[^>]+>", "", re.sub(r"</tr>", "\n", block)).splitlines()
    return html.unescape("\n".join(x.strip(" -") for x in lines if x.strip(" -")))


async def read_pages(pages: list[bytes], language: str) -> str:
    """Document AI: the words on photographed pages (JPEG), in order. Raises ValueError if it can't read them."""
    for _ in pages[1:]:  # it is paid by the page, and _send counts one
        await reserve("read_page")
    async with _client() as c:
        job = (await _send("read_page", c, "POST", "/doc-ai/v1/job/parse", files=[
            ("file", (f"{i:03}.jpg", p, "image/jpeg")) for i, p in enumerate(pages)],
            data={"language": language, "content_type": "mixed", "output_format": "md"})).json()["job_id"]

        async def ask(what: str) -> dict:  # free, so not counted
            try:
                r = await c.get(f"/doc-ai/v1/job/{job}/{what}")
            except httpx.HTTPError as exc:
                raise unavailable("April couldn't reach its AI provider", "ai_failed") from exc
            _check("read_status", r)
            return r.json()

        end = time.monotonic() + PAGES_WAIT
        while (state := (await ask("status"))["status"]) not in ("completed", "partially_completed"):
            if state in ("failed", "rejected"):
                raise ValueError("unreadable pages")
            if time.monotonic() > end:
                raise unavailable("Reading the pages took too long", "ai_failed")
            await asyncio.sleep(2)
        docs = (await ask("results"))["documents"]
    text = [_plain(b["text"]) for d in sorted(docs, key=lambda d: d["filename"])
            for p in sorted(d.get("pages") or [], key=lambda p: p["page_num"])
            for b in sorted(p["blocks"], key=lambda b: b["reading_order"])
            if b.get("text") and not b["layout_tag"].startswith(PICTURES)]
    if not any(text):
        raise ValueError("no words on the pages")
    return "\n\n".join(t for t in text if t)


# ---------------------------------------------------------------- voice cloning (provider-independent interface)
class VoiceCloner:
    """Implementations: SarvamCloner. Selected by VOICE_CLONING_PROVIDER; "disabled" yields None."""

    async def create(self, audio: bytes, content_type: str, language: str) -> str: ...
    async def speak(self, voice_id: str, text: str, language: str) -> bytes: ...
    async def speak_like(self, sample: bytes, text: str, language: str) -> bytes: ...  # saves no voice
    def stream_like(self, sample: bytes, text: str, language: str, *, codec: str, rate: int) -> AsyncIterator[bytes]: ...
    async def delete(self, voice_id: str) -> None: ...


class SarvamCloner(VoiceCloner):
    def _c(self):
        return _client(get_settings().voice_cloning_api_key or None)

    async def create(self, audio, content_type, language):
        async with self._c() as c:
            data = (await _send("clone_create", c, "POST", "/voices/create",
                                files={"file": ("sample", audio, content_type)},
                                data={"name": f"elora-{uuid.uuid4().hex[:12]}", "language": language})).json()
        return data["data"]["voice_id"]

    async def speak(self, voice_id, text, language):
        async with self._c() as c:
            r = await _send("clone_speak", c, "POST", "/voices/clone", files={
                "voice_id": (None, voice_id), "text": (None, text[:1000]), "language_code": (None, language),
                "output_audio_codec": (None, "mp3")})
        return base64.b64decode(r.json()["audio_b64"])

    async def speak_like(self, sample, text, language):
        async with self._c() as c:
            r = await _send("clone_once", c, "POST", "/voices/clone", files={
                "ref_audio": ("sample.wav", sample, "audio/wav"), "text": (None, text[:1000]),
                "language_code": (None, language), "output_audio_codec": (None, "mp3")})
        return base64.b64decode(r.json()["audio_b64"])

    async def stream_like(self, sample, text, language, *, codec, rate):
        """As speak_like, but sound arrives while the rest is still being made."""
        await reserve("clone_stream")
        try:
            async with self._c() as c, c.stream("POST", "/voices/clone/stream", files={
                    "ref_audio": ("sample.wav", sample, "audio/wav"), "text": (None, text[:1000]),
                    "language_code": (None, language), "output_audio_codec": (None, codec),
                    "speech_sample_rate": (None, str(rate))}) as r:
                if not r.is_success:
                    await r.aread()
                _check("clone_stream", r)
                async for chunk in r.aiter_bytes():
                    yield chunk
        except httpx.HTTPError as exc:
            AI_CALLS.labels("clone_stream", "network").inc()
            raise unavailable("The AI copy of their voice is unavailable right now", "ai_failed") from exc

    async def delete(self, voice_id):
        async with self._c() as c:
            await _send("clone_delete", c, "DELETE", f"/voices/delete/{voice_id}")


def cloner() -> VoiceCloner | None:
    return SarvamCloner() if get_settings().voice_cloning_provider == "sarvam" else None
