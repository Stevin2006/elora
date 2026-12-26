import uuid
from datetime import datetime
from typing import Literal

from fastapi import APIRouter
from pydantic import Field, model_validator
from sqlalchemy import and_, delete, or_, select
from sqlalchemy.dialects.postgresql import insert

from ..april import provider
from ..authz import require_family, story_visible
from ..deps import DB, Me
from ..errors import forbidden, invalid, not_found
from ..infra import enqueue
from ..models import FamilyMembership, MediaAsset, Person, SavedStory, Story, StoryMedia, StoryTag
from ..security import now
from ..views import MediaView, Model, Ok, PersonCard, UserCard, kin_lookup, media_view, person_cards, user_cards

router = APIRouter(prefix="/stories", tags=["stories"])
Category = Literal["CHILDHOOD", "FAMILY_HISTORY", "CULTURAL_TRADITION", "LIFE_LESSON", "HISTORICAL_EVENT",
                   "PERSONAL_EXPERIENCE", "FAMILY_RECIPE", "FOLKLORE"]
Language = Literal["en-IN", "ta-IN", "ml-IN", "hi-IN"]
QUESTIONS: dict[str, list[str]] = {
    "en-IN": ["What was your childhood home like?", "How did you celebrate festivals when you were small?",
              "What was your first job, and how did you get it?", "How did you and your spouse meet?",
              "Which dish takes you straight back to your mother's kitchen?",
              "What traditions would you like us to keep?", "What was the hardest decision you ever made?"],
    "ta-IN": ["உங்கள் சிறுவயது வீடு எப்படி இருந்தது?", "சிறுவயதில் பண்டிகைகளை எப்படிக் கொண்டாடினீர்கள்?",
              "உங்கள் முதல் வேலை என்ன?", "நம் குடும்பம் எந்தப் பழக்கங்களைக் காக்க வேண்டும்?"],
    "ml-IN": ["കുട്ടിക്കാലത്തെ വീട് എങ്ങനെയായിരുന്നു?", "ചെറുപ്പത്തിൽ ഓണം എങ്ങനെ ആഘോഷിച്ചു?",
              "ആദ്യത്തെ ജോലി എന്തായിരുന്നു?", "നമ്മുടെ കുടുംബം ഏതു പാരമ്പര്യങ്ങൾ കാത്തുസൂക്ഷിക്കണം?"],
    "hi-IN": ["आपका बचपन का घर कैसा था?", "बचपन में आप त्योहार कैसे मनाते थे?", "आपकी पहली नौकरी क्या थी?",
              "हमारे परिवार को कौन सी परंपराएँ सँभालकर रखनी चाहिए?"],
}


class StoryIn(Model):
    family_id: uuid.UUID
    title: str = Field("", max_length=160)
    category: Category = "PERSONAL_EXPERIENCE"
    language: Language = "en-IN"
    text: str = Field("", max_length=50_000)
    audio_media_id: uuid.UUID | None = None
    photo_ids: list[uuid.UUID] = Field(default=[], max_length=10)
    from_paper: bool = Field(False, description="The photos are pages, in order, and the words are read from them")
    narrator_person_id: uuid.UUID | None = None
    tag_person_ids: list[uuid.UUID] = Field(default=[], max_length=30)
    era_year: int | None = Field(None, ge=1800, le=2100)
    visibility: Literal["FAMILY", "PRIVATE"] = "FAMILY"

    @model_validator(mode="after")
    def _content(self):
        if not self.text.strip() and not self.audio_media_id and not (self.from_paper and self.photo_ids):
            raise ValueError("Record or write the story first")
        return self


class StoryPatch(Model):
    title: str | None = Field(None, min_length=1, max_length=160)
    category: Category | None = None
    era_year: int | None = Field(None, ge=1800, le=2100)
    text: str | None = Field(None, max_length=50_000, description="Correct the transcript; the recording never changes")
    visibility: Literal["FAMILY", "PRIVATE"] | None = None


class StoryView(Model):
    id: uuid.UUID
    family_id: uuid.UUID
    title: str
    category: str
    language: str
    text: str
    text_origin: Literal["WRITTEN", "TRANSCRIBED", "READ"] = Field(
        description="READ: from photographed pages, by a computer")
    summary: str | None = Field(description="AI generated")
    translations: dict[str, str] = Field(description="AI generated, by language")
    era_year: int | None
    visibility: str
    transcription_status: str
    recording: MediaView | None
    photos: list[MediaView]
    narrator: PersonCard | None
    tagged: list[PersonCard]
    created_by: UserCard | None
    mine: bool
    saved: bool
    created_at: datetime


