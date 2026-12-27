"""PostgreSQL schema. PostgreSQL is authoritative for identity, membership, permission and consent.

Neo4j holds a projection of `persons` and `relationship_claims`, synchronised through `outbox_events`.
"""
import uuid
from datetime import date, datetime
from datetime import time as clock
from typing import Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Computed,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    Time,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, TSVECTOR, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from .config import get_settings

EMBEDDING_DIM = get_settings().embedding_dimension


class Base(DeclarativeBase):
    type_annotation_map = {
        uuid.UUID: UUID(as_uuid=True),
        datetime: DateTime(timezone=True),
        date: Date,
        dict[str, Any]: JSONB,
        list[str]: ARRAY(String),
        list[uuid.UUID]: ARRAY(UUID(as_uuid=True)),
    }


def pk():
    return mapped_column(primary_key=True, default=uuid.uuid4)


def fk(target: str, *, null: bool = False, on: str = "CASCADE", index: bool = True, unique: bool = False):
    return mapped_column(ForeignKey(target, ondelete=on), nullable=null, index=index and not unique, unique=unique)


def now_col():
    return mapped_column(server_default=func.now())


def s(length: int = 40, default: str | None = None, null: bool = False):
    return mapped_column(String(length), default=default, server_default=default, nullable=null)


def flag(default: bool = False):
    return mapped_column(Boolean, default=default, server_default=text("true" if default else "false"))


# ---------------------------------------------------------------- identity
class User(Base):
    __tablename__ = "users"
    id: Mapped[uuid.UUID] = pk()
    email: Mapped[str | None] = mapped_column(String(254), unique=True)
    phone: Mapped[str | None] = mapped_column(String(20), unique=True)
    password_hash: Mapped[str | None] = mapped_column(String(255))
    email_verified_at: Mapped[datetime | None]
    phone_verified_at: Mapped[datetime | None]
    birth_date: Mapped[date | None]
    status: Mapped[str] = s(20, "ACTIVE")
    demo_id: Mapped[uuid.UUID | None] = mapped_column(index=True)  # one visitor's private copy of the invented family
    created_at: Mapped[datetime] = now_col()
    __table_args__ = (CheckConstraint("email is not null or phone is not null", name="user_has_login"),)


class UserProfile(Base):
    __tablename__ = "user_profiles"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    display_name: Mapped[str] = s(80)
    username: Mapped[str] = mapped_column(String(30), unique=True)  # lower case; how strangers find me
    bio: Mapped[str] = mapped_column(String(300), default="", server_default="")
    avatar_media_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("media_assets.id", ondelete="SET NULL"))
    preferred_language: Mapped[str] = s(10, "en-IN")  # menus and buttons
    communication_language: Mapped[str] = s(10, "en-IN")  # April, and what chats are translated into
    second_language: Mapped[str | None] = mapped_column(String(10))  # also understood and spoken by April Voice
    auto_translate_text: Mapped[bool] = flag(True)  # what others write; off means only when asked
    auto_translate_voice: Mapped[bool] = flag(True)  # the same for voice messages
    languages_chosen: Mapped[bool] = flag()
    time_zone: Mapped[str] = s(60, "Asia/Kolkata")
    onboarded: Mapped[bool] = flag()


class PrivacySettings(Base):
    __tablename__ = "privacy_settings"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    discoverable: Mapped[bool] = flag()  # may appear in relationship paths to people outside my networks
    findable: Mapped[bool] = flag()  # people who aren't relatives may find me by my exact username
    show_presence: Mapped[bool] = flag(True)
    read_receipts: Mapped[bool] = flag(True)
    ai_use_posts: Mapped[bool] = flag(True)  # April may read my posts when answering people who can see them
    emotion_adaptation: Mapped[bool] = flag()
    conflict_checkins: Mapped[bool] = flag()
    reminders_enabled: Mapped[bool] = flag(True)
    max_nudges_per_day: Mapped[int] = mapped_column(Integer, default=3, server_default="3")
    quiet_start: Mapped[int] = mapped_column(Integer, default=21, server_default="21")  # local hour
    quiet_end: Mapped[int] = mapped_column(Integer, default=8, server_default="8")


class UserDevice(Base):
    __tablename__ = "user_devices"
    id: Mapped[uuid.UUID] = pk()
    user_id: Mapped[uuid.UUID] = fk("users.id")
    platform: Mapped[str] = s(20)
    push_token: Mapped[str] = mapped_column(String(400), unique=True)
    session_id: Mapped[uuid.UUID | None] = fk("auth_sessions.id", null=True)  # signing out silences the phone
    created_at: Mapped[datetime] = now_col()


class AuthSession(Base):
    __tablename__ = "auth_sessions"
    id: Mapped[uuid.UUID] = pk()
    user_id: Mapped[uuid.UUID] = fk("users.id")
    refresh_hash: Mapped[str] = mapped_column(String(64), unique=True)
    previous_hash: Mapped[str | None] = mapped_column(String(64), index=True)  # reuse detection
    user_agent: Mapped[str] = mapped_column(String(200), default="", server_default="")
    created_at: Mapped[datetime] = now_col()
    last_used_at: Mapped[datetime] = now_col()
    expires_at: Mapped[datetime]
    revoked_at: Mapped[datetime | None]


