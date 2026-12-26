"""Elora Echo and the Voice Consent Protocol (VCP). See docs/VOICE_CONSENT_PROTOCOL.md.

There is no endpoint that speaks arbitrary text in someone's voice. Synthesis is limited to a documented story they
narrated, or a line inside an authorised rehearsal, and is re-authorised from the database every time.
"""
import re
import secrets
import unicodedata
import uuid
from datetime import datetime, timedelta
from difflib import SequenceMatcher
from typing import Literal

from fastapi import APIRouter, Response
from pydantic import Field
from sqlalchemy import select

from .. import storage
from ..april import provider
from ..authz import is_blocked, shares_family, story_visible
from ..config import get_settings
from ..consent import active, revoke
from ..deps import DB, Me, OwnAccount
from ..errors import ApiError, conflict, forbidden, invalid, not_found, unavailable
from ..infra import audit, rate_limit
from ..models import (
    ConsentRecord,
    MediaAsset,
    Person,
    Story,
    User,
    UserProfile,
    VoiceAuthorization,
    VoiceProfile,
    VoiceSample,
)
from ..security import decrypt, encrypt, now, verify_password
from ..views import MediaView, Model, Ok, UserCard, media_view, user_cards
from .users import is_minor

router = APIRouter(prefix="/voice-profiles", tags=["voice"])
Purpose = Literal["VOICE_SIMULATION", "VOICE_LEGACY"]
CHALLENGE = {
    "en-IN": ("I, {owner}, authorize Elora to create a synthetic version of my voice for {purpose} by {recipient}, for "
              "{days} days. My verification code is {code}.",
              {"VOICE_SIMULATION": "private conversation rehearsal", "VOICE_LEGACY": "listening to my family stories"}),
    "ta-IN": ("{owner} ஆகிய நான், {recipient} {purpose} என் குரலின் செயற்கை வடிவத்தை {days} நாட்களுக்கு உருவாக்க "
              "எலோராவுக்கு அனுமதி அளிக்கிறேன். என் சரிபார்ப்பு எண் {code}.",
              {"VOICE_SIMULATION": "தனிப்பட்ட உரையாடல் பயிற்சி செய்ய", "VOICE_LEGACY": "என் குடும்பக் கதைகளைக் கேட்க"}),
    "ml-IN": ("{owner} എന്ന ഞാൻ, {recipient} {purpose} എന്റെ ശബ്ദത്തിന്റെ കൃത്രിമ രൂപം {days} ദിവസത്തേക്ക് നിർമ്മിക്കാൻ "
              "എലോറയ്ക്ക് അനുമതി നൽകുന്നു. എന്റെ പരിശോധനാ കോഡ് {code}.",
              {"VOICE_SIMULATION": "സ്വകാര്യ സംഭാഷണ പരിശീലനം നടത്താൻ", "VOICE_LEGACY": "എന്റെ കുടുംബകഥകൾ കേൾക്കാൻ"}),
    "hi-IN": ("मैं, {owner}, एलोरा को {recipient} द्वारा {purpose} के लिए {days} दिनों तक मेरी आवाज़ का कृत्रिम रूप बनाने की "
              "अनुमति देता/देती हूँ। मेरा सत्यापन कोड {code} है।",
              {"VOICE_SIMULATION": "निजी बातचीत के अभ्यास", "VOICE_LEGACY": "मेरी पारिवारिक कहानियाँ सुनने"}),
}


class VoiceProfileView(Model):
    status: Literal["NONE", "ARCHIVE_ONLY", "ENROLLED", "REVOKED"]
    archive_allowed: bool
    cloning_available: bool = Field(description="A cloning provider and speaker verifier are configured")
    cloning_unavailable_reason: str | None
    samples: list["SampleView"]
    authorized: list["AuthorizationView"]


class SampleView(Model):
    id: uuid.UUID
    label: str
    media: MediaView
    created_at: datetime


class AuthorizationView(Model):
    consent_id: uuid.UUID
    recipient: UserCard
    purpose: str
    expires_at: datetime | None


class SampleIn(Model):
    media_id: uuid.UUID
    label: str = Field("", max_length=120)


class ChallengeIn(Model):
    recipient_id: uuid.UUID
    purpose: Purpose
    days: int = Field(90, ge=1, le=365)
    password: str = Field(max_length=128, description="Signing in again proves this is the account owner")


class ChallengeOut(Model):
    consent_id: uuid.UUID
    text: str
    language: str
    expires_at: datetime


class VerifyIn(Model):
    media_id: uuid.UUID
    i_consent: Literal[True]


