"""Fictional demo families for Elora. Every person, message and story here is invented.

    scripts/dev.sh python database/seeds/demo.py            # create once, does nothing if already there
    scripts/dev.sh python database/seeds/demo.py --reset    # remove the demo accounts and create them again

Dates are relative to the day it runs, so "this week" always has something in it.
"""
import argparse
import asyncio
import io
import json
import math
import sys
import uuid
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from PIL import Image, ImageDraw, ImageFilter
from portraits import LOOKS, SIZE, portrait
from sqlalchemy import delete, func, select, update

from elora import jobs, storage
from elora.config import get_settings
from elora.db import session
from elora.familyops import add_member, create_family
from elora.graph import ensure_schema
from elora.infra import enqueue
from elora.messaging import direct_conversation
from elora.models import (
    Call,
    CallParticipant,
    CallTranscript,
    Comment,
    ConsentRecord,
    Conversation,
    ConversationMember,
    EventRsvp,
    FamilyEvent,
    FamilyNetwork,
    Friendship,
    MediaAsset,
    Memory,
    MemorySource,
    Message,
    MessageTranslation,
    OutboxEvent,
    Person,
    Post,
    PostAudience,
    PostMedia,
    PrivacySettings,
    Reaction,
    RelationshipClaim,
    Reminder,
    Story,
    StoryMedia,
    StoryTag,
    TranscriptSegment,
    User,
    UserProfile,
)
from elora.security import hash_password

IST = ZoneInfo("Asia/Kolkata")
NOW = datetime.now(IST)
TODAY = NOW.date()
CONFIG = json.loads((Path(__file__).parent / "demo_accounts.json").read_text())

# key: name, gender, born, language, bio, account?
PEOPLE = {
    "raghavan": ("Raghavan Iyer", "MALE", None, "ta-IN", "Retired headmaster. Crossword before coffee.", True),
    "kamala": ("Kamala Raghavan", "FEMALE", date(1949, 8, 3), "ta-IN", "Kolam at six, filter coffee at seven.", True),
    "suresh": ("Suresh Raghavan", "MALE", date(1968, 5, 17), "ta-IN", "Bridges by day, badminton by night.", True),
    "radha": ("Radha Suresh", "FEMALE", date(1971, 2, 9), "ml-IN", "Teaches veena. Hums everywhere else.", True),
    "ananya": ("Ananya Suresh", "FEMALE", date(1997, 3, 21), "en-IN", "Designer in Bengaluru. Misses home food.", True),
    "karthik": ("Karthik Suresh", "MALE", date(2000, 7, 12), "en-IN", "Studying in Pune. Will reply eventually.", True),
    "venkat": ("Venkat Raghavan", "MALE", date(1971, 11, 5), "ta-IN", "Runs the family's worst puns.", True),
    "latha": ("Latha Venkat", "FEMALE", date(1974, 6, 25), "ta-IN", "Paediatrician. Balcony gardener.", True),
    "arjun": ("Arjun Venkat", "MALE", date(1996, 10, 2), "en-IN", "Newly married, newly learning to cook.", True),
    "meenakshi": ("Meenakshi Raghavan", "FEMALE", date(1976, 4, 14), "ta-IN", "Archivist of all family photos.", True),
    "diya": ("Diya Arjun", "FEMALE", date(1997, 5, 30), None, "", False),
    "nila": ("Nila", "FEMALE", date(2016, 9, 8), None, "", False),
    "madhavan": ("Madhavan Menon", "MALE", date(1940, 1, 26), None, "", False),
    "ammini": ("Ammini Menon", "FEMALE", date(1947, 5, 12), "ml-IN", "Thrissur. Grandmother to everyone on the lane.", True),
    "deepa": ("Deepa Sharma", "FEMALE", date(1974, 8, 19), "ml-IN", "Thrissur girl in Jaipur for 27 years.", True),
    "rajeev": ("Rajeev Menon", "MALE", date(1979, 5, 6), "ml-IN", "Coir business, chenda drums, no free time.", True),
    "vikram": ("Vikram Sharma", "MALE", date(1970, 6, 11), "hi-IN", "Block printing, third generation.", True),
    "anjali": ("Anjali Sharma", "FEMALE", date(1999, 4, 27), "hi-IN", "Marine biologist, Kochi.", True),
    "rohan": ("Rohan Sharma", "MALE", date(2003, 6, 18), None, "", False),
    "sarla": ("Sarla Sharma", "FEMALE", date(1946, 10, 9), None, "", False),
    # Friends, in none of the families.
    "farah": ("Farah Siddiqui", "FEMALE", date(1997, 12, 2), "en-IN", "Shares a studio wall with Ananya. Film cameras.", True),
    "joel": ("Joel D'Souza", "MALE", date(1998, 2, 11), "en-IN", "Weekend cyclist, weekday accountant.", True),
}
FRIENDS = [("farah", "ananya", "ACCEPTED"), ("karthik", "farah", "ACCEPTED"), ("farah", "anjali", "ACCEPTED"),
           ("joel", "ananya", "PENDING")]
