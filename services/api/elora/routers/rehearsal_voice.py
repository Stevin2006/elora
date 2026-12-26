"""Asking someone, in your chat with them, whether you may rehearse with an AI copy of their voice.

The answer is theirs alone. Saying yes means reading a fresh sentence aloud, which names the person, the use and the
end date; that recording is the only thing their voice is ever copied from. It is kept encrypted here and sent along
with each line, so Sarvam is never asked to save a voice. It can say nothing but the lines of a rehearsal by the person
they said yes to, and permission is read from the database for every line. See docs/VOICE_CONSENT_PROTOCOL.md.
"""
import asyncio
import secrets
import uuid
from collections.abc import AsyncIterator
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import storage
from ..april import provider
from ..authz import can_contact, member_ids, rehearsable, require_person
from ..consent import revoke
from ..deps import DB, Me
from ..errors import conflict, forbidden, invalid, not_found, unavailable
from ..infra import audit, publish, rate_limit
from ..messaging import direct_conversation, post_message
from ..models import ConsentRecord, MediaAsset, Message, User, UserProfile
from ..notify import notify
from ..security import decrypt, encrypt, now
from ..views import Model, Ok, SpokenLanguage
from .users import is_minor
from .voice_profiles import spoken_match

router = APIRouter(tags=["simulations"])
SCOPE, DAYS, WAIT = "VOICE_SIMULATION", 90, timedelta(days=7)
MINUTES = 5
# The code comes first, so that it survives a clip that is cut short. Long enough to copy a voice from: 10 to 15 seconds.
PHRASE = {
    "en-IN": "My number is {code}. I am {owner}. {asker} may hear an AI copy of my voice when rehearsing a talk with me in "
             "Elora, for {days} days. I know that I can take this back at any time.",
    "ta-IN": "என் எண் {code}. நான் {owner}. என்னோட பேசுறதுக்கு முன்னாடி எலோராவுல ஒத்திகை பார்க்கும்போது, {asker} என் குரலோட AI "
             "நகலை {days} நாட்களுக்கு கேட்கலாம். இதை நான் எப்ப வேணும்னாலும் நிறுத்தலாம்னு எனக்குத் தெரியும்.",
    "ml-IN": "എന്റെ നമ്പർ {code}. ഞാൻ {owner}. എന്നോട് സംസാരിക്കുന്നതിന് മുമ്പ് എലോറയിൽ പരിശീലിക്കുമ്പോൾ, {asker} എന്റെ "
             "ശബ്ദത്തിന്റെ AI പകർപ്പ് {days} ദിവസത്തേക്ക് കേൾക്കാം. ഇത് എപ്പോൾ വേണമെങ്കിലും നിർത്താമെന്ന് എനിക്കറിയാം.",
    "hi-IN": "मेरा नंबर {code} है। मैं {owner} हूँ। मुझसे बात करने से पहले एलोरा में अभ्यास करते समय, {asker} मेरी आवाज़ की AI "
             "कॉपी {days} दिनों तक सुन सकते हैं। मुझे पता है कि मैं इसे कभी भी बंद कर सकती या सकता हूँ।",
    "te-IN": "నా నంబర్ {code}. నేను {owner}. నాతో మాట్లాడే ముందు ఎలోరాలో రిహార్సల్ చేసేటప్పుడు, {asker} నా గొంతు AI కాపీని "
             "{days} రోజుల పాటు వినవచ్చు. దీన్ని నేను ఎప్పుడైనా ఆపేయవచ్చని నాకు తెలుసు.",
    "kn-IN": "ನನ್ನ ನಂಬರ್ {code}. ನಾನು {owner}. ನನ್ನ ಜೊತೆ ಮಾತಾಡೋ ಮುಂಚೆ ಎಲೋರಾದಲ್ಲಿ ಅಭ್ಯಾಸ ಮಾಡುವಾಗ, {asker} ನನ್ನ ಧ್ವನಿಯ AI "
             "ಕಾಪಿಯನ್ನು {days} ದಿನಗಳವರೆಗೆ ಕೇಳಬಹುದು. ಇದನ್ನು ನಾನು ಯಾವಾಗ ಬೇಕಾದರೂ ನಿಲ್ಲಿಸಬಹುದು ಅಂತ ನನಗೆ ಗೊತ್ತು.",
    "mr-IN": "माझा नंबर {code} आहे. मी {owner}. माझ्याशी बोलण्याआधी एलोरामध्ये सराव करताना, {asker} माझ्या आवाजाची AI कॉपी "
             "{days} दिवस ऐकू शकतात. मला हे कधीही थांबवता येतं, हे मला माहीत आहे.",
    "gu-IN": "મારો નંબર {code} છે. હું {owner} છું. મારી સાથે વાત કરતા પહેલાં એલોરામાં પ્રેક્ટિસ કરતી વખતે, {asker} મારા અવાજની "
             "AI કૉપી {days} દિવસ સુધી સાંભળી શકે છે. હું આ ગમે ત્યારે બંધ કરી શકું છું, એ મને ખબર છે.",
    "bn-IN": "আমার নম্বর {code}। আমি {owner}। আমার সঙ্গে কথা বলার আগে এলোরায় অভ্যাস করার সময়, {asker} আমার গলার AI কপি "
             "{days} দিন পর্যন্ত শুনতে পারবেন। আমি জানি, আমি এটা যে কোনো সময় বন্ধ করতে পারি।",
    "pa-IN": "ਮੇਰਾ ਨੰਬਰ {code} ਹੈ। ਮੈਂ {owner} ਹਾਂ। ਮੇਰੇ ਨਾਲ ਗੱਲ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਏਲੋਰਾ ਵਿੱਚ ਅਭਿਆਸ ਕਰਦੇ ਸਮੇਂ, {asker} ਮੇਰੀ ਆਵਾਜ਼ ਦੀ "
             "AI ਕਾਪੀ {days} ਦਿਨਾਂ ਤੱਕ ਸੁਣ ਸਕਦੇ ਹਨ। ਮੈਨੂੰ ਪਤਾ ਹੈ ਕਿ ਮੈਂ ਇਹ ਕਦੇ ਵੀ ਬੰਦ ਕਰਵਾ ਸਕਦੀ ਜਾਂ ਸਕਦਾ ਹਾਂ।",
    "od-IN": "ମୋ ନମ୍ବର {code}। ମୁଁ {owner}। ମୋ ସହିତ କଥା ହେବା ଆଗରୁ ଏଲୋରାରେ ଅଭ୍ୟାସ କଲାବେଳେ, {asker} ମୋ ସ୍ୱରର AI କପି {days} ଦିନ "
             "ପର୍ଯ୍ୟନ୍ତ ଶୁଣିପାରିବେ। ମୁଁ ଏହାକୁ ଯେକୌଣସି ସମୟରେ ବନ୍ଦ କରିପାରିବି ବୋଲି ମୋତେ ଜଣା।",
}