class TranslateIn(Model):
    language: Language


async def present(db: DB, me: uuid.UUID, rows: list[Story]) -> list[StoryView]:
    ids = [s.id for s in rows]
    media: dict[uuid.UUID, list[tuple[str, MediaView]]] = {}
    for sid, role, m in await db.execute(select(StoryMedia.story_id, StoryMedia.role, MediaAsset).join(
            MediaAsset, MediaAsset.id == StoryMedia.media_id).where(StoryMedia.story_id.in_(ids))):
        media.setdefault(sid, []).append((role, media_view(m)))
    tags: dict[uuid.UUID, list[uuid.UUID]] = {}
    for sid, pid in await db.execute(select(StoryTag.story_id, StoryTag.person_id).where(StoryTag.story_id.in_(ids))):
        tags.setdefault(sid, []).append(pid)
    saved = set(await db.scalars(select(SavedStory.story_id).where(SavedStory.user_id == me, SavedStory.story_id.in_(ids))))
    wanted = {p for ps in tags.values() for p in ps} | {s.narrator_person_id for s in rows if s.narrator_person_id}
    kin = await kin_lookup(db, me)
    cards = await person_cards(db, [kin.people[p] for p in wanted if p in kin.people], kin)
    users = await user_cards(db, {s.created_by for s in rows})
    return [StoryView(
        id=s.id, family_id=s.family_network_id, title=s.title, category=s.category, language=s.language,
        text=s.original_text, text_origin=s.text_origin, summary=s.summary, translations=s.translations,
        era_year=s.era_year, visibility=s.visibility, transcription_status=s.transcription_status,
        recording=next((v for r, v in media.get(s.id, []) if r == "ORIGINAL"), None),
        photos=[v for r, v in media.get(s.id, []) if r == "PHOTO"], narrator=cards.get(s.narrator_person_id),
        tagged=[cards[p] for p in tags.get(s.id, []) if p in cards], created_by=users.get(s.created_by),
        mine=s.created_by == me, saved=s.id in saved, created_at=s.created_at) for s in rows]


@router.get("/questions", response_model=list[str])
async def questions(me: Me, language: Language = "en-IN"):
    """Interview prompts to ask a grandparent."""
    return QUESTIONS[language]


@router.get("", response_model=list[StoryView])
async def list_stories(me: Me, db: DB, q: str = "", category: Category | None = None, family_id: uuid.UUID | None = None,
                       order: Literal["recent", "timeline"] = "recent", saved: bool = False):
    query = select(Story).where(story_visible(me.id))
    if saved:
        query = query.join(SavedStory, and_(SavedStory.story_id == Story.id, SavedStory.user_id == me.id))
    if q.strip():
        query = query.where(or_(*[c.icontains(q.strip(), autoescape=True) for c in (Story.title, Story.original_text)]))
    if category:
        query = query.where(Story.category == category)
    if family_id:
        query = query.where(Story.family_network_id == family_id)
    query = query.order_by(Story.era_year.nulls_last(), Story.created_at) if order == "timeline" else \
        query.order_by(Story.created_at.desc())
    return await present(db, me.id, list(await db.scalars(query.limit(100))))