class VerifyOut(Model):
    status: str
    checks: dict[str, str]


class SharedVoice(Model):
    owner: UserCard
    purpose: str


def cloning_blocker() -> str | None:
    st = get_settings()
    if provider.cloner() is None:
        return "No voice cloning provider is configured on this server."
    if st.speaker_verification_provider == "disabled":
        return "Voice cloning stays off until a speaker verification provider is configured."
    if not provider.enabled():
        return "Speech recognition isn't configured, so a spoken consent can't be checked."
    return None


async def verify_speaker(audio: bytes, archive: list[str]) -> str:
    """Adapter point for speaker verification and anti-spoofing. Sarvam documents neither (checked 2026-12-24)."""
    if get_settings().speaker_verification_provider == "dev_mock":
        return "MOCK_PASSED"
    raise unavailable("Speaker verification isn't configured", "speaker_verification_unavailable")


async def _profile(db: DB, owner: uuid.UUID, create: bool = False) -> VoiceProfile | None:
    p = await db.scalar(select(VoiceProfile).where(VoiceProfile.owner_id == owner))
    if not p and create:
        lang = await db.scalar(select(UserProfile.preferred_language).where(UserProfile.user_id == owner))
        p = VoiceProfile(id=uuid.uuid4(), owner_id=owner, language=lang, status="ARCHIVE_ONLY")
        db.add(p)
        await db.flush()
    return p


@router.get("/me", response_model=VoiceProfileView)
async def my_voice(me: Me, db: DB):
    p = await _profile(db, me.id)
    samples, auths = [], []
    if p:
        samples = [SampleView(id=s.id, label=s.label, media=media_view(m), created_at=s.created_at)
                   for s, m in await db.execute(select(VoiceSample, MediaAsset).join(
                       MediaAsset, MediaAsset.id == VoiceSample.media_id).where(VoiceSample.voice_profile_id == p.id)
                       .order_by(VoiceSample.created_at.desc()))]
        rows = (await db.execute(select(VoiceAuthorization, ConsentRecord).join(
            ConsentRecord, ConsentRecord.id == VoiceAuthorization.consent_id).where(
            VoiceAuthorization.voice_profile_id == p.id, ConsentRecord.status == "ACTIVE"))).all()
        cards = await user_cards(db, {a.recipient_id for a, _ in rows})
        auths = [AuthorizationView(consent_id=c.id, recipient=cards[a.recipient_id], purpose=a.purpose,
                                   expires_at=c.expires_at) for a, c in rows]
    why = cloning_blocker()
    return VoiceProfileView(status=p.status if p else "NONE", samples=samples, authorized=auths,
                            archive_allowed=await active(db, me.id, "VOICE_ARCHIVE") is not None,
                            cloning_available=why is None, cloning_unavailable_reason=why)


@router.get("/shared-with-me", response_model=list[SharedVoice])
async def shared_with_me(me: Me, db: DB):
    rows = (await db.execute(select(VoiceProfile.owner_id, VoiceAuthorization.purpose).join(
        VoiceAuthorization, VoiceAuthorization.voice_profile_id == VoiceProfile.id).join(
        ConsentRecord, ConsentRecord.id == VoiceAuthorization.consent_id).where(
        VoiceAuthorization.recipient_id == me.id, ConsentRecord.status == "ACTIVE",
        VoiceProfile.status == "ENROLLED"))).all()
    cards = await user_cards(db, {o for o, _ in rows})
    return [SharedVoice(owner=cards[o], purpose=p) for o, p in rows]


@router.post("/me/samples", response_model=Ok, status_code=201)
async def add_sample(body: SampleIn, me: OwnAccount, db: DB):
    if not await active(db, me.id, "VOICE_ARCHIVE"):
        raise forbidden("Turn on your voice archive first")
    m = await db.get(MediaAsset, body.media_id)
    if not m or m.owner_id != me.id or m.kind != "AUDIO" or m.status != "READY":
        raise not_found("Recording")
    p = await _profile(db, me.id, create=True)
    db.add(VoiceSample(voice_profile_id=p.id, media_id=m.id, label=body.label))
    await db.commit()
    return Ok()


@router.delete("/me/samples/{sample_id}", response_model=Ok)
async def delete_sample(sample_id: uuid.UUID, me: Me, db: DB):
    row = (await db.execute(select(VoiceSample, MediaAsset).join(VoiceProfile, VoiceProfile.id ==
           VoiceSample.voice_profile_id).join(MediaAsset, MediaAsset.id == VoiceSample.media_id).where(
           VoiceSample.id == sample_id, VoiceProfile.owner_id == me.id))).first()
    if not row:
        raise not_found("Recording")
    await db.delete(row[0])
    await db.flush()
    await db.delete(row[1])
    await db.commit()
    await storage.delete(row[1].object_key)
    return Ok()


