"""Local stand-in for the Sarvam API, following the request and response shapes in its public docs.

It exists for automated tests only and is never selected by application configuration: a test points
SARVAM_BASE_URL at it. It checks auth and required fields so that a wrong request fails here too.
"""
import asyncio
import base64
import hashlib
import json
import math
import re

import numpy as np
from fastapi import FastAPI, Header, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, StreamingResponse

KEY = "stub-key"
app = FastAPI()


class State:
    def reset(self):
        self.chats: list[dict] = []
        self.replies: list = []  # words, or a function of the request that returns them
        self.json_replies: list[dict] = []
        self.transcripts: list[str] | dict[int, str] = []
        self.spoken: list[str] = []
        self.deleted_voices: list[str] = []
        self.clones: list[dict] = []
        self.fail_chat = 0
        self.token_delay = 0.0
        self.heard_language = "en-IN"
        self.translated: list[dict] = []
        self.fail_clone = 0
        self.drop_next_stt = False
        self.stt_connections = 0
        self.spoken_in: list[str] = []
        self.voices: list[str] = []
        self.calm: float | None = 0.1  # what Prism thinks of a chat; None when it is down
        self.decided: list[dict] = []
        self.pages: list[str] = []  # the words on each photographed page
        self.read: list[dict] = []
        self.page_job = "completed"
        self.plans: list[dict] = []
        self.planned: list[dict] = []
        self.stt_languages: list[str] = []  # as asked for, on connecting and after
        self.live_language = "en-IN"  # what the live line hears when it has to work it out


state = State()
state.reset()


@app.middleware("http")
async def auth(request: Request, call_next):
    if request.headers.get("api-subscription-key") != KEY:
        return JSONResponse({"error": {"message": "bad key", "code": "invalid_api_key_error"}}, 403)
    return await call_next(request)


def embed(text: str) -> list[float]:
    v = np.zeros(768)
    for w in re.findall(r"[^\W_]+", text.casefold()):
        v[int(hashlib.md5(w.encode()).hexdigest(), 16) % 768] += 1
    n = math.sqrt(float((v * v).sum())) or 1
    return (v / n).tolist()


@app.post("/v2/embeddings")
async def embeddings(body: dict):
    assert body["model"] == "embeddinggemma-2"
    assert all(t.startswith(("title: none | text: ", "task: search result | query: ")) for t in body["input"])
    return {"data": [{"index": i, "embedding": embed(t.split(": ", 2)[-1])} for i, t in enumerate(body["input"])]}