@router.post("", response_model=StoryView, status_code=201)
async def create_story(body: StoryIn, me: Me, db: DB):
    await require_family(db, me.id, body.family_id)
    people = {*body.tag_person_ids, *([body.narrator_person_id] if body.narrator_person_id else [])}
    if people - set(await db.scalars(select(Person.id).join(FamilyMembership, FamilyMembership.person_id == Person.id)
                                     .where(FamilyMembership.family_network_id == body.family_id, Person.id.in_(people)))):
        raise not_found("Relative")
    files = {*body.photo_ids, *([body.audio_media_id] if body.audio_media_id else [])}
    kinds = dict((await db.execute(select(MediaAsset.id, MediaAsset.kind).where(
        MediaAsset.id.in_(files), MediaAsset.owner_id == me.id, MediaAsset.status.in_(["READY", "PROCESSING"]))))
        .all())
    if set(kinds) != files or any(kinds[p] != "IMAGE" for p in body.photo_ids) or \
            (body.audio_media_id and kinds[body.audio_media_id] != "AUDIO"):
        raise invalid("One of the files isn't ready or isn't the right type")
    read = body.from_paper and not body.audio_media_id and not body.text.strip()
    transcribe = bool(body.audio_media_id and not body.text.strip())
    s = Story(id=uuid.uuid4(), family_network_id=body.family_id, created_by=me.id, title=body.title.strip() or
              "Untitled story", category=body.category, language=body.language, original_text=body.text.strip(),
              narrator_person_id=body.narrator_person_id, era_year=body.era_year, visibility=body.visibility,
              text_origin="READ" if read else "WRITTEN", translations={}, created_at=now(),
              transcription_status="PENDING" if transcribe or read else "NONE")
    db.add(s)
    await db.flush()
    if body.audio_media_id:
        db.add(StoryMedia(story_id=s.id, media_id=body.audio_media_id, role="ORIGINAL"))
    db.add_all([StoryMedia(story_id=s.id, media_id=m, role="PHOTO") for m in set(body.photo_ids)])
    db.add_all([StoryTag(story_id=s.id, person_id=p) for p in set(body.tag_person_ids)])
    pages = {"pages": list(dict.fromkeys(body.photo_ids))} if read else {}
    await enqueue(db, "story.process", {"story_id": s.id, **pages})
    await db.commit()
    return (await present(db, me.id, [s]))[0]


async def _story(db: DB, me: uuid.UUID, story_id: uuid.UUID, own: bool = False) -> Story:
    s = await db.scalar(select(Story).where(Story.id == story_id, story_visible(me)))
    if not s:
        raise not_found("Story")
    if own and s.created_by != me:
        raise forbidden("Only the person who added this story can change it")
    return s


@router.get("/{story_id}", response_model=StoryView)
async def get_story(story_id: uuid.UUID, me: Me, db: DB):
    return (await present(db, me.id, [await _story(db, me.id, story_id)]))[0]


@router.patch("/{story_id}", response_model=StoryView)
async def edit_story(story_id: uuid.UUID, body: StoryPatch, me: Me, db: DB):
    s = await _story(db, me.id, story_id, own=True)
    data = body.model_dump(exclude_unset=True)
    if data.get("text") is not None and data["text"].strip() != s.original_text:
        s.original_text, s.summary, s.translations = data["text"].strip(), None, {}  # derived text is now out of date
        if s.transcription_status == "PENDING":  # typed in before the computer finished: their words stay
            s.transcription_status = "READY"
    for k in ("title", "category", "era_year", "visibility"):
        if k in data and (data[k] is not None or k == "era_year"):
            setattr(s, k, data[k])
    await enqueue(db, "story.process", {"story_id": s.id})
    await db.commit()
    return (await present(db, me.id, [s]))[0]


@router.put("/{story_id}/saved", response_model=Ok)
async def save_story(story_id: uuid.UUID, me: Me, db: DB, saved: bool = True):
    await _story(db, me.id, story_id)
    if saved:
        await db.execute(insert(SavedStory).values(user_id=me.id, story_id=story_id).on_conflict_do_nothing())
    else:
        await db.execute(delete(SavedStory).where(SavedStory.user_id == me.id, SavedStory.story_id == story_id))
    await db.commit()
    return Ok()


@router.post("/{story_id}/translate", response_model=StoryView)
async def translate(story_id: uuid.UUID, body: TranslateIn, me: Me, db: DB):
    s = await _story(db, me.id, story_id)
    if body.language != s.language and body.language not in s.translations and s.original_text:
        await provider.spend(me.id)
        text = await provider.translate(s.original_text, s.language, body.language)
        s.translations = {**s.translations, body.language: text}
        await db.commit()
    return (await present(db, me.id, [s]))[0]


@router.delete("/{story_id}", response_model=Ok)
async def delete_story(story_id: uuid.UUID, me: Me, db: DB):
    s = await _story(db, me.id, story_id, own=True)
    s.deleted_at, s.original_text, s.summary, s.translations = now(), "", None, {}
    await enqueue(db, "purge", {"type": "STORY", "id": s.id})
    await db.commit()
    return Ok()
