"""The single place that answers "may this user see this?".

Routers and April's retrieval both build on these SQL predicates, so an AI answer can never use a row
that the ordinary API would have refused to return.
"""
import uuid

from sqlalchemy import ColumnElement, and_, exists, false, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from .errors import forbidden, not_found
from .models import (
    ConsentRecord,
    Conversation,
    ConversationMember,
    FamilyEvent,
    FamilyMembership,
    Message,
    Person,
    Post,
    PostAudience,
    Story,
    UserBlock,
)


def family_ids(user_id: uuid.UUID):
    """Subquery of networks the user currently belongs to."""
    return select(FamilyMembership.family_network_id).where(
        FamilyMembership.user_id == user_id, FamilyMembership.status == "ACTIVE")


def not_blocked(user_id: uuid.UUID, other) -> ColumnElement[bool]:
    b = aliased(UserBlock)
    return ~exists().where(or_(and_(b.blocker_id == user_id, b.blocked_id == other),
                               and_(b.blocker_id == other, b.blocked_id == user_id)))


def post_visible(user_id: uuid.UUID) -> ColumnElement[bool]:
    a = aliased(PostAudience)
    return and_(
        Post.deleted_at.is_(None),
        or_(Post.author_id == user_id,
            exists().where(a.post_id == Post.id,
                           or_(a.user_id == user_id, a.family_network_id.in_(family_ids(user_id))))),
        not_blocked(user_id, Post.author_id),
    )


def message_visible(user_id: uuid.UUID) -> ColumnElement[bool]:
    m = aliased(ConversationMember)
    return exists().where(m.conversation_id == Message.conversation_id, m.user_id == user_id, m.left_at.is_(None),
                          Message.seq > m.visible_from_seq)


def translation_allowed(voice: bool = False) -> ColumnElement[bool]:
    """The author still lets their words be translated or, with `voice`, still lets a copy of their voice speak."""
    c = aliased(ConsentRecord)
    return exists().where(c.subject_id == Message.sender_id, c.status == "ACTIVE", c.revoked_at.is_(None),
                          c.scope == ("VOICE_TRANSLATION" if voice else "CHAT_TRANSLATION"),
                          or_(c.expires_at.is_(None), c.expires_at > func.now()))


def story_visible(user_id: uuid.UUID) -> ColumnElement[bool]:
    return and_(Story.deleted_at.is_(None),
                or_(Story.created_by == user_id,
                    and_(Story.visibility == "FAMILY", Story.family_network_id.in_(family_ids(user_id)))))


def event_visible(user_id: uuid.UUID) -> ColumnElement[bool]:
    return FamilyEvent.family_network_id.in_(family_ids(user_id))


async def require_family(db: AsyncSession, user_id: uuid.UUID, family_id: uuid.UUID,
                         admin: bool = False) -> FamilyMembership:
    m = await db.scalar(select(FamilyMembership).where(
        FamilyMembership.family_network_id == family_id, FamilyMembership.user_id == user_id,
        FamilyMembership.status == "ACTIVE"))
    if not m:
        raise not_found("Family network")
    if admin and m.role != "ADMIN":
        raise forbidden("Only a family admin can do that")
    return m


async def require_post(db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID) -> Post:
    post = await db.scalar(select(Post).where(Post.id == post_id, post_visible(user_id)))
    if not post:
        raise not_found("Post")
    return post


async def require_member(db: AsyncSession, user_id: uuid.UUID, conversation_id: uuid.UUID
                         ) -> tuple[Conversation, ConversationMember]:
    row = (await db.execute(
        select(Conversation, ConversationMember).join(
            ConversationMember, ConversationMember.conversation_id == Conversation.id).where(
            Conversation.id == conversation_id, ConversationMember.user_id == user_id,
            ConversationMember.left_at.is_(None)))).first()
    if not row:
        raise not_found("Conversation")
    return row[0], row[1]


async def member_ids(db: AsyncSession, conversation_id: uuid.UUID) -> list[uuid.UUID]:
    return list(await db.scalars(select(ConversationMember.user_id).where(
        ConversationMember.conversation_id == conversation_id, ConversationMember.left_at.is_(None))))


async def is_blocked(db: AsyncSession, a: uuid.UUID, b: uuid.UUID) -> bool:
    return bool(await db.scalar(select(UserBlock.blocker_id).where(
        or_(and_(UserBlock.blocker_id == a, UserBlock.blocked_id == b),
            and_(UserBlock.blocker_id == b, UserBlock.blocked_id == a))).limit(1)))


async def shares_family(db: AsyncSession, a: uuid.UUID, b: uuid.UUID) -> bool:
    return bool(await db.scalar(select(FamilyMembership.id).where(
        FamilyMembership.user_id == b, FamilyMembership.status == "ACTIVE",
        FamilyMembership.family_network_id.in_(family_ids(a))).limit(1)))


def person_visible(user_id: uuid.UUID) -> ColumnElement[bool]:
    """People in my networks. Cross-network people are reachable only through relationship discovery."""
    m = aliased(FamilyMembership)
    return or_(Person.user_id == user_id,
               and_(exists().where(m.person_id == Person.id, m.status == "ACTIVE",
                                   m.family_network_id.in_(family_ids(user_id))),
                    or_(Person.user_id.is_(None), not_blocked(user_id, Person.user_id))))


async def require_person(db: AsyncSession, user_id: uuid.UUID, person_id: uuid.UUID) -> Person:
    p = await db.scalar(select(Person).where(Person.id == person_id, person_visible(user_id)))
    if not p:
        raise not_found("Relative")
    return p


NOTHING = false()