class VoiceState(Model):
    state: Literal["UNAVAILABLE", "NONE", "ASKED", "DECLINED", "READY"]
    expires_at: datetime | None = Field(None, description="When the permission or the open request ends")
    conversation_id: uuid.UUID | None = Field(None, description="The chat the request was sent in")


class PhraseIn(Model):
    language: SpokenLanguage | None = Field(None, description="Empty: the language they use with April")


class PhraseOut(Model):
    text: str
    language: str
    expires_at: datetime


class AcceptIn(Model):
    media_id: uuid.UUID
    i_consent: Literal[True]


async def grant(db: AsyncSession, owner: uuid.UUID, asker: uuid.UUID) -> ConsentRecord | None:
    """Their live yes to this one person, given in the chat."""
    c = await _latest(db, owner, asker)
    live = c and c.status == "ACTIVE" and c.revoked_at is None and c.expires_at > now() and c.artifact_key
    return c if live and await can_contact(db, asker, owner) else None


async def speak_line(owner: uuid.UUID, asker: uuid.UUID, text: str, language: str, codec: str = "mp3",
                     rate: int = 24000) -> AsyncIterator[bytes]:
    """The only way to hear that voice. Callers pass a line of the asker's own rehearsal, never text from a request."""
    from ..db import session
    async with session() as db:
        c = await grant(db, owner, asker)
        if not c or (cl := provider.cloner()) is None:
            raise forbidden("They're no longer sharing their voice with you. You can go on without it.")
        await rate_limit(f"rehearsal-voice:{asker}", 200, 3600)
        audit(db, asker, "voice.rehearse", "user", owner, characters=len(text), language=language)
        sample = decrypt(await storage.read(c.artifact_key))
        await db.commit()
    for part in provider.split_text(text, 900):
        async for chunk in cl.stream_like(sample, part, language, codec=codec, rate=rate):
            yield chunk


