"""My own translated voice messages in an AI copy of my voice.

Switching this on means reading a new sentence aloud (see spoken_yes). That recording is kept encrypted, goes to Sarvam
with each translation, and is what the voice is copied from. It can only say the translation of a voice message I sent.
"""
from datetime import timedelta

from fastapi import APIRouter
from sqlalchemy import select

from .. import spoken_yes, storage, translation
from ..april import provider
from ..consent import active, revoke
from ..deps import DB, Me, OwnAccount
from ..errors import conflict, forbidden
from ..infra import audit, enqueue, rate_limit
from ..models import ConsentRecord, User, UserProfile
from ..security import is_minor, now
from ..spoken_yes import AcceptIn, PhraseIn, PhraseOut
from ..views import Ok

router = APIRouter(prefix="/users/me/translation-voice", tags=["users"])
SCOPE, DAYS = "VOICE_TRANSLATION", 365
# Long enough to copy a voice from: 10 to 15 seconds. The code comes first, so that a clip cut short still has it.
PHRASE = {
    "en-IN": "My number is {code}. I am {owner}. When Elora translates my voice messages, it may speak them in an AI copy "
             "of my voice, for one year. I know that I can take this back at any time.",
    "ta-IN": "என் எண் {code}. நான் {owner}. என் குரல் செய்திகளை எலோரா மொழிபெயர்க்கும்போது, என் குரலோட AI நகல்ல ஒரு வருஷத்துக்கு "
             "பேசலாம். இதை நான் எப்ப வேணும்னாலும் நிறுத்தலாம்னு எனக்குத் தெரியும்.",
    "ml-IN": "എന്റെ നമ്പർ {code}. ഞാൻ {owner}. എന്റെ വോയ്സ് മെസേജുകൾ എലോറ വിവർത്തനം ചെയ്യുമ്പോൾ, എന്റെ ശബ്ദത്തിന്റെ AI പകർപ്പിൽ "
             "ഒരു വർഷത്തേക്ക് സംസാരിക്കാം. ഇത് എപ്പോൾ വേണമെങ്കിലും നിർത്താമെന്ന് എനിക്കറിയാം.",
    "hi-IN": "मेरा नंबर {code} है। मैं {owner} हूँ। एलोरा जब मेरे वॉइस मैसेज का अनुवाद करे, तो एक साल तक उन्हें मेरी आवाज़ की AI कॉपी में "
             "सुना सकता है। मुझे पता है कि मैं इसे कभी भी बंद कर सकती या सकता हूँ।",
    "te-IN": "నా నంబర్ {code}. నేను {owner}. నా వాయిస్ మెసేజ్‌లను ఎలోరా అనువదించేటప్పుడు, ఒక సంవత్సరం పాటు నా గొంతు AI కాపీలో "
             "వినిపించవచ్చు. దీన్ని నేను ఎప్పుడైనా ఆపేయవచ్చని నాకు తెలుసు.",
    "kn-IN": "ನನ್ನ ನಂಬರ್ {code}. ನಾನು {owner}. ನನ್ನ ವಾಯ್ಸ್ ಮೆಸೇಜ್‌ಗಳನ್ನು ಎಲೋರಾ ಅನುವಾದ ಮಾಡುವಾಗ, ಒಂದು ವರ್ಷದವರೆಗೆ ನನ್ನ ಧ್ವನಿಯ AI "
             "ಕಾಪಿಯಲ್ಲಿ ಕೇಳಿಸಬಹುದು. ಇದನ್ನು ನಾನು ಯಾವಾಗ ಬೇಕಾದರೂ ನಿಲ್ಲಿಸಬಹುದು ಅಂತ ನನಗೆ ಗೊತ್ತು.",
    "mr-IN": "माझा नंबर {code} आहे. मी {owner}. एलोरा माझ्या व्हॉइस मेसेजचं भाषांतर करताना, एक वर्षापर्यंत ते माझ्या आवाजाच्या AI कॉपीमध्ये "
             "ऐकवू शकतं. मला हे कधीही थांबवता येतं, हे मला माहीत आहे.",
    "gu-IN": "મારો નંબર {code} છે. હું {owner} છું. એલોરા મારા વૉઇસ મેસેજનો અનુવાદ કરે ત્યારે, એક વર્ષ સુધી તે મારા અવાજની AI કૉપીમાં "
             "સંભળાવી શકે છે. હું આ ગમે ત્યારે બંધ કરી શકું છું, એ મને ખબર છે.",
    "bn-IN": "আমার নম্বর {code}। আমি {owner}। এলোরা যখন আমার ভয়েস মেসেজ অনুবাদ করবে, তখন এক বছর পর্যন্ত আমার গলার AI কপিতে তা "
             "শোনাতে পারবে। আমি জানি, আমি এটা যে কোনো সময় বন্ধ করতে পারি।",
    "pa-IN": "ਮੇਰਾ ਨੰਬਰ {code} ਹੈ। ਮੈਂ {owner} ਹਾਂ। ਏਲੋਰਾ ਜਦੋਂ ਮੇਰੇ ਵੌਇਸ ਮੈਸੇਜਾਂ ਦਾ ਅਨੁਵਾਦ ਕਰੇ, ਤਾਂ ਇੱਕ ਸਾਲ ਤੱਕ ਉਹ ਮੇਰੀ ਆਵਾਜ਼ ਦੀ AI ਕਾਪੀ "
             "ਵਿੱਚ ਸੁਣਾ ਸਕਦਾ ਹੈ। ਮੈਨੂੰ ਪਤਾ ਹੈ ਕਿ ਮੈਂ ਇਹ ਕਦੇ ਵੀ ਬੰਦ ਕਰ ਸਕਦੀ ਜਾਂ ਸਕਦਾ ਹਾਂ।",
    "od-IN": "ମୋ ନମ୍ବର {code}। ମୁଁ {owner}। ଏଲୋରା ମୋ ଭଏସ୍ ମେସେଜର ଅନୁବାଦ କଲାବେଳେ, ଗୋଟିଏ ବର୍ଷ ପର୍ଯ୍ୟନ୍ତ ତାହା ମୋ ସ୍ୱରର AI କପିରେ "
             "ଶୁଣାଇପାରିବ। ମୁଁ ଏହାକୁ ଯେକୌଣସି ସମୟରେ ବନ୍ଦ କରିପାରିବି ବୋଲି ମୋତେ ଜଣା।",
}