class OtpChallenge(Base):
    __tablename__ = "otp_challenges"
    id: Mapped[uuid.UUID] = pk()
    identifier: Mapped[str] = mapped_column(String(254), index=True)
    purpose: Mapped[str] = s(20)  # VERIFY | LOGIN | RECOVER
    code_hash: Mapped[str] = s(64)
    attempts: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    expires_at: Mapped[datetime]
    consumed_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = now_col()


class UserBlock(Base):
    __tablename__ = "user_blocks"
    blocker_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    blocked_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    created_at: Mapped[datetime] = now_col()


class Friendship(Base):
    """One row per pair. DECLINED stays, so a refused request can't be sent again straight away."""

    __tablename__ = "friendships"
    id: Mapped[uuid.UUID] = pk()
    requester_id: Mapped[uuid.UUID] = fk("users.id")
    addressee_id: Mapped[uuid.UUID] = fk("users.id")
    status: Mapped[str] = s(10, "PENDING")  # PENDING | ACCEPTED | DECLINED
    created_at: Mapped[datetime] = now_col()
    responded_at: Mapped[datetime | None]
    __table_args__ = (
        Index("uq_friend_pair", func.least(requester_id, addressee_id), func.greatest(requester_id, addressee_id),
              unique=True),
        CheckConstraint("requester_id <> addressee_id", name="friend_not_self"),
    )


class Report(Base):
    __tablename__ = "reports"
    id: Mapped[uuid.UUID] = pk()
    reporter_id: Mapped[uuid.UUID] = fk("users.id")
    target_type: Mapped[str] = s(20)
    target_id: Mapped[uuid.UUID]
    reason: Mapped[str] = mapped_column(String(500))
    status: Mapped[str] = s(20, "OPEN")
    created_at: Mapped[datetime] = now_col()


# ---------------------------------------------------------------- families and graph
class FamilyNetwork(Base):
    __tablename__ = "family_networks"
    id: Mapped[uuid.UUID] = pk()
    name: Mapped[str] = s(80)
    description: Mapped[str] = mapped_column(String(300), default="", server_default="")
    created_by: Mapped[uuid.UUID | None] = fk("users.id", null=True, on="SET NULL")
    # NEW members see the family chat from the moment they join, or its full history.
    chat_history_policy: Mapped[str] = s(20, "FROM_JOIN")
    created_at: Mapped[datetime] = now_col()


class Person(Base):
    """A node in the family tree. `user_id` is null until a relative claims the profile."""

    __tablename__ = "persons"
    id: Mapped[uuid.UUID] = pk()
    user_id: Mapped[uuid.UUID | None] = fk("users.id", null=True, on="SET NULL", unique=True)
    display_name: Mapped[str] = s(80)
    gender: Mapped[str] = s(12, "UNSPECIFIED")
    birth_date: Mapped[date | None]
    is_deceased: Mapped[bool] = flag()
    created_by: Mapped[uuid.UUID | None] = fk("users.id", null=True, on="SET NULL")
    created_at: Mapped[datetime] = now_col()


class FamilyMembership(Base):
    __tablename__ = "family_memberships"
    id: Mapped[uuid.UUID] = pk()
    family_network_id: Mapped[uuid.UUID] = fk("family_networks.id")
    person_id: Mapped[uuid.UUID] = fk("persons.id")
    user_id: Mapped[uuid.UUID | None] = fk("users.id", null=True)
    role: Mapped[str] = s(12, "MEMBER")  # ADMIN | MEMBER
    status: Mapped[str] = s(12, "ACTIVE")  # ACTIVE | LEFT | REMOVED
    joined_at: Mapped[datetime] = now_col()
    left_at: Mapped[datetime | None]
    __table_args__ = (
        UniqueConstraint("family_network_id", "person_id"),
        Index("ix_membership_user_status", "user_id", "status"),
    )


class FamilyInvitation(Base):
    __tablename__ = "family_invitations"
    id: Mapped[uuid.UUID] = pk()
    family_network_id: Mapped[uuid.UUID] = fk("family_networks.id")
    invited_by: Mapped[uuid.UUID] = fk("users.id")
    person_id: Mapped[uuid.UUID | None] = fk("persons.id", null=True)  # profile this link may claim
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    contact: Mapped[str | None] = mapped_column(String(254))  # when set, only this verified email/phone may accept
    max_uses: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    uses: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    expires_at: Mapped[datetime]
    revoked_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = now_col()