@app.post("/v2/chat/completions")
async def chat(body: dict):
    assert body["model"] == "sarvam-105b" and body["reasoning_effort"] in ("low", "none")  # null doesn't stop the thinking
    if "look_for" in json.dumps(body.get("response_format", {})):  # April working out what is wanted
        state.planned.append(body)
        # Unless a test says what was understood, nothing usable comes back and April falls back to her fixed rules.
        plan = {"want": "FIND", "who": "", "person": 0, "look_for": "", "text": "", "when": "", **state.plans.pop(0)} \
            if state.plans else {}
        return {"choices": [{"index": 0, "message": {"content": json.dumps(plan)}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 10, "completion_tokens": 5}}
    state.chats.append(body)
    if state.fail_chat:
        return JSONResponse({"error": {"message": "x"}}, state.fail_chat)
    if "response_format" in body:
        text = json.dumps(state.json_replies.pop(0))
    else:
        text = state.replies.pop(0) if state.replies else "Here is what I found. [S1] [S99]"
        text = text(body) if callable(text) else text
    if body["reasoning_effort"] != "none" and body["max_tokens"] < 2500:
        text = ""  # as the real one does: thinking uses up a small budget and nothing is left for the answer
    if not body.get("stream"):
        return {"choices": [{"index": 0, "message": {"content": text}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 10, "completion_tokens": 5}}

    async def sse():
        for piece in re.findall(r"\S+\s*", text):
            await asyncio.sleep(state.token_delay)
            yield f"data: {json.dumps({'choices': [{'index': 0, 'delta': {'content': piece}}]})}\n\n"
        yield f"data: {json.dumps({'choices': [], 'usage': {'prompt_tokens': 10, 'completion_tokens': 5}})}\n\n"
        yield "data: [DONE]\n\n"
    return StreamingResponse(sse(), media_type="text/event-stream")


@app.post("/speech-to-text")
async def stt(request: Request):
    form = await request.form()
    assert form["file"].size and form["model"] == "saaras:v4"
    # A dict maps clip length in seconds to its words, so the order in which jobs run doesn't matter.
    said = state.transcripts
    text = said[round(form["file"].size / 32_000)] if isinstance(said, dict) else said.pop(0) if said else ""
    return {"request_id": "r", "transcript": text or "hello from the stub",
            "language_code": state.heard_language}


@app.post("/text-to-speech/stream")
async def tts(body: dict):
    assert body["text"] and body["language_code"] and body["output_audio_codec"] in ("linear16", "mp3")
    who = body["speaker"].split("_")  # Bulbul v4 names say their language; each model refuses the other's names
    assert body["model"] == ("bulbul:v4-flash" if len(who) == 3 else "bulbul:v3")
    state.voices.append(body["speaker"])
    state.spoken.append(body["text"])
    state.spoken_in.append(body["language_code"])

    async def audio():
        for _ in range(10):  # one second of quiet tone at 24 kHz
            await asyncio.sleep(0.01)
            yield (np.sin(np.arange(2400) / 10) * 2000).astype(np.int16).tobytes()
    return StreamingResponse(audio(), media_type="audio/L16")


@app.post("/translate")
async def translate(body: dict):
    mayura = body["model"] == "mayura:v1"
    assert len(body["input"]) <= (1000 if mayura else 2000) and body["model"] in ("mayura:v1", "sarvam-translate:v1")
    assert (body["source_language_code"] == "auto") == mayura  # only Mayura detects the language
    state.translated.append(body)
    if mayura:  # Tamil typed in English letters, as people do
        body["source_language_code"] = "ta-IN" if "saptiya" in body["input"].lower() else "en-IN"
        if body["source_language_code"] == body["target_language_code"]:
            return {"request_id": "r", "translated_text": body["input"], "source_language_code": body["target_language_code"]}
    return {"request_id": "r", "translated_text": f"[{body['target_language_code']}] {body['input']}",
            "source_language_code": body["source_language_code"]}


@app.post("/text-lid")
async def detect(body: dict):
    return {"request_id": "r", "language_code": "mr-IN" if "आहे" in body["input"] else "hi-IN", "script_code": "Deva"}


@app.post("/voices/create", status_code=201)
async def voice_create(request: Request):
    form = await request.form()
    assert form["file"].size and form["name"] and form["language"]
    return {"status": "success", "data": {"voice_id": "svc-1234", "status": "saved"}}


@app.post("/voices/clone")
async def voice_clone(request: Request):
    form = await request.form()
    assert len(form["text"]) <= 1000 and ("voice_id" in form) != ("ref_audio" in form)  # exactly one of the two
    if "ref_audio" in form:
        assert form["ref_audio"].content_type == "audio/wav" and 0 < form["ref_audio"].size <= 15 * 48_000 + 200
    else:
        assert form["voice_id"] == "svc-1234"
    if state.fail_clone:
        return JSONResponse({"error": {"message": "x"}}, state.fail_clone)
    state.clones.append(dict(form))
    raw = base64.b64encode(b"ID3cloned").decode()
    return {"request_id": "r", "audio_b64": raw, "audio": raw}


@app.post("/voices/clone/stream")
async def voice_clone_stream(request: Request):
    form = await request.form()
    assert len(form["text"]) <= 1000 and form["ref_audio"].content_type == "audio/wav"
    assert form["output_audio_codec"] in ("mp3", "linear16") and int(form["speech_sample_rate"]) == 24000
    state.clones.append(dict(form))

    async def audio():
        for _ in range(4):
            yield b"\x01\x00" * 2400
    return StreamingResponse(audio(), media_type="audio/pcm")


@app.post("/v2/systemone")
async def decide(body: dict):
    assert body["model"] == "sarvam-prism" and set(body) == {"model", "state", "questions"}
    state.decided.append(body)
    if state.calm is None:
        return JSONResponse({"message": "x", "code": "model_overloaded"}, 503)
    out = {}
    for k, q in body["questions"].items():
        assert q["type"] == "choice" and set(q) <= {"type", "instructions", "criteria"}
        rest = (1 - state.calm) / (len(q["criteria"]) - 1)
        p = {o: state.calm if o == "CALM" else rest for o in q["criteria"]}
        out[k] = {"type": "choice", "choice": max(p, key=p.get), "confidence": 0.5, "probabilities": p}
    return {"model": "sarvam-prism", "answers": out, "usage": {"input_tokens": 10, "output_tokens": 0}}


@app.post("/doc-ai/v1/job/parse", status_code=201)
async def parse_pages(request: Request):
    form = await request.form()
    files = form.getlist("file")
    assert all(f.content_type == "image/jpeg" for f in files) and form["output_format"] == "md"
    state.read.append({"language": form["language"], "content_type": form["content_type"],
                       "files": [(f.filename, await f.read()) for f in files]})
    return {"job_id": "job", "status": "pending", "run_id": "run"}


@app.get("/doc-ai/v1/job/job/status")
async def parse_status():
    return {"job_id": "job", "status": state.page_job}


@app.get("/doc-ai/v1/job/job/results")
async def parse_results():
    names = [n for n, _ in state.read[-1]["files"]]
    docs = [{"filename": n, "status": "completed", "pages": [{"page_num": 1, "blocks": [
        {"text": "A drawing of a pot", "layout_tag": "image", "reading_order": 2},
        {"text": t, "layout_tag": "paragraph", "reading_order": 1}]}]} for n, t in zip(names, state.pages, strict=False)]
    return {"job_id": "job", "documents": docs[::-1]}  # in no promised order


@app.delete("/voices/delete/{voice_id}")
async def voice_delete(voice_id: str):
    state.deleted_voices.append(voice_id)
    return {"status": "success"}


@app.websocket("/speech-to-text-realtime/ws")
async def stt_ws(ws: WebSocket, api_subscription_key: str = Header()):
    """Energy decides speech; each utterance yields the next queued transcript."""
    assert api_subscription_key == KEY and ws.query_params["sample_rate"] == "16000"
    await ws.accept()
    state.stt_connections += 1
    state.stt_languages.append(ws.query_params["language_code"])
    auto = ws.query_params["language_code"] == "auto"
    sticky = None  # the real one keeps the first language it hears until it is told to listen afresh
    await ws.send_json({"event": "session.begin", "request_id": "r", "config": {}})
    speaking, idx = False, 0
    try:
        while True:
            m = await ws.receive_json()
            if m["event"] == "end":
                await ws.send_json({"event": "session.end", "request_id": "r"})
                return
            if m["event"] == "config.update":
                state.stt_languages.append(m["language_code"])
                sticky = None
                continue
            if state.drop_next_stt:
                state.drop_next_stt = False
                await ws.close(1011)
                return
            loud = np.abs(np.frombuffer(base64.b64decode(m["audio"]), dtype=np.int16)).max() > 500
            if loud and not speaking:
                speaking = True
                noise = bool(state.transcripts) and state.transcripts[0] is None  # a sound with no words in it
                await ws.send_json({"event": "vad.speech_start", "utterance_idx": idx, "confidence": 0.9})
                await ws.send_json({"event": "transcript.partial", "utterance_idx": idx, "text": "" if noise else "hel"})
            elif not loud and speaking:
                speaking = False
                sticky = sticky or state.live_language
                await ws.send_json({"event": "vad.speech_end", "utterance_idx": idx, "confidence": 0.9})
                if noise:
                    state.transcripts.pop(0)
                    continue
                await ws.send_json({"event": "transcript.final", "utterance_idx": idx,
                                    "text": state.transcripts.pop(0) if state.transcripts else "hello",
                                    **({"language": sticky} if auto else {})})
                idx += 1
    except WebSocketDisconnect:
        pass