FAMILIES = {
    "iyer": ("Iyer Family", "Srirangam, Chennai and wherever Karthik is", "kamala", [
        "suresh", "raghavan", "radha", "ananya", "karthik", "venkat", "latha", "arjun", "meenakshi", "diya", "nila"], [
        ("raghavan", "SPOUSE_OF", "kamala"), ("raghavan", "PARENT_OF", "suresh"), ("kamala", "PARENT_OF", "suresh"),
        ("raghavan", "PARENT_OF", "venkat"), ("kamala", "PARENT_OF", "venkat"), ("raghavan", "PARENT_OF", "meenakshi"),
        ("kamala", "PARENT_OF", "meenakshi"), ("suresh", "SPOUSE_OF", "radha"), ("suresh", "PARENT_OF", "ananya"),
        ("radha", "PARENT_OF", "ananya"), ("suresh", "PARENT_OF", "karthik"), ("radha", "PARENT_OF", "karthik"),
        ("venkat", "SPOUSE_OF", "latha"), ("venkat", "PARENT_OF", "arjun"), ("latha", "PARENT_OF", "arjun"),
        ("arjun", "SPOUSE_OF", "diya"), ("meenakshi", "ADOPTIVE_PARENT_OF", "nila")]),
    "menon": ("Menon Tharavad", "Everyone from the Thrissur house", "rajeev", [
        "ammini", "madhavan", "radha", "deepa", "ananya", "karthik"], [
        ("madhavan", "SPOUSE_OF", "ammini"), ("madhavan", "PARENT_OF", "radha"), ("ammini", "PARENT_OF", "radha"),
        ("madhavan", "PARENT_OF", "deepa"), ("ammini", "PARENT_OF", "deepa"), ("madhavan", "PARENT_OF", "rajeev"),
        ("ammini", "PARENT_OF", "rajeev"), ("radha", "PARENT_OF", "ananya"), ("radha", "PARENT_OF", "karthik")]),
    "sharma": ("Sharma Parivar", "Jaipur, Kochi and a lot of cloth", "vikram", ["deepa", "anjali", "sarla", "rohan"], [
        ("sarla", "PARENT_OF", "vikram"), ("vikram", "SPOUSE_OF", "deepa"), ("vikram", "PARENT_OF", "anjali"),
        ("deepa", "PARENT_OF", "anjali"), ("vikram", "PARENT_OF", "rohan"), ("deepa", "PARENT_OF", "rohan")]),
}


# ---------------------------------------------------------------- illustrations (drawn here, so nobody's photo is used)
W, H = 1440, 1080


def _sky(top, bottom):
    ramp = Image.linear_gradient("L").resize((W, H))
    return Image.composite(Image.new("RGB", (W, H), bottom), Image.new("RGB", (W, H), top), ramp)


def _ridge(d, base, height, freq, phase, colour):
    pts = [(x, base - height * (math.sin(x / W * freq + phase) + 0.4 * math.sin(x / W * freq * 2.7 + phase * 2)))
           for x in range(0, W + 20, 20)]
    d.polygon([*pts, (W, H), (0, H)], fill=colour)