async def states(db: AsyncSession, messages: list[Message]) -> dict[uuid.UUID, dict]:
    """What a request looks like in the chat right now."""
    ids = [m.id for m in messages if m.kind == "REHEARSAL"]
    if not ids:
        return {}
    out = {}
    for c in await db.scalars(select(ConsentRecord).where(ConsentRecord.context_type == "CHAT",
                                                          ConsentRecord.context_id.in_(ids))):
        over = c.expires_at is not None and c.expires_at <= now()
        out[c.context_id] = {"consent_id": str(c.id), "status": "EXPIRED" if over and c.status in ("PENDING", "ACTIVE")
                             else c.status, "expires_at": c.expires_at.isoformat() if c.expires_at else None}
    return out


async def _latest(db: AsyncSession, owner: uuid.UUID, asker: uuid.UUID) -> ConsentRecord | None:
    return await db.scalar(select(ConsentRecord).where(
        ConsentRecord.subject_id == owner, ConsentRecord.scope == SCOPE, ConsentRecord.context_type == "CHAT",
        ConsentRecord.recipient_ids.contains([asker])).order_by(ConsentRecord.issued_at.desc()).limit(1))


async def _chat(db: AsyncSession, c: ConsentRecord) -> uuid.UUID | None:
    return await db.scalar(select(Message.conversation_id).where(Message.id == c.context_id))


async def state(db: AsyncSession, owner: uuid.UUID | None, asker: uuid.UUID) -> VoiceState:
    if not owner or owner == asker or provider.cloner() is None or not provider.enabled() \
            or not await can_contact(db, asker, owner) or is_minor((await db.get(User, owner)).birth_date):
        return VoiceState(state="UNAVAILABLE")
    if c := await grant(db, owner, asker):
        return VoiceState(state="READY", expires_at=c.expires_at, conversation_id=await _chat(db, c))
    c = await _latest(db, owner, asker)
    if c and c.status == "PENDING" and c.expires_at > now():
        return VoiceState(state="ASKED", expires_at=c.expires_at, conversation_id=await _chat(db, c))
    if c and c.status == "REJECTED" and c.revoked_at > now() - WAIT:
        return VoiceState(state="DECLINED", expires_at=c.revoked_at + WAIT)
    return VoiceState(state="NONE")


@router.get("/rehearsal-voice/{person_id}", response_model=VoiceState)
async def voice_state(person_id: uuid.UUID, me: Me, db: DB):
    person = await require_person(db, me.id, person_id, rehearsable(me.id))
    return await state(db, person.user_id, me.id)