async def _open(db: DB, me) -> ConsentRecord | None:
    return await db.scalar(select(ConsentRecord).where(
        ConsentRecord.subject_id == me, ConsentRecord.scope == SCOPE, ConsentRecord.status == "PENDING")
        .order_by(ConsentRecord.issued_at.desc()).limit(1).with_for_update())


async def _possible(db: DB, me) -> None:
    user = await db.scalar(select(User).where(User.id == me).with_for_update(key_share=True))  # two devices take turns
    if provider.cloner() is None or not provider.enabled() or is_minor(user.birth_date):
        raise forbidden("Your voice can't be used for this. It needs a voice service on this server, and an adult")
    if await active(db, me, SCOPE):
        raise conflict("Your voice is already used for translations", "already_on")


@router.post("/phrase", response_model=PhraseOut)
async def phrase(me: OwnAccount, db: DB, body: PhraseIn | None = None):
    """The sentence to read aloud. Nothing is switched on until a recording of it is accepted."""
    await rate_limit(f"translation-phrase:{me.id}", 30, 3600)
    await _possible(db, me.id)
    p = await db.get(UserProfile, me.id)
    c = await _open(db, me.id)
    if not c:  # VOICE_PROFILE: withdrawing it deletes the recording
        c = ConsentRecord(subject_id=me.id, scope=SCOPE, context_type="VOICE_PROFILE", purposes=[SCOPE], status="PENDING")
        db.add(c)
    lang = (body and body.language) or p.communication_language
    spoken_yes.issue(c, PHRASE[lang], lang, owner=p.display_name)
    await db.commit()
    return PhraseOut(text=c.challenge_text, language=lang, expires_at=c.challenge_expires_at)


@router.post("", response_model=Ok)
async def accept(body: AcceptIn, me: OwnAccount, db: DB):
    """Switches it on, and with it the translation of what I write and say, which it can't work without."""
    await _possible(db, me.id)
    c = await _open(db, me.id)
    if not c:
        raise conflict("That took a little too long. Here is a new sentence.", "challenge_expired")
    key, m = await spoken_yes.listen(db, c, body.media_id, "translation_voice.mismatch")
    object_key = m.object_key
    try:
        c.issued_at, c.expires_at = now(), now() + timedelta(days=DAYS)
        audit(db, me.id, "consent.grant", "consent", c.id, scope=SCOPE)
        await translation.allow(db, me.id, True)
        await enqueue(db, "messages.translate_recent", {"user_id": me.id})
        await db.delete(m)  # only the encrypted sample is kept
        await db.commit()
    except Exception:
        await storage.delete(key)
        raise
    await storage.delete(object_key)
    return Ok()


@router.delete("", response_model=Ok)
async def stop(me: Me, db: DB):
    """Works at once. A job deletes the recording and everything spoken with it."""
    if c := await active(db, me.id, SCOPE):
        await revoke(db, c, me.id)
        await db.commit()
    return Ok()