class FamilyRequest(Base):
    """Someone in this family asked a relative, who has an account but isn't in it, to join. Nothing opens until they
    accept. One row per person and family; DECLINED stays, so they aren't asked again straight away."""

    __tablename__ = "family_requests"
    id: Mapped[uuid.UUID] = pk()
    family_network_id: Mapped[uuid.UUID] = fk("family_networks.id")
    requester_id: Mapped[uuid.UUID] = fk("users.id")
    user_id: Mapped[uuid.UUID] = fk("users.id")  # who is asked
    anchor_person_id: Mapped[uuid.UUID] = fk("persons.id")  # they are this relative's <relation>
    relation: Mapped[str] = s(20)
    is_private: Mapped[bool] = flag()
    status: Mapped[str] = s(10, "PENDING")  # PENDING | ACCEPTED | DECLINED
    created_at: Mapped[datetime] = now_col()
    responded_at: Mapped[datetime | None]
    __table_args__ = (UniqueConstraint("family_network_id", "user_id"),)


class RelationshipClaim(Base):
    """Canonical graph edge. Kinship beyond these types is always derived, never stored."""

    __tablename__ = "relationship_claims"
    id: Mapped[uuid.UUID] = pk()
    family_network_id: Mapped[uuid.UUID] = fk("family_networks.id")
    from_person_id: Mapped[uuid.UUID] = fk("persons.id")
    to_person_id: Mapped[uuid.UUID] = fk("persons.id")
    type: Mapped[str] = s(24)
    provenance: Mapped[str] = s(24, "MEMBER_STATED")
    verification_status: Mapped[str] = s(12, "UNVERIFIED")  # UNVERIFIED | VERIFIED | DISPUTED
    visibility: Mapped[str] = s(12, "NETWORK")  # NETWORK | PRIVATE
    created_by: Mapped[uuid.UUID | None] = fk("users.id", null=True, on="SET NULL")
    verified_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = now_col()
    __table_args__ = (
        UniqueConstraint("family_network_id", "from_person_id", "to_person_id", "type"),
        CheckConstraint("from_person_id <> to_person_id", name="no_self_edge"),
        CheckConstraint(
            "type in ('PARENT_OF','ADOPTIVE_PARENT_OF','STEP_PARENT_OF','GUARDIAN_OF','SPOUSE_OF',"
            "'SIBLING_OF','HALF_SIBLING_OF')",
            name="canonical_edge_type",
        ),
    )


class RelationshipSyncEvent(Base):
    __tablename__ = "relationship_sync_events"
    id: Mapped[uuid.UUID] = pk()
    entity_type: Mapped[str] = s(20)
    entity_id: Mapped[uuid.UUID] = mapped_column(index=True)
    action: Mapped[str] = s(12)
    synced_at: Mapped[datetime] = now_col()


class OutboxEvent(Base):
    """Transactional outbox: written in the same transaction as the change it announces."""

    __tablename__ = "outbox_events"
    id: Mapped[uuid.UUID] = pk()
    topic: Mapped[str] = s(40)
    payload: Mapped[dict[str, Any]]
    dedupe_key: Mapped[str | None] = mapped_column(String(200), unique=True)
    status: Mapped[str] = s(12, "PENDING")  # PENDING | DISPATCHED | DONE | FAILED
    attempts: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    last_error: Mapped[str | None] = mapped_column(String(300))
    available_at: Mapped[datetime] = now_col()
    created_at: Mapped[datetime] = now_col()
    __table_args__ = (Index("ix_outbox_ready", "status", "available_at"),)


# ---------------------------------------------------------------- media and feed
class MediaAsset(Base):
    __tablename__ = "media_assets"
    id: Mapped[uuid.UUID] = pk()
    owner_id: Mapped[uuid.UUID] = fk("users.id")
    object_key: Mapped[str] = mapped_column(String(200), unique=True)
    thumb_key: Mapped[str | None] = mapped_column(String(200))
    kind: Mapped[str] = s(12)  # IMAGE | VIDEO | AUDIO | DOCUMENT
    content_type: Mapped[str] = s(80)
    file_name: Mapped[str] = mapped_column(String(200), default="", server_default="")
    size_bytes: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")
    width: Mapped[int | None]
    height: Mapped[int | None]
    duration_ms: Mapped[int | None]
    description: Mapped[str] = mapped_column(String(500), default="", server_default="")
    status: Mapped[str] = s(12, "UPLOADING")  # UPLOADING | PROCESSING | READY | REJECTED
    created_at: Mapped[datetime] = now_col()