@router.post("/rehearsal-voice/{person_id}", response_model=VoiceState, status_code=201)
async def ask(person_id: uuid.UUID, me: Me, db: DB):
    """Puts the question into my chat with them. It says nothing about what the rehearsal is about."""
    other = (await require_person(db, me.id, person_id, rehearsable(me.id))).user_id
    await rate_limit(f"rehearsal-ask:{me.id}", 10, 86_400)
    at = await state(db, other, me.id)
    if at.state == "UNAVAILABLE":
        raise forbidden("An AI copy of their voice isn't possible here. You can still rehearse without it.")
    if at.state != "NONE":
        raise conflict({"ASKED": "You've already asked. The answer will appear in your chat.",
                        "READY": "They've already said yes",
                        "DECLINED": "They said not now. You can ask again in a few days."}[at.state], "already_asked")
    conv, mid = await direct_conversation(db, me.id, other), uuid.uuid4()
    c = ConsentRecord(id=uuid.uuid4(), subject_id=other, scope=SCOPE, context_type="CHAT", context_id=mid,
                      recipient_ids=[me.id], purposes=["VOICE_CLONING", SCOPE], status="PENDING",
                      expires_at=now() + timedelta(days=14))
    db.add(c)
    audit(db, me.id, "rehearsal_voice.ask", "consent", c.id)
    # Written so that it still makes sense in an older app, which shows only the words.
    await post_message(db, conv, me.id, "May I use an AI copy of your voice to rehearse a talk with you?",
                       kind="REHEARSAL", message_id=mid)
    return VoiceState(state="ASKED", expires_at=c.expires_at, conversation_id=conv.id)


async def _mine(db: AsyncSession, consent_id: uuid.UUID, me: uuid.UUID) -> ConsentRecord:
    c = await db.scalar(select(ConsentRecord).where(ConsentRecord.id == consent_id, ConsentRecord.subject_id == me,
                                                    ConsentRecord.context_type == "CHAT").with_for_update())
    if not c or not await db.scalar(select(Message.id).where(Message.id == c.context_id, Message.deleted_at.is_(None))):
        raise not_found("Request")
    if c.status != "PENDING" or c.expires_at <= now():
        raise conflict("This request isn't open any more", "request_closed")
    return c


async def changed(db: AsyncSession, c: ConsentRecord) -> None:
    if m := await db.get(Message, c.context_id):
        await publish(await member_ids(db, m.conversation_id), "message.changed",
                      {"conversation_id": m.conversation_id, "message_id": m.id, "seq": m.seq})


@router.post("/rehearsal-voice/{consent_id}/phrase", response_model=PhraseOut)
async def phrase(consent_id: uuid.UUID, me: Me, db: DB, body: PhraseIn | None = None):
    """The sentence that is the permission. A new one each time, so an earlier recording can't be used."""
    await rate_limit(f"rehearsal-phrase:{me.id}", 30, 3600)
    c = await _mine(db, consent_id, me.id)
    if is_minor((await db.get(User, me.id)).birth_date):
        raise forbidden("Copying a voice isn't available for people under 18")
    people = {p.user_id: p for p in await db.scalars(select(UserProfile).where(
        UserProfile.user_id.in_([me.id, *c.recipient_ids])))}
    asker = c.recipient_ids[0]
    if asker not in people or not await can_contact(db, me.id, asker):
        raise not_found("Request")
    lang = (body and body.language) or people[me.id].communication_language
    code = f"{secrets.randbelow(9000) + 1000}"
    c.challenge_text = PHRASE[lang].format(code=code, owner=people[me.id].display_name,
                                           asker=people[asker].display_name, days=DAYS)
    c.challenge_nonce, c.challenge_expires_at = code, now() + timedelta(minutes=MINUTES)
    c.verification_results = {"language": lang}
    await db.commit()
    return PhraseOut(text=c.challenge_text, language=lang, expires_at=c.challenge_expires_at)


