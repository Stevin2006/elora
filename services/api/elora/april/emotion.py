"""Ephemeral, opt-in reading of tone. The result shapes one reply and is never stored, shown as fact or logged."""
import re
from dataclasses import dataclass

import numpy as np

RATE = 16000
WORDS = {
    "SAD": r"\b(sad|miss (him|her|them|you)|lonely|cry|crying|lost|upset|hurt)\b|வருத்த|दुख|സങ്കട",
    "ANGRY": r"\b(angry|furious|hate|fed up)\b|கோப|गुस्सा|ദേഷ്യ",
    "FRUSTRATED": r"\b(frustrat\w+|annoy\w+|never listens?|didn'?t understand|unheard|ignored)\b",
    "ANXIOUS": r"\b(worried|worry|nervous|scared|afraid|anxious)\b|பயம்|चिंता|പേടി",
    "HAPPY": r"\b(happy|glad|lovely|wonderful|great news)\b|மகிழ்ச்சி|खुश|സന്തോഷ",
    "EXCITED": r"\b(excited|can'?t wait|amazing|so good)\b",
    "UNCERTAIN": r"\b(not sure|don'?t know|maybe|confused)\b",
}


@dataclass(frozen=True)
class Reading:
    label: str = "NEUTRAL"
    confidence: float = 0.0


def acoustic(pcm: bytes) -> dict[str, float]:
    """Loudness, pitch spread and pause ratio from 16 kHz mono PCM16."""
    x = np.frombuffer(pcm[: len(pcm) // 2 * 2], dtype=np.int16).astype(np.float32) / 32768
    size = RATE // 25
    if len(x) < size * 5:
        return {"energy": 0.0, "pitch_spread": 0.0, "pauses": 0.0, "seconds": len(x) / RATE}
    frames = x[: len(x) // size * size].reshape(-1, size)
    rms = np.sqrt((frames**2).mean(axis=1))
    voiced = frames[rms > max(0.01, float(rms.max()) * 0.2)][:100]
    pitches = []
    for f in voiced:
        f = f - f.mean()
        ac = np.correlate(f, f, "full")[size - 1:]
        lo, hi = RATE // 400, RATE // 75
        peak = int(ac[lo:hi].argmax()) + lo
        if ac[0] > 0 and ac[peak] / ac[0] > 0.4:
            pitches.append(RATE / peak)
    spread = float(np.std(pitches) / np.mean(pitches)) if len(pitches) > 4 else 0.0
    return {"energy": float(rms.mean()), "pitch_spread": spread, "pauses": float((rms < 0.01).mean()),
            "seconds": len(x) / RATE}


def read(pcm: bytes, text: str) -> Reading:
    """Words carry the decision; sound only strengthens it, because delivery varies widely across cultures."""
    hits = [label for label, pat in WORDS.items() if re.search(pat, text, re.I)]
    if len(hits) != 1:
        return Reading()
    a, conf = acoustic(pcm), 0.55
    rate = len(text.split()) / a["seconds"] if a["seconds"] > 0.5 else 2.5
    low, high = hits[0] in ("SAD", "ANXIOUS", "UNCERTAIN"), hits[0] in ("ANGRY", "EXCITED", "FRUSTRATED", "HAPPY")
    if low and (rate < 2 or a["pauses"] > 0.35):
        conf += 0.15
    if high and (a["energy"] > 0.08 or a["pitch_spread"] > 0.25 or rate > 3.2):
        conf += 0.15
    return Reading(hits[0], round(conf, 2))


def style(r: Reading) -> tuple[str, float]:
    """(prompt addition, speaking pace). Neutral unless reasonably confident."""
    if r.confidence < 0.5 or r.label == "NEUTRAL":
        return "", 1.0
    if r.label in ("SAD", "ANXIOUS", "FRUSTRATED", "ANGRY"):
        return ("\nThe user may be finding this difficult. Be gentle and unhurried, and ask whether they'd like to talk "
                "about it. Do not name an emotion as if you know it.", 0.9)
    if r.label in ("HAPPY", "EXCITED"):
        return "\nThe user sounds upbeat. Match their warmth lightly.", 1.05
    return "\nThe user may be unsure. Offer one clear next step.", 0.97