class Post(Base):
    __tablename__ = "posts"
    id: Mapped[uuid.UUID] = pk()
    author_id: Mapped[uuid.UUID] = fk("users.id", index=False)
    type: Mapped[str] = s(16, "UPDATE")  # UPDATE | ANNOUNCEMENT | MILESTONE | BIRTHDAY | ANNIVERSARY | STORY
    body: Mapped[str] = mapped_column(Text, default="", server_default="")
    story_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("stories.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = now_col()
    edited_at: Mapped[datetime | None]
    deleted_at: Mapped[datetime | None]
    __table_args__ = (Index("ix_posts_time", "created_at", "id"), Index("ix_posts_author", "author_id", "created_at"))


class PostAudience(Base):
    __tablename__ = "post_audiences"
    id: Mapped[uuid.UUID] = pk()
    post_id: Mapped[uuid.UUID] = fk("posts.id")
    family_network_id: Mapped[uuid.UUID | None] = fk("family_networks.id", null=True)
    user_id: Mapped[uuid.UUID | None] = fk("users.id", null=True)
    __table_args__ = (
        CheckConstraint("(family_network_id is null) <> (user_id is null)", name="one_audience_target"),
    )


class PostMedia(Base):
    __tablename__ = "post_media"
    post_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("posts.id", ondelete="CASCADE"), primary_key=True)
    media_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("media_assets.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    position: Mapped[int] = mapped_column(Integer, default=0)


class PostMention(Base):
    __tablename__ = "post_mentions"
    post_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("posts.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)


class Comment(Base):
    __tablename__ = "comments"
    id: Mapped[uuid.UUID] = pk()
    post_id: Mapped[uuid.UUID] = fk("posts.id")
    author_id: Mapped[uuid.UUID] = fk("users.id")
    parent_id: Mapped[uuid.UUID | None] = fk("comments.id", null=True)
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = now_col()
    deleted_at: Mapped[datetime | None]


class Reaction(Base):
    __tablename__ = "reactions"
    id: Mapped[uuid.UUID] = pk()
    user_id: Mapped[uuid.UUID] = fk("users.id")
    target_type: Mapped[str] = s(12)  # POST | COMMENT | MESSAGE
    target_id: Mapped[uuid.UUID]
    emoji: Mapped[str] = s(16)
    created_at: Mapped[datetime] = now_col()
    __table_args__ = (
        UniqueConstraint("user_id", "target_type", "target_id"),
        Index("ix_reactions_target", "target_type", "target_id"),
    )


class SavedStory(Base):
    __tablename__ = "saved_stories"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    story_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("stories.id", ondelete="CASCADE"), primary_key=True)
    created_at: Mapped[datetime] = now_col()


class SavedPost(Base):
    __tablename__ = "saved_posts"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    post_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("posts.id", ondelete="CASCADE"), primary_key=True)
    created_at: Mapped[datetime] = now_col()


# ---------------------------------------------------------------- messaging and calls
class Conversation(Base):
    __tablename__ = "conversations"
    id: Mapped[uuid.UUID] = pk()
    type: Mapped[str] = s(16)  # DIRECT | FAMILY | GROUP
    title: Mapped[str | None] = mapped_column(String(80))
    family_network_id: Mapped[uuid.UUID | None] = fk("family_networks.id", null=True)
    direct_key: Mapped[str | None] = mapped_column(String(80), unique=True)
    april_enabled: Mapped[bool] = flag()  # may members summon @April here
    last_seq: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")
    last_message_at: Mapped[datetime | None]
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = now_col()
    __table_args__ = (
        Index("uq_family_conversation", "family_network_id", unique=True, postgresql_where=text("type = 'FAMILY'")),
    )


class ConversationMember(Base):
    __tablename__ = "conversation_members"
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("conversations.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    role: Mapped[str] = s(12, "MEMBER")
    visible_from_seq: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")
    last_read_seq: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")
    last_delivered_seq: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")
    # Author-level consent: April may read messages *I* send here. Off until I switch it on.
    ai_consent: Mapped[bool] = flag()
    # My own side of calls here is written down for April. Never says anything about the other person's side.
    call_consent: Mapped[bool] = flag()
    muted: Mapped[bool] = flag()
    # Translate what others write here by itself. Empty follows my general choice in UserProfile.
    auto_translate_text: Mapped[bool | None]
    auto_translate_voice: Mapped[bool | None]
    joined_at: Mapped[datetime] = now_col()
    left_at: Mapped[datetime | None]
    __table_args__ = (Index("ix_conv_member_user", "user_id", "left_at"),)


class Message(Base):
    __tablename__ = "messages"
    id: Mapped[uuid.UUID] = pk()
    conversation_id: Mapped[uuid.UUID] = fk("conversations.id", index=False)
    seq: Mapped[int] = mapped_column(BigInteger)
    sender_id: Mapped[uuid.UUID | None] = fk("users.id", null=True, on="SET NULL")  # null: April or system
    kind: Mapped[str] = s(12, "TEXT")  # TEXT | MEDIA | VOICE | POLL | EVENT | SYSTEM | APRIL | CALL
    body: Mapped[str] = mapped_column(Text, default="", server_default="")
    data: Mapped[dict[str, Any]] = mapped_column(default=dict, server_default="{}")
    reply_to_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("messages.id", ondelete="SET NULL"))
    client_id: Mapped[str | None] = mapped_column(String(64))
    pinned_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = now_col()
    edited_at: Mapped[datetime | None]
    deleted_at: Mapped[datetime | None]
    __table_args__ = (
        UniqueConstraint("conversation_id", "seq"),
        UniqueConstraint("sender_id", "client_id"),
    )


