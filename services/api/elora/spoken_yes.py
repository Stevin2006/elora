"""Permission to copy a voice, given by reading a new sentence aloud.

The sentence names the person, the use and how long it lasts, so an earlier recording can't stand in for it. That one
recording, kept encrypted, is also what the voice is copied from. This proves a fresh reading, not who is speaking.
"""
import asyncio
import secrets
import uuid
from datetime import datetime, timedelta
from typing import Literal

from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession

from . import storage
from .april import provider
from .errors import conflict, invalid
from .infra import audit
from .models import ConsentRecord, MediaAsset
from .security import encrypt, now
from .views import Model, SpokenLanguage

MINUTES = 5


class PhraseIn(Model):
    language: SpokenLanguage | None = Field(None, description="Empty: the language they use with April")


class PhraseOut(Model):
    text: str
    language: str
    expires_at: datetime


class AcceptIn(Model):
    media_id: uuid.UUID
    i_consent: Literal[True]


def issue(c: ConsentRecord, phrase: str, language: str, **names) -> None:
    """A new sentence each time. `phrase` has a place for the {code}."""
    code = f"{secrets.randbelow(9000) + 1000}"
    c.challenge_text = phrase.format(code=code, **names)
    c.challenge_nonce, c.challenge_expires_at = code, now() + timedelta(minutes=MINUTES)
    c.verification_results = {"language": language}


async def listen(db: AsyncSession, c: ConsentRecord, media_id: uuid.UUID, mismatch: str) -> tuple[str, MediaAsset]:
    """Checks the reading and makes the grant active. Returns the stored sample's key, for the caller to remove if its
    commit fails, and the upload, for the caller to delete. `mismatch` is the audit entry for a wrong reading."""
    from .jobs import voice_sample
    from .routers.voice_profiles import spoken_match
    if not c.challenge_nonce or c.challenge_expires_at <= now():
        raise conflict("That took a little too long. Here is a new sentence.", "challenge_expired")
    m = await db.get(MediaAsset, media_id)
    if not m or m.owner_id != c.subject_id or m.kind != "AUDIO" or m.status not in ("READY", "PROCESSING") \
            or m.created_at < c.challenge_expires_at - timedelta(minutes=MINUTES):
        raise invalid("Record the sentence now; an earlier recording can't be used")
    raw = await storage.read(m.object_key)
    try:
        whole, sample = await asyncio.gather(asyncio.to_thread(voice_sample, raw, 29), asyncio.to_thread(voice_sample, raw))
    except Exception as exc:  # not a recording at all
        raise invalid("That recording couldn't be read. Please record it again.") from exc
    if not sample or len(sample) < 6 * 48_000:
        raise invalid("That was too short. Please read the whole sentence.", "too_short")
    await provider.spend(c.subject_id)
    heard, _ = await provider.transcribe(whole, "audio/wav", c.verification_results["language"])
    code_ok, near = spoken_match(c.challenge_text, heard, c.challenge_nonce)
    c.challenge_nonce = None  # one try for each sentence
    if not code_ok or near < 0.6:
        audit(db, c.subject_id, mismatch, "consent", c.id)
        await db.commit()
        raise invalid("What we heard didn't match the sentence. Please try the new one.", "phrase_mismatch")
    key = f"consent/{uuid.uuid4().hex}"
    await storage.write(key, encrypt(sample), "application/octet-stream")
    c.artifact_key, c.challenge_transcript, c.status = key, heard, "ACTIVE"
    c.verification_results = {**c.verification_results, "code": "PASSED", "phrase": "PASSED", "speaker": "NOT_CHECKED"}
    return key, m