@router.post("/rehearsal-voice/{consent_id}/accept", response_model=Ok)
async def accept(consent_id: uuid.UUID, body: AcceptIn, me: Me, db: DB):
    from ..jobs import voice_sample
    c = await _mine(db, consent_id, me.id)
    if not c.challenge_nonce or c.challenge_expires_at <= now():
        raise conflict("That took a little too long. Here is a new sentence.", "challenge_expired")
    m = await db.get(MediaAsset, body.media_id)
    if not m or m.owner_id != me.id or m.kind != "AUDIO" or m.status not in ("READY", "PROCESSING") \
            or m.created_at < c.challenge_expires_at - timedelta(minutes=MINUTES):
        raise invalid("Record the sentence now; an earlier recording can't be used")
    if provider.cloner() is None:
        raise unavailable("Voice cloning isn't configured on this server", "voice_cloning_unavailable")
    if not await can_contact(db, me.id, c.recipient_ids[0]):
        raise not_found("Request")
    raw, lang = await storage.read(m.object_key), c.verification_results["language"]
    try:
        whole, sample = await asyncio.gather(asyncio.to_thread(voice_sample, raw, 29), asyncio.to_thread(voice_sample, raw))
    except Exception as exc:  # not a recording at all
        raise invalid("That recording couldn't be read. Please record it again.") from exc
    if not sample or len(sample) < 6 * 48_000:
        raise invalid("That was too short. Please read the whole sentence.", "too_short")
    await provider.spend(me.id)
    heard, _ = await provider.transcribe(whole, "audio/wav", lang)
    code_ok, near = spoken_match(c.challenge_text, heard, c.challenge_nonce)
    c.challenge_nonce = None  # one try for each sentence
    if not code_ok or near < 0.6:
        audit(db, me.id, "rehearsal_voice.mismatch", "consent", c.id)
        await db.commit()
        raise invalid("What we heard didn't match the sentence. Please try the new one.", "phrase_mismatch")
    key = f"consent/{uuid.uuid4().hex}"
    await storage.write(key, encrypt(sample), "application/octet-stream")
    c.artifact_key, c.challenge_transcript, c.status = key, heard, "ACTIVE"
    c.verification_results = {**c.verification_results, "code": "PASSED", "phrase": "PASSED", "speaker": "NOT_CHECKED"}
    c.issued_at, c.expires_at = now(), now() + timedelta(days=DAYS)
    name = await db.scalar(select(UserProfile.display_name).where(UserProfile.user_id == me.id))
    await notify(db, c.recipient_ids[0], "REHEARSAL_VOICE", f"{name} said yes to rehearsing with their voice", "",
                 f"/messages/{await _chat(db, c)}", dedupe=f"rehearsal-voice:{c.id}")
    audit(db, me.id, "rehearsal_voice.accept", "consent", c.id)
    object_key = m.object_key
    await db.delete(m)  # only the encrypted sample is kept
    try:
        await db.commit()
    except Exception:
        await storage.delete(key)
        raise
    await storage.delete(object_key)
    await changed(db, c)
    return Ok()


@router.post("/rehearsal-voice/{consent_id}/decline", response_model=Ok)
async def decline(consent_id: uuid.UUID, me: Me, db: DB):
    c = await _mine(db, consent_id, me.id)
    c.status, c.revoked_at, c.challenge_nonce = "REJECTED", now(), None
    audit(db, me.id, "rehearsal_voice.decline", "consent", c.id)
    await db.commit()
    await changed(db, c)
    return Ok()


@router.post("/rehearsal-voice/{consent_id}/stop", response_model=Ok)
async def stop(consent_id: uuid.UUID, me: Me, db: DB):
    """Taking it back. Works at once, and a job deletes the recording."""
    c = await db.scalar(select(ConsentRecord).where(ConsentRecord.id == consent_id, ConsentRecord.subject_id == me.id,
                                                    ConsentRecord.context_type == "CHAT"))
    if not c:
        raise not_found("Request")
    await revoke(db, c, me.id)
    await db.commit()
    await changed(db, c)
    return Ok()


async def withdraw(db: AsyncSession, message_id: uuid.UUID, actor: uuid.UUID) -> None:
    """The asker deleted their question: an open request closes, and a yes already given ends too."""
    if c := await db.scalar(select(ConsentRecord).where(ConsentRecord.context_type == "CHAT",
                                                        ConsentRecord.context_id == message_id)):
        await revoke(db, c, actor)