class MessageAttachment(Base):
    __tablename__ = "message_attachments"
    message_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("messages.id", ondelete="CASCADE"), primary_key=True)
    media_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("media_assets.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    position: Mapped[int] = mapped_column(Integer, default=0)


class MessageTranslation(Base):
    """One message in one reader's language. Empty text means it was already in that language."""

    __tablename__ = "message_translations"
    id: Mapped[uuid.UUID] = pk()
    message_id: Mapped[uuid.UUID] = fk("messages.id", index=False)
    language: Mapped[str] = mapped_column(String(10))
    source_language: Mapped[str] = mapped_column(String(10))
    transcript: Mapped[str] = mapped_column(Text, default="", server_default="")  # what was said, for voice messages
    text: Mapped[str] = mapped_column(Text, default="", server_default="")
    media_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("media_assets.id", ondelete="SET NULL"))
    voice: Mapped[str | None] = mapped_column(String(8))  # CLONED | STOCK
    created_at: Mapped[datetime] = now_col()
    __table_args__ = (UniqueConstraint("message_id", "language"),)


class TranslationRequest(Base):
    """A reader asked for this one message, although they don't have messages translated by themselves."""

    __tablename__ = "translation_requests"
    message_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("messages.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True)
    created_at: Mapped[datetime] = now_col()


class PollVote(Base):
    __tablename__ = "poll_votes"
    message_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("messages.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    option: Mapped[int]


class Call(Base):
    __tablename__ = "calls"
    id: Mapped[uuid.UUID] = pk()
    conversation_id: Mapped[uuid.UUID] = fk("conversations.id")
    initiated_by: Mapped[uuid.UUID | None] = fk("users.id", null=True, on="SET NULL")
    kind: Mapped[str] = s(8)  # AUDIO | VIDEO
    status: Mapped[str] = s(12, "RINGING")  # RINGING | ACTIVE | ENDED | MISSED | DECLINED
    room_name: Mapped[str] = mapped_column(String(80), unique=True)
    started_at: Mapped[datetime] = now_col()
    answered_at: Mapped[datetime | None]
    ended_at: Mapped[datetime | None]
    recording_requested_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    recording_purpose: Mapped[str | None] = mapped_column(String(200))


class CallParticipant(Base):
    __tablename__ = "call_participants"
    call_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("calls.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True)
    status: Mapped[str] = s(12, "RINGING")  # RINGING | JOINED | DECLINED | LEFT | MISSED
    joined_at: Mapped[datetime | None]
    left_at: Mapped[datetime | None]


class CallRecording(Base):
    """One participant's own track. Per-speaker tracks give exact speaker attribution."""

    __tablename__ = "call_recordings"
    id: Mapped[uuid.UUID] = pk()
    call_id: Mapped[uuid.UUID] = fk("calls.id")
    speaker_id: Mapped[uuid.UUID] = fk("users.id")
    media_id: Mapped[uuid.UUID | None] = fk("media_assets.id", null=True)
    offset_ms: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    status: Mapped[str] = s(12, "RECORDED")
    created_at: Mapped[datetime] = now_col()


class CallTranscript(Base):
    __tablename__ = "call_transcripts"
    id: Mapped[uuid.UUID] = pk()
    call_id: Mapped[uuid.UUID] = fk("calls.id", unique=True)
    language: Mapped[str | None] = mapped_column(String(10))
    source: Mapped[str] = s(16, "SARVAM")  # SARVAM | DEMO_FIXTURE
    status: Mapped[str] = s(12, "READY")
    created_at: Mapped[datetime] = now_col()


class TranscriptSegment(Base):
    __tablename__ = "transcript_segments"
    id: Mapped[uuid.UUID] = pk()
    transcript_id: Mapped[uuid.UUID] = fk("call_transcripts.id")
    speaker_id: Mapped[uuid.UUID | None] = fk("users.id", null=True, on="SET NULL")
    recording_id: Mapped[uuid.UUID | None] = fk("call_recordings.id", null=True)
    start_ms: Mapped[int]
    end_ms: Mapped[int]
    text: Mapped[str] = mapped_column(Text)


# ---------------------------------------------------------------- consent and voice
class ConsentRecord(Base):
    """Append-and-revoke ledger. Each row grants exactly one scope in one context."""

    __tablename__ = "consent_records"
    id: Mapped[uuid.UUID] = pk()
    subject_id: Mapped[uuid.UUID] = fk("users.id")  # the person whose data or voice it is
    scope: Mapped[str] = s(30)
    context_type: Mapped[str] = s(16, "GENERAL")  # CALL | VOICE_PROFILE | GENERAL
    context_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    recipient_ids: Mapped[list[uuid.UUID]] = mapped_column(default=list, server_default="{}")
    purposes: Mapped[list[str]] = mapped_column(default=list, server_default="{}")
    challenge_text: Mapped[str | None] = mapped_column(Text)
    challenge_nonce: Mapped[str | None] = mapped_column(String(64))
    challenge_expires_at: Mapped[datetime | None]
    challenge_transcript: Mapped[str | None] = mapped_column(Text)
    verification_results: Mapped[dict[str, Any]] = mapped_column(default=dict, server_default="{}")
    artifact_key: Mapped[str | None] = mapped_column(String(200))  # encrypted object
    consent_version: Mapped[str] = s(12, "2026-12")
    status: Mapped[str] = s(12, "ACTIVE")  # PENDING | ACTIVE | REVOKED | EXPIRED | REJECTED
    issued_at: Mapped[datetime] = now_col()
    expires_at: Mapped[datetime | None]
    revoked_at: Mapped[datetime | None]
    __table_args__ = (Index("ix_consent_lookup", "subject_id", "scope", "status"),)


class VoiceProfile(Base):
    __tablename__ = "voice_profiles"
    id: Mapped[uuid.UUID] = pk()
    owner_id: Mapped[uuid.UUID] = fk("users.id", unique=True)
    status: Mapped[str] = s(12, "ARCHIVE_ONLY")  # ARCHIVE_ONLY | ENROLLED | REVOKED
    language: Mapped[str] = s(10, "en-IN")
    provider: Mapped[str | None] = mapped_column(String(20))
    provider_voice_encrypted: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = now_col()


class VoiceSample(Base):
    __tablename__ = "voice_samples"
    id: Mapped[uuid.UUID] = pk()
    voice_profile_id: Mapped[uuid.UUID] = fk("voice_profiles.id")
    media_id: Mapped[uuid.UUID] = fk("media_assets.id")
    label: Mapped[str] = mapped_column(String(120), default="", server_default="")
    created_at: Mapped[datetime] = now_col()


class VoiceAuthorization(Base):
    __tablename__ = "voice_authorizations"
    id: Mapped[uuid.UUID] = pk()
    voice_profile_id: Mapped[uuid.UUID] = fk("voice_profiles.id")
    recipient_id: Mapped[uuid.UUID] = fk("users.id")
    purpose: Mapped[str] = s(24)  # VOICE_SIMULATION | VOICE_LEGACY
    consent_id: Mapped[uuid.UUID] = fk("consent_records.id")
    created_at: Mapped[datetime] = now_col()
    __table_args__ = (UniqueConstraint("voice_profile_id", "recipient_id", "purpose"),)


# ---------------------------------------------------------------- memory, events, reminders
# A date on any of these is a plan worth offering for the calendar.
DATED = ("EVENT", "LIFE_UPDATE", "COMMITMENT", "HEALTH_UPDATE", "PERSONAL_MILESTONE")


class Memory(Base):
    __tablename__ = "memories"
    id: Mapped[uuid.UUID] = pk()
    owner_user_id: Mapped[uuid.UUID] = fk("users.id", index=False)
    related_person_ids: Mapped[list[uuid.UUID]] = mapped_column(default=list, server_default="{}")
    family_network_id: Mapped[uuid.UUID | None] = fk("family_networks.id", null=True)
    memory_type: Mapped[str] = s(24)
    content: Mapped[str] = mapped_column(Text)
    structured_metadata: Mapped[dict[str, Any]] = mapped_column(default=dict, server_default="{}")
    importance_score: Mapped[float] = mapped_column(Float, default=0.5, server_default="0.5")
    extraction_confidence: Mapped[float] = mapped_column(Float, default=1.0, server_default="1.0")
    event_date: Mapped[date | None]
    event_time: Mapped[clock | None] = mapped_column(Time)  # only when an hour was actually said
    follow_up_date: Mapped[date | None]
    status: Mapped[str] = s(12, "ACTIVE")  # ACTIVE|RESOLVED|OUTDATED|DISPUTED|EXPIRED|DELETED
    visibility_scope: Mapped[str] = s(12, "OWNER")
    consent_id: Mapped[uuid.UUID | None] = fk("consent_records.id", null=True, on="SET NULL")
    calendar_answered: Mapped[bool] = flag()  # taken off its owner's calendar, or shared as a family event
    created_at: Mapped[datetime] = now_col()
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())
    expires_at: Mapped[datetime | None]
    __table_args__ = (Index("ix_memories_owner", "owner_user_id", "status"),)


class MemorySource(Base):
    __tablename__ = "memory_sources"
    id: Mapped[uuid.UUID] = pk()
    memory_id: Mapped[uuid.UUID] = fk("memories.id")
    source_type: Mapped[str] = s(16)  # CALL | MESSAGE | POST | STORY | MANUAL
    source_id: Mapped[uuid.UUID] = mapped_column(index=True)
    source_timestamp: Mapped[datetime]
    excerpt: Mapped[str] = mapped_column(String(300), default="", server_default="")


class SearchDocument(Base):
    """Derived retrieval index. Never an authority: every query re-joins the source tables for permission."""

    __tablename__ = "search_documents"
    id: Mapped[uuid.UUID] = pk()
    source_type: Mapped[str] = s(16)  # POST | COMMENT | MESSAGE | TRANSCRIPT | STORY | EVENT | MEMORY
    source_id: Mapped[uuid.UUID]
    content: Mapped[str] = mapped_column(Text)
    content_hash: Mapped[str] = s(64)
    source_timestamp: Mapped[datetime]
    tsv: Mapped[Any] = mapped_column(TSVECTOR, Computed("to_tsvector('simple', content)", persisted=True))
    embedding: Mapped[Any | None] = mapped_column(Vector(EMBEDDING_DIM), nullable=True)
    embedding_model: Mapped[str | None] = mapped_column(String(60))
    __table_args__ = (
        UniqueConstraint("source_type", "source_id"),
        Index("ix_search_hash", "content_hash"),
        Index("ix_search_tsv", "tsv", postgresql_using="gin"),
        Index("ix_search_trgm", "content", postgresql_using="gin", postgresql_ops={"content": "gin_trgm_ops"}),
        Index(
            "ix_search_embedding",
            "embedding",
            postgresql_using="hnsw",
            postgresql_ops={"embedding": "vector_cosine_ops"},
        ),
    )


class FamilyEvent(Base):
    __tablename__ = "family_events"
    id: Mapped[uuid.UUID] = pk()
    family_network_id: Mapped[uuid.UUID] = fk("family_networks.id", index=False)
    created_by: Mapped[uuid.UUID | None] = fk("users.id", null=True, on="SET NULL")
    title: Mapped[str] = s(120)
    description: Mapped[str] = mapped_column(Text, default="", server_default="")
    kind: Mapped[str] = s(16, "GATHERING")
    location: Mapped[str] = mapped_column(String(160), default="", server_default="")
    starts_at: Mapped[datetime]
    all_day: Mapped[bool] = flag()
    created_at: Mapped[datetime] = now_col()
    __table_args__ = (Index("ix_events_family_time", "family_network_id", "starts_at"),)


class EventRsvp(Base):
    __tablename__ = "event_rsvps"
    event_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("family_events.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    response: Mapped[str] = s(8)  # YES | NO | MAYBE


class Reminder(Base):
    __tablename__ = "reminders"
    id: Mapped[uuid.UUID] = pk()
    user_id: Mapped[uuid.UUID] = fk("users.id")
    person_id: Mapped[uuid.UUID | None] = fk("persons.id", null=True)
    text: Mapped[str] = mapped_column(String(300))
    due_at: Mapped[datetime] = mapped_column(index=True)
    repeat_days: Mapped[int | None]
    status: Mapped[str] = s(12, "SCHEDULED")  # SCHEDULED | SENT | DONE | CANCELLED
    created_at: Mapped[datetime] = now_col()


class Notification(Base):
    __tablename__ = "notifications"
    id: Mapped[uuid.UUID] = pk()
    user_id: Mapped[uuid.UUID] = fk("users.id", index=False)
    kind: Mapped[str] = s(24)
    title: Mapped[str] = mapped_column(String(160))
    body: Mapped[str] = mapped_column(String(400), default="", server_default="")
    link: Mapped[str] = mapped_column(String(200), default="", server_default="")
    is_nudge: Mapped[bool] = flag()  # April suggestions count against the user's daily limit
    dedupe_key: Mapped[str | None] = mapped_column(String(200))
    read_at: Mapped[datetime | None]
    snoozed_until: Mapped[datetime | None]
    dismissed_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = now_col()
    __table_args__ = (
        UniqueConstraint("user_id", "dedupe_key"),
        Index("ix_notifications_user", "user_id", "created_at"),
    )


class PersonPreference(Base):
    __tablename__ = "person_preferences"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    person_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("persons.id", ondelete="CASCADE"), primary_key=True)
    nudges: Mapped[bool] = flag(True)
    briefings: Mapped[bool] = flag(True)


# ---------------------------------------------------------------- heritage
class Story(Base):
    __tablename__ = "stories"
    id: Mapped[uuid.UUID] = pk()
    family_network_id: Mapped[uuid.UUID] = fk("family_networks.id")
    created_by: Mapped[uuid.UUID | None] = fk("users.id", null=True, on="SET NULL")
    narrator_person_id: Mapped[uuid.UUID | None] = fk("persons.id", null=True, on="SET NULL")
    title: Mapped[str] = s(160)
    category: Mapped[str] = s(24, "PERSONAL_EXPERIENCE")
    language: Mapped[str] = s(10, "en-IN")
    original_text: Mapped[str] = mapped_column(Text, default="", server_default="")  # author's words or transcript
    text_origin: Mapped[str] = s(12, "WRITTEN")  # WRITTEN | TRANSCRIBED
    summary: Mapped[str | None] = mapped_column(Text)  # AI generated, always labelled
    translations: Mapped[dict[str, Any]] = mapped_column(default=dict, server_default="{}")
    era_year: Mapped[int | None]
    visibility: Mapped[str] = s(12, "FAMILY")  # FAMILY | PRIVATE
    transcription_status: Mapped[str] = s(12, "NONE")  # NONE | PENDING | READY | FAILED | UNAVAILABLE
    created_at: Mapped[datetime] = now_col()
    deleted_at: Mapped[datetime | None]


class StoryMedia(Base):
    __tablename__ = "story_media"
    story_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("stories.id", ondelete="CASCADE"), primary_key=True)
    media_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("media_assets.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    role: Mapped[str] = s(12, "ORIGINAL")  # ORIGINAL recording is never altered | PHOTO


class StoryTag(Base):
    __tablename__ = "story_tags"
    story_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("stories.id", ondelete="CASCADE"), primary_key=True)
    person_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("persons.id", ondelete="CASCADE"), primary_key=True)