def hills():
    im = _sky("#f7b267", "#f4845f")
    d = ImageDraw.Draw(im)
    d.ellipse((930, 250, 1130, 450), fill="#fff1d0")
    for i, c in enumerate(("#c8553d", "#8f3f52", "#588157", "#3a5a40", "#22382a")):
        _ridge(d, 560 + i * 105, 70 - i * 6, 5 + i, i * 1.7, c)
    for row in range(5):
        for x in range(-40, W, 74):
            y = 985 + row * 24 + 12 * math.sin(x / 90)
            d.ellipse((x + row * 20, y, x + row * 20 + 60, y + 30), fill="#4f7a4a" if (x // 74 + row) % 2 else "#5c8a55")
    return im


def kolam():
    im = Image.new("RGB", (W, H), "#8a4b34")
    d = ImageDraw.Draw(im)
    for x in range(0, W, 180):
        d.line((x, 0, x, H), fill="#7d432e", width=5)
    for y in range(0, H, 180):
        d.line((0, y, W, y), fill="#7d432e", width=5)
    cx, cy, white = W / 2, H / 2, "#fffaf0"
    for r, n, amp, col in ((430, 16, 46, white), (330, 16, 40, "#ffd166"), (235, 8, 46, white), (130, 8, 34, "#f28482")):
        pts = [(cx + (r + amp * math.sin(n * t / 180 * math.pi)) * math.cos(t / 180 * math.pi),
                cy + (r + amp * math.sin(n * t / 180 * math.pi)) * math.sin(t / 180 * math.pi)) for t in range(361)]
        d.line(pts, fill=col, width=11, joint="curve")
        for k in range(n):
            a = 2 * math.pi * k / n
            x, y = cx + r * math.cos(a), cy + r * math.sin(a)
            d.ellipse((x - 11, y - 11, x + 11, y + 11), fill=white)
    d.ellipse((cx - 40, cy - 40, cx + 40, cy + 40), fill="#ffd166")
    return im


def sadya():
    im = Image.new("RGB", (W, H), "#6b3f2a")
    d = ImageDraw.Draw(im)
    for y in range(0, H, 90):
        d.line((0, y, W, y + 8), fill="#613824", width=4)
    d.ellipse((60, 170, 1380, 910), fill="#3f8f4f")
    d.line((90, 540, 1350, 540), fill="#9bd17f", width=12)
    for x in range(150, 1320, 46):
        d.line((x, 540, x + 60, 270), fill="#4a9d5b", width=3)
        d.line((x, 540, x + 60, 810), fill="#4a9d5b", width=3)
    d.ellipse((520, 570, 930, 830), fill="#fffdf5")
    d.ellipse((640, 620, 810, 740), fill="#e9a23b")
    for x, y, r, c in ((260, 400, 66, "#f4d35e"), (420, 340, 60, "#e76f51"), (580, 310, 62, "#fff3c4"),
                       (745, 300, 58, "#7a9e3b"), (905, 315, 62, "#d9822b"), (1060, 350, 58, "#b23a48"),
                       (1200, 420, 54, "#f7ede2"), (330, 680, 62, "#c98b4a"), (1090, 700, 68, "#f2c14e")):
        d.ellipse((x - r, y - r * 0.8, x + r, y + r * 0.8), fill=c)
    return im


def rain():
    im = _sky("#4a6572", "#93b5a6")
    d = ImageDraw.Draw(im)
    for i, c in enumerate(("#6f9a86", "#4f7f69", "#376350")):
        _ridge(d, 640 + i * 90, 40, 7 + i, i, c)
    d.polygon([(430, 560), (720, 380), (1010, 560)], fill="#9c4a2f")
    d.rectangle((480, 560, 960, 820), fill="#f3e3c7")
    for x in (530, 660, 880):
        d.rectangle((x, 610, x + 26, 820), fill="#7b4a2d")
    d.rectangle((730, 640, 830, 820), fill="#5b3420")
    d.rectangle((580, 650, 640, 720), fill="#ffd88a")
    for x in (170, 1230):
        d.line((x, 860, x + 40, 420), fill="#5a4632", width=22)
        for a in range(200, 345, 24):
            d.line((x + 40, 420, x + 40 + 190 * math.cos(math.radians(a)), 420 + 130 * math.sin(math.radians(a)) + 40),
                   fill="#2f5d45", width=16)
    d.rectangle((0, 880, W, H), fill="#5f8f86")
    for i in range(420):
        x, y = (i * 397) % W, (i * 211) % H
        d.line((x, y, x - 9, y + 40), fill="#cfe3e0", width=2)
    return im


def lamps():
    im = _sky("#1d1438", "#5b2a5e")
    glow = Image.new("RGB", (W, H), "#000000")
    g, d = ImageDraw.Draw(glow), ImageDraw.Draw(im)
    spots = [(150 + i * 190, 800 - (i % 2) * 130) for i in range(7)] + [(245 + i * 190, 560 - (i % 2) * 90) for i in range(6)]
    for x, y in spots:
        g.ellipse((x - 85, y - 140, x + 85, y + 30), fill="#c8681e")
    im = Image.blend(im, Image.composite(glow, im, glow.convert("L").filter(ImageFilter.GaussianBlur(50))), 0.75)
    d = ImageDraw.Draw(im)
    for x, y in spots:
        d.pieslice((x - 62, y - 40, x + 62, y + 62), 0, 180, fill="#b5532d")
        d.ellipse((x - 62, y - 4, x + 62, y + 24), fill="#8c3b1f")
        d.polygon([(x - 17, y), (x, y - 80), (x + 17, y)], fill="#ffd166")
        d.ellipse((x - 17, y - 24, x + 17, y + 10), fill="#ffb347")
    return im


def reef():
    im = _sky("#0f7c90", "#07384d")
    d = ImageDraw.Draw(im)
    for i, c in enumerate(("#e76f51", "#f4a261", "#e9c46a", "#d65a78", "#8e6fc1", "#f28482")):
        x = 110 + i * 230
        for k in range(-3, 4):
            a = math.radians(-90 + k * 17)
            d.line((x, 1040, x + 260 * math.cos(a), 1040 + (250 + 40 * (i % 3)) * math.sin(a)), fill=c, width=26)
            d.ellipse((x + 260 * math.cos(a) - 24, 1016 + (250 + 40 * (i % 3)) * math.sin(a),
                       x + 260 * math.cos(a) + 24, 1064 + (250 + 40 * (i % 3)) * math.sin(a)), fill=c)
    for i in range(13):
        x, y = 90 + (i * 331) % 1250, 170 + (i * 173) % 420
        d.ellipse((x, y, x + 78, y + 38), fill="#ffd166")
        d.polygon([(x + 70, y + 19), (x + 108, y - 2), (x + 108, y + 40)], fill="#ffb703")
        d.ellipse((x + 12, y + 11, x + 20, y + 19), fill="#07384d")
    return im


PICTURES = {
    "hills": (hills, "Illustration of tea-covered hills at sunset"),
    "kolam": (kolam, "Illustration of a white and yellow kolam on red tiles"),
    "sadya": (sadya, "Illustration of a sadya served on a banana leaf"),
    "rain": (rain, "Illustration of a tiled-roof house in the monsoon"),
    "lamps": (lamps, "Illustration of rows of lit clay lamps at night"),
    "reef": (reef, "Illustration of yellow fish above a coral reef"),
}


def ago(days: float, hour: int | None = None, minute: int = 0) -> datetime:
    t = NOW - timedelta(days=days)
    if hour is not None:
        t = t.replace(hour=hour, minute=minute, second=0, microsecond=0)
    return min(t, NOW - timedelta(minutes=3))


def ahead(days: int, hour: int, minute: int = 0) -> datetime:
    return (NOW + timedelta(days=days)).replace(hour=hour, minute=minute, second=0, microsecond=0)


def username(name: str) -> str:
    return name.lower().replace(" ", ".").replace("'", "")


def email(key: str) -> str:
    return f"{key}@{CONFIG['domain']}"

# Written by hand for the demo, so these can be read in English without a Sarvam key.
IN_ENGLISH = {
    "சாப்பிட்டாயா?": ("ta-IN", "Have you eaten?"),
    "ஆமாம், வராண்டா உள்ள வீடு நல்லது. தாத்தாவுக்கு பிடிக்கும்.": ("ta-IN", "Yes, the house with the veranda is good. Thatha will like it."),
    "എല്ലാവരും വരണം.": ("ml-IN", "Everyone must come."),
    "മോളേ, മാങ്ങ അച്ചാർ ഇട്ടു. നിനക്ക് ഒരു കുപ്പി മാറ്റിവച്ചിട്ടുണ്ട്.": ("ml-IN", "I've made mango pickle, dear. I've kept a jar aside for you."),
}


class Seed:
    def __init__(self, db):
        self.db, self.p, self.u, self.f = db, {}, {}, {}

    async def people(self):
        pw = hash_password(CONFIG["password"])
        for key, (name, gender, born, lang, bio, account) in PEOPLE.items():
            if key == "raghavan":  # his birthday is always coming up
                soon = TODAY + timedelta(days=12)
                born = date(1944, soon.month, min(soon.day, 28))
            uid = uuid.uuid4() if account else None
            if account:
                self.db.add(User(id=uid, email=email(key), password_hash=pw, email_verified_at=NOW, birth_date=born))
                await self.db.flush()
                profile = UserProfile(user_id=uid, display_name=name, username=username(name), bio=bio, preferred_language=lang, communication_language=lang,
                                      languages_chosen=True, onboarded=True)
                self.db.add(profile)
                self.db.add(ConsentRecord(subject_id=uid, scope="CHAT_TRANSLATION", purposes=["CHAT_TRANSLATION"], status="ACTIVE"))
                self.db.add(PrivacySettings(user_id=uid, findable=True,
                                            discoverable=key in ("ananya", "anjali", "deepa", "karthik")))
                self.u[key] = uid
                if key in LOOKS:
                    await self.db.flush()
                    profile.avatar_media_id = await self.keep(portrait(key), key, f"Drawn portrait of {name}", key, SIZE, SIZE)
            person = Person(id=uuid.uuid4(), user_id=uid, display_name=name, gender=gender, birth_date=born,
                            is_deceased=key == "madhavan")
            self.db.add(person)
            self.p[key] = person
        await self.db.flush()

    async def friends(self):
        self.db.add_all([Friendship(id=uuid.uuid4(), requester_id=self.u[a], addressee_id=self.u[b], status=status,
                                    responded_at=NOW if status == "ACCEPTED" else None) for a, b, status in FRIENDS])
        await self.db.flush()

    async def families(self):
        for key, (name, about, admin, members, edges) in FAMILIES.items():
            fam = await create_family(self.db, self.u[admin], self.p[admin], name, about, "FULL")
            self.f[key] = fam
            for m in members:
                await add_member(self.db, fam, self.p[m])
            for a, kind, b in edges:
                e = RelationshipClaim(id=uuid.uuid4(), family_network_id=fam.id, from_person_id=self.p[a].id,
                                      to_person_id=self.p[b].id, type=kind, verification_status="VERIFIED",
                                      created_by=self.u[admin], verified_by=self.u[admin])
                self.db.add(e)
                await enqueue(self.db, "graph.sync", {"kind": "edge", "id": e.id})
        await self.db.flush()

    async def picture(self, name: str, owner: str) -> uuid.UUID:
        draw, alt = PICTURES[name]
        return await self.keep(draw(), name, alt, owner, W, H)

    async def keep(self, im: Image.Image, name: str, alt: str, owner: str, width: int, height: int) -> uuid.UUID:
        mid, key = uuid.uuid4(), f"media/{uuid.uuid4().hex}"
        full, thumb = io.BytesIO(), io.BytesIO()
        im.save(full, "WEBP", quality=86)
        small = im.copy()
        small.thumbnail((640, 640))
        small.save(thumb, "WEBP", quality=80)
        await storage.write(key, full.getvalue(), "image/webp")
        await storage.write(key + "-thumb", thumb.getvalue(), "image/webp")
        self.db.add(MediaAsset(id=mid, owner_id=self.u[owner], object_key=key, thumb_key=key + "-thumb", kind="IMAGE",
                               content_type="image/webp", file_name=f"{name}.webp", size_bytes=full.tell(), width=width,
                               height=height, description=alt, status="READY"))
        await self.db.flush()
        return mid

    async def post(self, author, body, when, fams=(), only=(), pics=(), kind="UPDATE", hearts=(), comments=()):
        p = Post(id=uuid.uuid4(), author_id=self.u[author], body=body, type=kind, created_at=when)
        self.db.add(p)
        await self.db.flush()
        self.db.add_all([PostAudience(post_id=p.id, family_network_id=self.f[f].id) for f in fams])
        self.db.add_all([PostAudience(post_id=p.id, user_id=self.u[o]) for o in only])
        for i, name in enumerate(pics):
            self.db.add(PostMedia(post_id=p.id, media_id=await self.picture(name, author), position=i))
        for who, emoji in hearts:
            self.db.add(Reaction(user_id=self.u[who], target_type="POST", target_id=p.id, emoji=emoji))
        for i, (who, text) in enumerate(comments, 1):
            c = Comment(id=uuid.uuid4(), post_id=p.id, author_id=self.u[who], body=text,
                        created_at=min(when + timedelta(minutes=23 * i), NOW))
            self.db.add(c)
        await enqueue(self.db, "index", {"type": "POST", "id": p.id})
        return p

    async def chat(self, conv: Conversation, lines, allow_ai=()):
        """lines: (sender, body, when). Everyone who isn't the protagonist has read everything."""
        for sender, body, when in sorted(lines, key=lambda x: x[2]):
            conv.last_seq += 1
            conv.last_message_at = when
            m = Message(id=uuid.uuid4(), conversation_id=conv.id, seq=conv.last_seq, sender_id=self.u[sender],
                        kind="TEXT", body=body, created_at=when)
            self.db.add(m)
            if body in IN_ENGLISH:
                await self.db.flush()
                source, text = IN_ENGLISH[body]
                self.db.add(MessageTranslation(message_id=m.id, language="en-IN", source_language=source, text=text))
            await enqueue(self.db, "index", {"type": "MESSAGE", "id": m.id})
        await self.db.flush()
        await self.db.execute(update(ConversationMember).where(ConversationMember.conversation_id == conv.id).values(
            last_read_seq=conv.last_seq, last_delivered_seq=conv.last_seq))
        for who in allow_ai:
            await self.db.execute(update(ConversationMember).where(
                ConversationMember.conversation_id == conv.id, ConversationMember.user_id == self.u[who]).values(
                ai_consent=True))

    async def unread(self, conv: Conversation, who: str, n: int):
        await self.db.execute(update(ConversationMember).where(
            ConversationMember.conversation_id == conv.id, ConversationMember.user_id == self.u[who]).values(
            last_read_seq=conv.last_seq - n))

    async def family_chat(self, key: str) -> Conversation:
        return await self.db.scalar(select(Conversation).where(Conversation.family_network_id == self.f[key].id,
                                                               Conversation.type == "FAMILY"))

    async def event(self, fam, by, title, text, when, kind="GATHERING", place="", yes=(), all_day=False):
        e = FamilyEvent(id=uuid.uuid4(), family_network_id=self.f[fam].id, created_by=self.u[by], title=title,
                        description=text, kind=kind, location=place, starts_at=when, all_day=all_day)
        self.db.add(e)
        await self.db.flush()
        self.db.add_all([EventRsvp(event_id=e.id, user_id=self.u[y], response="YES") for y in yes])
        await enqueue(self.db, "index", {"type": "EVENT", "id": e.id})

    async def story(self, fam, narrator, by, title, category, lang, text, year=None, tags=(), picture=None, days=30):
        s = Story(id=uuid.uuid4(), family_network_id=self.f[fam].id, created_by=self.u[by],
                  narrator_person_id=self.p[narrator].id, title=title, category=category, language=lang,
                  original_text=text, era_year=year, created_at=ago(days))
        self.db.add(s)
        await self.db.flush()
        self.db.add_all([StoryTag(story_id=s.id, person_id=self.p[t].id) for t in {narrator, *tags}])
        if picture:
            self.db.add(StoryMedia(story_id=s.id, media_id=await self.picture(picture, by), role="PHOTO"))
        await enqueue(self.db, "index", {"type": "STORY", "id": s.id})

    async def recorded_call(self, conv: Conversation):
        """A call that both people agreed to record. The transcript is a labelled fixture; there is no audio."""
        a, k, when = self.u["ananya"], self.u["kamala"], ago(9, 19, 30)
        call = Call(id=uuid.uuid4(), conversation_id=conv.id, initiated_by=a, kind="AUDIO", status="ENDED",
                    room_name=f"demo-{uuid.uuid4().hex}", started_at=when, answered_at=when + timedelta(seconds=9),
                    ended_at=when + timedelta(minutes=11), recording_requested_by=a,
                    recording_purpose="Remembering what we talked about")
        self.db.add(call)
        await self.db.flush()
        consents = {}
        for u in (a, k):
            self.db.add(CallParticipant(call_id=call.id, user_id=u, status="LEFT", joined_at=when, left_at=call.ended_at))
            for scope in ("AUDIO_RECORDING", "TRANSCRIPTION", "AI_MEMORY", "HEALTH_MEMORY"):
                c = ConsentRecord(id=uuid.uuid4(), subject_id=u, scope=scope, context_type="CALL", context_id=call.id,
                                  purposes=[scope], issued_at=when)
                self.db.add(c)
                consents[u, scope] = c.id
        t = CallTranscript(id=uuid.uuid4(), call_id=call.id, language="en-IN", source="DEMO_FIXTURE")
        self.db.add(t)
        await self.db.flush()
        at = 9_000
        for who, text in (
            (k, "Ananya! I was just telling Thatha you would call."),
            (a, "Paatti, how is the knee? Did you see the doctor?"),
            (k, "I have the check-up on Monday. Latha is taking me. Don't worry so much."),
            (a, "Tell me how it goes. I'll call you after the check-up, promise."),
            (k, "And the photos from the old house on Sannidhi Street. You said you would scan them."),
            (a, "I will send you the scanned photos before Thatha's birthday."),
            (k, "I have started writing down the vatha kuzhambu recipe also. My handwriting is terrible now."),
            (a, "Then I'll type it with you. Let's do one recipe every week."),
            (k, "Good. Eat properly. Not only those delivery boxes."),
        ):
            length = 1200 + len(text) * 60
            seg = TranscriptSegment(id=uuid.uuid4(), transcript_id=t.id, speaker_id=who, start_ms=at,
                                    end_ms=at + length, text=text)
            self.db.add(seg)
            await enqueue(self.db, "index", {"type": "TRANSCRIPT", "id": seg.id})
            at += length + 700
        for kind, content, excerpt, score, due, sensitive in (
            ("COMMITMENT", "You promised to send Kamala the scanned photos of the Sannidhi Street house before Raghavan's "
             "birthday.", "I will send you the scanned photos before Thatha's birthday.", 0.95, 11, False),
            ("HEALTH_UPDATE", "Kamala had a knee check-up with Latha. You said you'd ask how it went.",
             "I have the check-up on Monday. Latha is taking me.", 0.9, 0, True),
            ("FOLLOW_UP", "Kamala is writing down her vatha kuzhambu recipe. You offered to type one recipe with her "
             "every week.", "Then I'll type it with you. Let's do one recipe every week.", 0.7, 4, False),
        ):
            m = Memory(id=uuid.uuid4(), owner_user_id=a, related_person_ids=[self.p["kamala"].id], memory_type=kind,
                       content=content, importance_score=score, extraction_confidence=0.92, created_at=ago(9, 20),
                       follow_up_date=TODAY + timedelta(days=due),
                       consent_id=consents[a, "HEALTH_MEMORY" if sensitive else "AI_MEMORY"],
                       expires_at=NOW + timedelta(days=81) if sensitive else None)
            self.db.add(m)
            await self.db.flush()
            self.db.add(MemorySource(memory_id=m.id, source_type="CALL", source_id=call.id, source_timestamp=when,
                                     excerpt=excerpt))
            await enqueue(self.db, "index", {"type": "MEMORY", "id": m.id})

    async def content(self):
        iyer, menon, sharma = ("iyer",), ("menon",), ("sharma",)
        await self.post("arjun", "We have keys! The housewarming is on Wednesday morning. Amma has already rearranged a "
                        "kitchen that has nothing in it. Come hungry.", ago(1, 20, 10), iyer, kind="MILESTONE",
                        pics=("lamps",), hearts=(("ananya", "❤️"), ("kamala", "🙏"), ("suresh", "❤️"), ("karthik", "🎉")),
                        comments=(("ananya", "On the first train. Is there a chair yet?"),
                                  ("venkat", "There is one chair. I have reserved it.")))
        await self.post("kamala", "இன்று காலை கோலம். நிலா எனக்கு உதவி செய்தாள்.", ago(2, 7, 15), iyer, pics=("kolam",),
                        hearts=(("ananya", "❤️"), ("radha", "😍"), ("meenakshi", "❤️"), ("latha", "👏")),
                        comments=(("meenakshi", "She has been practising on my floor with rice flour ever since."),))
        await self.post("latha", "Kamala Amma's knee check-up went well. Physiotherapy twice a week, short walks, and "
                        "strictly no climbing up to the loft for the big brass vessels.", ago(2.6, 18, 40), iyer,
                        hearts=(("suresh", "🙏"), ("ananya", "❤️")),
                        comments=(("kamala", "The loft is not that high."), ("suresh", "Amma. No.")))
        await self.post("karthik", "Last exam done. Sleeping until the trip. Do not call before noon.", ago(3, 16, 5),
                        ("iyer", "menon"), hearts=(("ananya", "😂"), ("radha", "❤️"), ("rajeev", "👍")))
        await self.post("ammini", "ഇന്ന് നല്ല മഴയായിരുന്നു. മുറ്റത്തെ മാവ് നിറയെ പൂത്തു.", ago(1.3, 17, 30), menon,
                        pics=("rain",), hearts=(("radha", "❤️"), ("deepa", "😢"), ("ananya", "❤️")),
                        comments=(("deepa", "I can smell this picture from Jaipur."),))
        await self.post("rajeev", "Sadya headcount for the family lunch: tell me by Friday. Amma is making palada and will "
                        "not be talked out of it.", ago(4, 12, 20), menon, pics=("sadya",), kind="ANNOUNCEMENT",
                        hearts=(("ananya", "😍"), ("karthik", "🙌")),
                        comments=(("radha", "Four from Chennai."), ("karthik", "I count as two.")))
        await self.post("meenakshi", "Found the 1978 album. Thatha has sideburns. This is not a drill.", ago(6, 21), iyer,
                        hearts=(("venkat", "😂"), ("ananya", "😂"), ("arjun", "😂")))
        await self.post("suresh", "Coonoor tickets are booked for all eleven of us. The toy train is confirmed too.",
                        ago(5, 9, 45), iyer, pics=("hills",), kind="ANNOUNCEMENT",
                        hearts=(("ananya", "🎉"), ("latha", "❤️"), ("raghavan", "👍")))
        await self.post("vikram", "नई छपाई तैयार है। माँ ने रंग चुने, हमेशा की तरह।", ago(2, 11), sharma,
                        hearts=(("deepa", "❤️"), ("anjali", "😍")))
        await self.post("anjali", "Two weeks on the reef survey. More fish than cousins, but only just.", ago(3, 19),
                        sharma, pics=("reef",), hearts=(("deepa", "❤️"), ("vikram", "👏")))
        await self.post("ananya", "Looking for everyone's favourite photo of Thatha for a birthday surprise. Don't tell "
                        "him!", ago(3, 21, 30), only=("arjun", "meenakshi", "karthik", "venkat"),
                        hearts=(("meenakshi", "👍"),))

        chat = await self.family_chat("iyer")
        chat.april_enabled = True
        await self.chat(chat, [
            ("suresh", "Trip dates are fixed. We leave on the Friday night train.", ago(5, 10)),
            ("latha", "Do we need two cars from Mettupalayam?", ago(5, 10, 12)),
            ("arjun", "Three. Venkat uncle packs for a month.", ago(5, 10, 15)),
            ("venkat", "I pack for all outcomes.", ago(5, 10, 21)),
            ("ananya", "I'll book the homestay in Coonoor. The one with the big veranda?", ago(4, 20, 5)),
            ("kamala", "ஆமாம், வராண்டா உள்ள வீடு நல்லது. தாத்தாவுக்கு பிடிக்கும்.", ago(4, 20, 9)),
            ("suresh", "Yes, that one. We agreed on two nights there and one in Ooty.", ago(4, 20, 14)),
            ("meenakshi", "Nila wants to know if the toy train has a window for each person.", ago(3, 18)),
            ("raghavan", "It does. I checked in 1981.", ago(3, 18, 6)),
            ("latha", "Please bring warm clothes, it was 9 degrees last night.", ago(1, 21)),
            ("arjun", "Housewarming starts at 9 sharp. Amma means 8.", ago(0.4)),
        ], allow_ai=("suresh", "latha", "arjun", "ananya", "kamala", "raghavan", "meenakshi"))
        await self.unread(chat, "ananya", 2)
        chat = await self.family_chat("menon")
        await self.chat(chat, [
            ("rajeev", "Amma wants all the grandchildren here for the lunch.", ago(4, 12, 30)),
            ("ammini", "എല്ലാവരും വരണം.", ago(4, 12, 41)),
            ("radha", "We'll come straight from Coonoor.", ago(4, 13)),
            ("deepa", "I'm trying to get leave. Tell her I'm trying.", ago(2, 9, 30)),
        ], allow_ai=("rajeev", "radha"))
        dm = await direct_conversation(self.db, self.u["ananya"], self.u["kamala"])
        await self.chat(dm, [
            ("kamala", "சாப்பிட்டாயா?", ago(6, 20, 30)),
            ("ananya", "Yes Paatti. Actual food. From an actual stove.", ago(6, 20, 34)),
            ("kamala", "Send photo.", ago(6, 20, 35)),
            ("ananya", "How are the knee exercises going?", ago(1, 19)),
            ("kamala", "Doctor says ten minutes. I am doing eight. Don't tell Latha.", ago(1, 19, 11)),
        ], allow_ai=("ananya", "kamala"))
        await self.unread(dm, "ananya", 1)
        await self.recorded_call(dm)
        dm = await direct_conversation(self.db, self.u["ananya"], self.u["suresh"])
        await self.chat(dm, [
            ("suresh", "Train ticket for Friday is in your email.", ago(5, 9, 50)),
            ("ananya", "Got it, thank you Appa.", ago(5, 10, 2)),
            ("suresh", "Karthik says you are thinking of leaving the job. When were you going to tell me?", ago(1, 21, 10)),
            ("ananya", "I was going to tell you properly, not over text.", ago(1, 21, 14)),
            ("suresh", "You never tell me anything until it is already decided.", ago(1, 21, 17)),
            ("ananya", "Appa that's not fair. You always do this.", ago(1, 21, 18)),
            ("suresh", "Fine. Do what you want.", ago(1, 21, 31)),
        ], allow_ai=("ananya", "suresh"))
        await self.db.execute(update(PrivacySettings).where(PrivacySettings.user_id == self.u["ananya"]).values(
            conflict_checkins=True))
        # The check-in itself isn't seeded: April has to notice this one through the same job as in a real chat.
        await enqueue(self.db, "chat.settled", {"conversation_id": dm.id})
        for who, lines in {
            "radha": [("radha", "Veena class got cancelled. I have an evening free after eleven years.", ago(2, 17, 5)),
                      ("ananya", "Play something for me when I call!", ago(2, 17, 20)),
                      ("radha", "The new thillana is almost ready. Call on Sunday.", ago(2, 17, 24))],
            "karthik": [("karthik", "Did you tell Appa about the job yet", ago(3, 22, 10)),
                        ("ananya", "Not yet. Please don't say anything", ago(3, 22, 12)),
                        ("karthik", "ok ok", ago(3, 22, 13))],
            "ammini": [("ammini", "മോളേ, മാങ്ങ അച്ചാർ ഇട്ടു. നിനക്ക് ഒരു കുപ്പി മാറ്റിവച്ചിട്ടുണ്ട്.", ago(12, 11, 15)),
                       ("ananya", "Ammamma! Save me two please", ago(12, 11, 40))],
            "raghavan": [("raghavan", "Eight letters, 'the old family house'. Ends in D.", ago(24, 8, 30)),
                         ("ananya", "THARAVAD! Ammamma's side wins this one, Thatha", ago(24, 9, 2))],
            "deepa": [("deepa", "If I get leave, will you come to the station? Like when you were small.", ago(8, 20, 10)),
                      ("ananya", "Obviously. With a banner.", ago(8, 20, 30))],
        }.items():
            dm = await direct_conversation(self.db, self.u["ananya"], self.u[who])
            await self.chat(dm, lines, allow_ai=("ananya", who))
        dm = await direct_conversation(self.db, self.u["ananya"], self.u["arjun"])
        await self.chat(dm, [
            ("arjun", "Can you design a small card for the housewarming?", ago(2, 13)),
            ("ananya", "Sending tonight. What's the new address?", ago(2, 13, 20)),
            ("arjun", "14 Lake View Road, second floor. The door is very orange.", ago(2, 13, 22)),
        ], allow_ai=("ananya", "arjun"))

        days = (2 - TODAY.weekday()) % 7 or 7  # next Wednesday, as the posts say
        await self.event("iyer", "arjun", "Arjun and Diya's housewarming", "Pooja at 9, lunch at 12.30.",
                         ahead(days, 9), place="14 Lake View Road, Chennai", yes=("ananya", "suresh", "venkat", "latha"))
        await self.event("iyer", "meenakshi", "Thatha's birthday lunch", "Surprise album at dessert. Keep it quiet.",
                         ahead(12, 12, 30), "BIRTHDAY", "Srirangam", ("ananya", "suresh"))
        await self.event("iyer", "suresh", "Family trip to Coonoor", "Friday night train, toy train on Saturday. Two "
                         "nights in Coonoor, one in Ooty.", ahead(22, 21), "TRIP", "Coonoor", ("ananya", "latha", "raghavan"))
        await self.event("menon", "rajeev", "Family lunch at the tharavad", "Ammini is cooking. Bring boxes.",
                         ahead(26, 12), place="Thrissur", yes=("radha", "ananya", "karthik"))
        await self.event("sharma", "vikram", "Block printing day for the cousins", "Old clothes, please.", ahead(15, 10),
                         place="Jaipur workshop", yes=("anjali",))

        await self.story("iyer", "raghavan", "meenakshi", "The house on Sannidhi Street", "CHILDHOOD", "en-IN",
                         "We were nine people in three rooms, and the front step was the tenth. Every evening my father "
                         "sat there and the whole street came to him with their letters, because he could read English.\n\n"
                         "When I passed my teacher's exam he did not say anything. He moved over on the step and made room "
                         "for me. The next person who came with a letter, he pointed at me.\n\nThe house was sold in 1986. "
                         "I still walk that way to the temple. The step is still there.", 1958, ("suresh",), days=40)
        await self.story("iyer", "kamala", "ananya", "வத்தக் குழம்பு", "FAMILY_RECIPE", "ta-IN",
                         "இது என் அம்மாவின் சமையல் குறிப்பு.\n\nஒரு எலுமிச்சை அளவு புளியை ஊற வைக்கவும். நல்லெண்ணெயில் கடுகு, "
                         "வெந்தயம், சுண்டைக்காய் வத்தல் வறுக்கவும். சாம்பார் பொடி இரண்டு கரண்டி சேர்க்கவும். புளித் தண்ணீர் ஊற்றி "
                         "எண்ணெய் பிரியும் வரை கொதிக்க விடவும்.\n\nஅவசரம் வேண்டாம். மெதுவாகக் கொதித்தால்தான் சுவை.",
                         1965, ("ananya",), days=7)
        await self.story("menon", "ammini", "radha", "വെള്ളപ്പൊക്കത്തിലെ വള്ളം", "PERSONAL_EXPERIENCE", "ml-IN",
                         "അന്ന് മൂന്ന് ദിവസം മഴ നിന്നില്ല. വീടിന്റെ മുറ്റം മുഴുവൻ വെള്ളം.\n\nഎന്റെ അച്ഛൻ ഒരു വള്ളം കൊണ്ടുവന്നു. "
                         "ഞങ്ങൾ കുട്ടികൾ സ്കൂളിൽ പോയത് ആ വള്ളത്തിലാണ്. എനിക്ക് പേടിയില്ലായിരുന്നു. പുസ്തകം നനയുമോ എന്നായിരുന്നു പേടി.",
                         1961, ("radha",), "rain", 55)
        await self.story("iyer", "raghavan", "raghavan", "Why we light one extra lamp", "CULTURAL_TRADITION", "en-IN",
                         "Your great-grandmother always lit one lamp more than the number of people in the house. The extra "
                         "one is for whoever is travelling. When Suresh went to the Gulf for two years she lit it every "
                         "single evening, and scolded anyone who called it superstition.\n\nSo when you light the lamps in "
                         "your own flat, count, and then add one.", 1994, ("suresh", "ananya"), "lamps", 21)

        self.db.add(Reminder(user_id=self.u["ananya"], person_id=self.p["raghavan"].id, due_at=ahead(9, 18),
                             text="Order Thatha's album before the birthday"))
        await self.db.flush()


async def remove_existing(db) -> None:
    users = list(await db.scalars(select(User.id).where(User.email.in_([email(k) for k in PEOPLE]))))
    fams = list(await db.scalars(select(FamilyNetwork.id).where(FamilyNetwork.created_by.in_(users))))
    keys = (await db.execute(select(MediaAsset.object_key, MediaAsset.thumb_key).where(
        MediaAsset.owner_id.in_(users)))).all()
    from elora.models import FamilyMembership, SearchDocument
    persons = list(await db.scalars(select(Person.id).where(
        Person.id.in_(select(FamilyMembership.person_id).where(FamilyMembership.family_network_id.in_(fams))))))
    for f in fams:
        await enqueue(db, "graph.sync", {"kind": "family", "id": f})
    for p in persons:
        await enqueue(db, "graph.sync", {"kind": "person", "id": p})
    dms = select(ConversationMember.conversation_id).where(ConversationMember.user_id.in_(users))
    mine = [("POST", select(Post.id).where(Post.author_id.in_(users))),
            ("MESSAGE", select(Message.id).where(Message.sender_id.in_(users))),
            ("STORY", select(Story.id).where(Story.family_network_id.in_(fams))),
            ("EVENT", select(FamilyEvent.id).where(FamilyEvent.family_network_id.in_(fams))),
            ("MEMORY", select(Memory.id).where(Memory.owner_user_id.in_(users))),
            ("TRANSCRIPT", select(TranscriptSegment.id).where(TranscriptSegment.speaker_id.in_(users)))]
    for kind, ids in mine:
        await db.execute(delete(SearchDocument).where(SearchDocument.source_type == kind,
                                                      SearchDocument.source_id.in_(ids)))
    await db.execute(delete(Conversation).where(Conversation.id.in_(dms), Conversation.type == "DIRECT"))
    await db.execute(delete(FamilyNetwork).where(FamilyNetwork.id.in_(fams)))
    await db.execute(delete(Person).where(Person.id.in_(persons)))
    await db.execute(delete(User).where(User.id.in_(users)))
    await db.commit()
    await storage.delete(*[k for row in keys for k in row])


async def drain() -> int:
    done = 0
    while ids := await jobs.claim_ready():
        for i in ids:
            await jobs.process(i)
        done += len(ids)
    return done


async def main(reset: bool) -> int:
    if get_settings().elora_env == "production":
        print("Refusing to create demo accounts with a published password in production.")
        return 1
    await storage.ensure_bucket()
    await ensure_schema()
    async with session() as db:
        exists = await db.scalar(select(func.count()).select_from(User).where(User.email == email("ananya")))
        if exists and not reset:
            print("Demo data is already there. Use --reset to recreate it.")
            return 0
        if exists:
            await remove_existing(db)
        seed = Seed(db)
        await seed.people()
        await seed.families()
        await seed.friends()
        await seed.content()
        await db.commit()
    done = await drain()
    async with session() as db:
        stuck = await db.scalar(select(func.count()).select_from(OutboxEvent).where(OutboxEvent.status != "DONE",
                                                                                   OutboxEvent.attempts > 0))
    print(f"Created {len(PEOPLE)} people in {len(FAMILIES)} families; processed {done} background jobs"
          + (f", {stuck} still finishing in the worker" if stuck else "") + ".")
    print(f"Sign in as {email('ananya')} (password in database/seeds/demo_accounts.json).")
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--reset", action="store_true")
    sys.exit(asyncio.run(main(ap.parse_args().reset)))
