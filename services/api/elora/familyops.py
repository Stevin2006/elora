"""Membership changes, shared by family routes, invitations, profile claims and the demo seed."""
import uuid

from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from .infra import enqueue
from .models import (
    Conversation,
    ConversationMember,
    FamilyMembership,
    FamilyNetwork,
    FamilyRequest,
    Memory,
    Person,
    PersonPreference,
    RelationshipClaim,
    Reminder,
    Story,
    StoryTag,
)
from .security import now


async def create_family(db: AsyncSession, user_id: uuid.UUID, person: Person, name: str, description: str = "",
                        policy: str = "FROM_JOIN") -> FamilyNetwork:
    fam = FamilyNetwork(id=uuid.uuid4(), name=name, description=description, created_by=user_id,
                        chat_history_policy=policy)
    db.add(fam)
    await db.flush()
    db.add(Conversation(type="FAMILY", title=name, family_network_id=fam.id, created_by=user_id))
    await db.flush()
    await add_member(db, fam, person, role="ADMIN")
    return fam


async def add_member(db: AsyncSession, fam: FamilyNetwork, person: Person, role: str = "MEMBER") -> None:
    await db.execute(insert(FamilyMembership).values(
        id=uuid.uuid4(), family_network_id=fam.id, person_id=person.id, user_id=person.user_id, role=role,
    ).on_conflict_do_update(index_elements=["family_network_id", "person_id"],
                            set_={"status": "ACTIVE", "user_id": person.user_id, "left_at": None, "joined_at": now()}))
    if person.user_id:
        conv = await db.scalar(select(Conversation).where(Conversation.family_network_id == fam.id,
                                                          Conversation.type == "FAMILY"))
        start = conv.last_seq if fam.chat_history_policy == "FROM_JOIN" else 0
        await db.execute(insert(ConversationMember).values(
            conversation_id=conv.id, user_id=person.user_id, visible_from_seq=start, last_read_seq=conv.last_seq,
        ).on_conflict_do_update(index_elements=["conversation_id", "user_id"],
                                set_={"left_at": None, "visible_from_seq": start, "last_read_seq": conv.last_seq}))
    await enqueue(db, "graph.sync", {"kind": "person", "id": person.id})


async def remove_member(db: AsyncSession, membership: FamilyMembership, status: str) -> None:
    """Ends access to the family chat and to every subgroup of that family in the same transaction."""
    membership.status, membership.left_at, membership.role = status, now(), "MEMBER"
    if membership.user_id:
        convs = select(Conversation.id).where(Conversation.family_network_id == membership.family_network_id)
        await db.execute(update(ConversationMember).where(
            ConversationMember.user_id == membership.user_id, ConversationMember.conversation_id.in_(convs),
            ConversationMember.left_at.is_(None)).values(left_at=now(), ai_consent=False, call_consent=False))
    await enqueue(db, "graph.sync", {"kind": "person", "id": membership.person_id})


async def claim_person(db: AsyncSession, user_id: uuid.UUID, target: Person) -> Person:
    """Merge an unclaimed profile into the user's own person node, moving its edges and memberships."""
    mine = await db.scalar(select(Person).where(Person.user_id == user_id))
    if mine.gender == "UNSPECIFIED":
        mine.gender = target.gender
    mine.birth_date = mine.birth_date or target.birth_date
    old = target.id
    for e in list(await db.scalars(select(RelationshipClaim).where(
            (RelationshipClaim.from_person_id == old) | (RelationshipClaim.to_person_id == old)))):
        a = mine.id if e.from_person_id == old else e.from_person_id
        b = mine.id if e.to_person_id == old else e.to_person_id
        clash = a == b or await db.scalar(select(RelationshipClaim.id).where(
            RelationshipClaim.family_network_id == e.family_network_id, RelationshipClaim.from_person_id == a,
            RelationshipClaim.to_person_id == b, RelationshipClaim.type == e.type))
        if clash:
            await db.delete(e)
        else:
            e.from_person_id, e.to_person_id = a, b
        await enqueue(db, "graph.sync", {"kind": "edge", "id": e.id})
    await db.flush()
    for m in list(await db.scalars(select(FamilyMembership).where(FamilyMembership.person_id == old))):
        fam = await db.get(FamilyNetwork, m.family_network_id)
        await db.delete(m)
        await db.flush()
        await add_member(db, fam, mine)
    await db.execute(update(Story).where(Story.narrator_person_id == old).values(narrator_person_id=mine.id))
    await db.execute(update(Reminder).where(Reminder.person_id == old).values(person_id=mine.id))
    for tag in list(await db.scalars(select(StoryTag.story_id).where(StoryTag.person_id == old))):
        await db.execute(insert(StoryTag).values(story_id=tag, person_id=mine.id).on_conflict_do_nothing())
    for mem in await db.scalars(select(Memory).where(Memory.related_person_ids.contains([old]))):
        mem.related_person_ids = [mine.id if p == old else p for p in mem.related_person_ids]
    await db.execute(update(FamilyRequest).where(FamilyRequest.anchor_person_id == old).values(anchor_person_id=mine.id))
    await db.execute(delete(PersonPreference).where(PersonPreference.person_id == old))
    await db.delete(target)
    await enqueue(db, "graph.sync", {"kind": "person", "id": old})
    await db.flush()
    return mine