# ---------------------------------------------------------------- rehearsal, reconciliation, April
class SimulationSession(Base):
    __tablename__ = "simulation_sessions"
    id: Mapped[uuid.UUID] = pk()
    user_id: Mapped[uuid.UUID] = fk("users.id")
    person_id: Mapped[uuid.UUID | None] = fk("persons.id", null=True, on="SET NULL")
    mode: Mapped[str] = s(20, "TEXT_SIMULATION")
    scenario: Mapped[str] = mapped_column(Text)
    reaction_style: Mapped[str] = s(12, "QUESTIONING")
    personalized: Mapped[bool] = flag()
    consent_id: Mapped[uuid.UUID | None] = fk("consent_records.id", null=True, on="SET NULL")
    guidance: Mapped[str | None] = mapped_column(Text)
    ended_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = now_col()


class SimulationMessage(Base):
    __tablename__ = "simulation_messages"
    id: Mapped[uuid.UUID] = pk()
    session_id: Mapped[uuid.UUID] = fk("simulation_sessions.id")
    role: Mapped[str] = s(12)  # USER | SIMULATED
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = now_col()


class ConflictSignal(Base):
    __tablename__ = "conflict_signals"
    id: Mapped[uuid.UUID] = pk()
    user_id: Mapped[uuid.UUID] = fk("users.id")  # visible only to this user
    person_id: Mapped[uuid.UUID] = fk("persons.id")
    kind: Mapped[str] = s(24)
    confidence: Mapped[float] = mapped_column(Float)
    source_message_id: Mapped[uuid.UUID | None] = fk("messages.id", null=True)
    status: Mapped[str] = s(12, "OPEN")  # OPEN | DISMISSED | DISCUSSED
    created_at: Mapped[datetime] = now_col()
    __table_args__ = (UniqueConstraint("user_id", "source_message_id"),)