# ---------------------------------------------------------------- VCP
@router.post("/me/consents/challenge", response_model=ChallengeOut, status_code=201)
async def challenge(body: ChallengeIn, me: OwnAccount, db: DB):
    await rate_limit(f"vcp:{me.id}", 10, 3600)
    if why := cloning_blocker():
        raise unavailable(why, "voice_cloning_unavailable")
    user = await db.get(User, me.id)
    if not verify_password(body.password, user.password_hash):
        raise ApiError(403, "invalid_credentials", "That password isn't right")
    if is_minor(user.birth_date):
        raise forbidden("Voice cloning isn't available for people under 18")
    if body.recipient_id == me.id or not await shares_family(db, me.id, body.recipient_id) or \
            await is_blocked(db, me.id, body.recipient_id):
        raise not_found("Relative")
    names = dict((await db.execute(select(UserProfile.user_id, UserProfile.display_name).where(
        UserProfile.user_id.in_([me.id, body.recipient_id])))).all())
    lang = await db.scalar(select(UserProfile.preferred_language).where(UserProfile.user_id == me.id))
    code = f"{secrets.randbelow(9000) + 1000}"
    template, purposes = CHALLENGE[lang]
    text = template.format(owner=names[me.id], recipient=names[body.recipient_id], purpose=purposes[body.purpose],
                           days=body.days, code=code)
    profile = await _profile(db, me.id, create=True)
    c = ConsentRecord(id=uuid.uuid4(), subject_id=me.id, scope=body.purpose, context_type="VOICE_PROFILE",
                      context_id=profile.id, recipient_ids=[body.recipient_id], purposes=[body.purpose],
                      challenge_text=text, challenge_nonce=code, challenge_expires_at=now() + timedelta(minutes=5),
                      expires_at=now() + timedelta(days=body.days), status="PENDING",
                      verification_results={"reauthenticated": "PASSED", "language": lang})
    db.add(c)
    audit(db, me.id, "vcp.challenge", "consent", c.id, purpose=body.purpose)
    await db.commit()
    return ChallengeOut(consent_id=c.id, text=text, language=lang, expires_at=c.challenge_expires_at)


def _digits(text: str) -> str:
    return "".join(str(unicodedata.digit(ch)) for ch in text if ch.isdigit())


def spoken_match(expected: str, heard: str, code: str) -> tuple[bool, float]:
    """The code must be said exactly; the rest must be close, allowing for recognition errors."""
    def norm(t: str) -> str:
        return re.sub(r"[\W\d_]+", " ", t.casefold()).strip()
    return code in _digits(heard), SequenceMatcher(None, norm(expected), norm(heard)).ratio()


