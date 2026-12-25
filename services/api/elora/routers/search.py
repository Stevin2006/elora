"""Search over what the reader can already open. This is ordinary search, not April: no model sees any of it."""
import uuid
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Query
from sqlalchemy import ColumnElement, or_, select

from ..authz import event_visible, message_visible, not_blocked, post_visible, story_visible
from ..deps import DB, Me
from ..infra import rate_limit
from ..models import Conversation, FamilyEvent, Message, Post, Story
from ..views import Model, UserCard, user_cards

router = APIRouter(tags=["search"])


class Hit(Model):
    kind: Literal["POST", "MESSAGE", "STORY", "EVENT"]
    id: uuid.UUID
    title: str
    excerpt: str
    author: UserCard | None
    when: datetime
    link: str


def _match(q: str, *cols) -> ColumnElement[bool]:
    return or_(*[c.icontains(q, autoescape=True) for c in cols])


def _excerpt(text: str, q: str) -> str:
    text = " ".join(text.split())
    at = max(text.casefold().find(q.casefold()) - 50, 0)
    return ("…" if at else "") + text[at:at + 180] + ("…" if len(text) > at + 180 else "")


@router.get("/search", response_model=list[Hit])
async def search(me: Me, db: DB, q: str = Query(min_length=2, max_length=60), limit: int = Query(12, ge=1, le=30)):
    await rate_limit(f"search:{me.id}", 120, 60)
    q = " ".join(q.split())
    found: list[tuple[str, uuid.UUID, str, str, uuid.UUID | None, datetime, str]] = []
    for p in await db.scalars(select(Post).where(post_visible(me.id), _match(q, Post.body))
                              .order_by(Post.created_at.desc()).limit(limit)):
        found.append(("POST", p.id, "", p.body, p.author_id, p.created_at, f"/posts/{p.id}"))
    for m, title in await db.execute(select(Message, Conversation.title).join(
            Conversation, Conversation.id == Message.conversation_id).where(
            message_visible(me.id), Message.deleted_at.is_(None), Message.kind.in_(["TEXT", "MEDIA", "POLL", "APRIL"]),
            or_(Message.sender_id.is_(None), not_blocked(me.id, Message.sender_id)), _match(q, Message.body))
            .order_by(Message.created_at.desc()).limit(limit)):
        found.append(("MESSAGE", m.id, title or "", m.body, m.sender_id, m.created_at,
                      f"/messages/{m.conversation_id}?seq={m.seq}"))
    for s in await db.scalars(select(Story).where(story_visible(me.id), _match(q, Story.title, Story.original_text))
                              .order_by(Story.created_at.desc()).limit(limit)):
        found.append(("STORY", s.id, s.title, s.original_text, s.created_by, s.created_at, f"/heritage/{s.id}"))
    for e in await db.scalars(select(FamilyEvent).where(event_visible(me.id), _match(
            q, FamilyEvent.title, FamilyEvent.description, FamilyEvent.location))
            .order_by(FamilyEvent.starts_at.desc()).limit(limit)):
        found.append(("EVENT", e.id, e.title, e.description, e.created_by, e.starts_at, "/events"))
    cards = await user_cards(db, {f[4] for f in found if f[4]})
    return [Hit(kind=k, id=i, title=t, excerpt=_excerpt(x, q), author=cards.get(a), when=w, link=ln)
            for k, i, t, x, a, w, ln in found]