class MediationSession(Base):
    __tablename__ = "mediation_sessions"
    id: Mapped[uuid.UUID] = pk()
    initiator_id: Mapped[uuid.UUID] = fk("users.id")
    partner_id: Mapped[uuid.UUID] = fk("users.id")
    topic: Mapped[str] = mapped_column(String(300))
    status: Mapped[str] = s(12, "INVITED")  # INVITED | ACTIVE | DECLINED | ENDED
    turn_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    summary: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = now_col()
    ended_at: Mapped[datetime | None]


class MediationMessage(Base):
    __tablename__ = "mediation_messages"
    id: Mapped[uuid.UUID] = pk()
    session_id: Mapped[uuid.UUID] = fk("mediation_sessions.id")
    author_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))  # null: April
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = now_col()


class AprilSession(Base):
    __tablename__ = "april_sessions"
    id: Mapped[uuid.UUID] = pk()
    user_id: Mapped[uuid.UUID] = fk("users.id")
    title: Mapped[str] = s(120, "New conversation")
    mode: Mapped[str] = s(12, "TEXT")  # TEXT | VOICE | RECONNECT
    created_at: Mapped[datetime] = now_col()
    updated_at: Mapped[datetime] = now_col()


class AprilMessage(Base):
    __tablename__ = "april_messages"
    id: Mapped[uuid.UUID] = pk()
    session_id: Mapped[uuid.UUID] = fk("april_sessions.id")
    role: Mapped[str] = s(12)  # USER | ASSISTANT
    body: Mapped[str] = mapped_column(Text)
    sources: Mapped[dict[str, Any]] = mapped_column(default=dict, server_default="{}")
    meta: Mapped[dict[str, Any]] = mapped_column(default=dict, server_default="{}")
    created_at: Mapped[datetime] = now_col()


class AuditLog(Base):
    __tablename__ = "audit_logs"
    id: Mapped[uuid.UUID] = pk()
    actor_id: Mapped[uuid.UUID | None] = fk("users.id", null=True, on="SET NULL")
    action: Mapped[str] = mapped_column(String(60), index=True)
    target_type: Mapped[str | None] = mapped_column(String(30))
    target_id: Mapped[uuid.UUID | None]
    details: Mapped[dict[str, Any]] = mapped_column(default=dict, server_default="{}")  # never message content
    created_at: Mapped[datetime] = now_col()