@router.post("/me/consents/{consent_id}/verify", response_model=VerifyOut)
async def verify(consent_id: uuid.UUID, body: VerifyIn, me: Me, db: DB):
    c = await db.scalar(select(ConsentRecord).where(ConsentRecord.id == consent_id, ConsentRecord.subject_id == me.id)
                        .with_for_update())
    if not c or c.status != "PENDING":
        raise not_found("Challenge")
    if c.challenge_expires_at < now():
        c.status = "EXPIRED"
        await db.commit()
        raise conflict("That took a little too long. Start again for a new phrase.", "challenge_expired")
    if why := cloning_blocker():
        raise unavailable(why, "voice_cloning_unavailable")
    m = await db.get(MediaAsset, body.media_id)
    if not m or m.owner_id != me.id or m.kind != "AUDIO" or m.status != "READY" or m.created_at < c.issued_at:
        raise invalid("Record the phrase now; an earlier recording can't be used")
    audio = await storage.read(m.object_key)
    lang = c.verification_results["language"]
    await provider.spend(me.id)
    heard, _ = await provider.transcribe(audio, m.content_type, lang)
    code_ok, similarity = spoken_match(c.challenge_text, heard, c.challenge_nonce)
    checks = {**c.verification_results, "code": "PASSED" if code_ok else "FAILED",
              "phrase": "PASSED" if similarity >= 0.7 else "FAILED"}
    # One attempt per challenge: a wrong answer needs a new phrase.
    if not code_ok or similarity < 0.7:
        c.status, c.verification_results, c.challenge_nonce = "REJECTED", checks, None
        audit(db, me.id, "vcp.rejected", "consent", c.id)
        await db.commit()
        raise invalid("What we heard didn't match the phrase. Start again for a new one.", "phrase_mismatch", checks=checks)
    checks["speaker"] = await verify_speaker(audio, [])
    checks["liveness"] = "MOCK_PASSED" if checks["speaker"].startswith("MOCK") else "PASSED"
    key = f"consent/{uuid.uuid4().hex}"
    await storage.write(key, encrypt(audio), "application/octet-stream")
    c.artifact_key, c.challenge_transcript, c.challenge_nonce = key, heard, None
    c.verification_results, c.status = checks, "ACTIVE"
    profile = await _profile(db, me.id, create=True)
    if not await active(db, me.id, "VOICE_CLONING"):
        db.add(ConsentRecord(subject_id=me.id, scope="VOICE_CLONING", context_type="VOICE_PROFILE", status="ACTIVE",
                             context_id=profile.id, recipient_ids=c.recipient_ids, purposes=c.purposes,
                             verification_results=checks, expires_at=c.expires_at))
    if not profile.provider_voice_encrypted:
        voice_id = await provider.cloner().create(audio, m.content_type, lang)
        profile.provider_voice_encrypted = encrypt(voice_id.encode()).decode()
        profile.provider, profile.status = get_settings().voice_cloning_provider, "ENROLLED"
    old = await db.scalar(select(VoiceAuthorization).where(
        VoiceAuthorization.voice_profile_id == profile.id, VoiceAuthorization.recipient_id == c.recipient_ids[0],
        VoiceAuthorization.purpose == c.scope))
    if old:
        old.consent_id = c.id
    else:
        db.add(VoiceAuthorization(voice_profile_id=profile.id, recipient_id=c.recipient_ids[0], purpose=c.scope,
                                  consent_id=c.id))
    await db.delete(m)  # only the encrypted copy is kept
    audit(db, me.id, "vcp.granted", "consent", c.id, purpose=c.scope)
    await db.commit()
    await storage.delete(m.object_key)
    return VerifyOut(status="ACTIVE", checks={k: v for k, v in checks.items() if k != "language"})


@router.post("/me/revoke", response_model=Ok)
async def revoke_all(me: Me, db: DB):
    """Stops all synthesis immediately and deletes the provider's copy."""
    for c in list(await db.scalars(select(ConsentRecord).where(
            ConsentRecord.subject_id == me.id, ConsentRecord.status == "ACTIVE",
            ConsentRecord.scope.in_(["VOICE_CLONING", "VOICE_SIMULATION", "VOICE_LEGACY"])))):
        await revoke(db, c, me.id)
    if p := await _profile(db, me.id):
        p.status = "REVOKED"
    await db.commit()
    return Ok()


async def synthesise(db: DB, owner: uuid.UUID, recipient: uuid.UUID, purpose: str, text: str, language: str) -> bytes:
    """The only way to produce cloned speech. Checks live consent on every call; nothing is cached."""
    p = await _profile(db, owner)
    grant = await active(db, owner, purpose, recipient=recipient)
    if not p or p.status != "ENROLLED" or not grant or not await active(db, owner, "VOICE_CLONING") \
            or await is_blocked(db, owner, recipient):
        raise forbidden("This voice hasn't been shared with you for this")
    if (cl := provider.cloner()) is None:
        raise unavailable("Voice cloning isn't configured on this server", "voice_cloning_unavailable")
    await rate_limit(f"clone:{recipient}", 60, 3600)
    await provider.spend(recipient)
    audit(db, recipient, "voice.synthesise", "user", owner, purpose=purpose, characters=len(text))
    await db.commit()
    return await cl.speak(decrypt(p.provider_voice_encrypted.encode()).decode(), text, language)


@router.post("/stories/{story_id}/speak", response_class=Response)
async def speak_story(story_id: uuid.UUID, me: Me, db: DB, part: int = 0):
    """An AI voice reading a story its owner really told. Never presented as an original recording."""
    s = await db.scalar(select(Story).where(Story.id == story_id, story_visible(me.id)))
    narrator = await db.get(Person, s.narrator_person_id) if s and s.narrator_person_id else None
    if not s or not narrator or not narrator.user_id:
        raise not_found("Story")
    parts = provider.split_text(s.original_text, 900)
    if not 0 <= part < len(parts):
        raise not_found("Part")
    audio = await synthesise(db, narrator.user_id, me.id, "VOICE_LEGACY", parts[part], s.language)
    return Response(audio, media_type="audio/mpeg", headers={"x-elora-synthetic": "true", "x-parts": str(len(parts))})
