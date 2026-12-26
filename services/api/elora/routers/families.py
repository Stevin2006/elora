import uuid
from datetime import date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter
from pydantic import Field
from sqlalchemy import func, select
from sqlalchemy.orm import aliased

from ..authz import person_visible, require_family
from ..deps import DB, Me, OwnAccount
from ..errors import ApiError, conflict, forbidden, invalid, not_found
from ..familyops import add_member, claim_person, create_family, remove_member
from ..infra import audit, enqueue, publish, rate_limit
from ..models import (
    Conversation,
    FamilyInvitation,
    FamilyMembership,
    FamilyNetwork,
    Person,
    User,
    UserProfile,
)
from ..security import digest, new_token, now
from ..views import Model, Ok, PersonCard, kin_lookup, person_cards
from .auth import Identifier

router = APIRouter(prefix="/families", tags=["families"])


class FamilyIn(Model):
    name: str = Field(min_length=1, max_length=80)
    description: str = Field("", max_length=300)
    chat_history_policy: Literal["FROM_JOIN", "FULL"] = "FROM_JOIN"


class FamilyView(Model):
    id: uuid.UUID
    name: str
    description: str
    chat_history_policy: str
    role: str
    member_count: int
    conversation_id: uuid.UUID
    created_at: datetime


class MemberView(Model):
    person: PersonCard
    role: str
    joined_at: datetime


class InviteIn(Model):
    person_id: uuid.UUID | None = Field(None, description="Unclaimed profile the invited relative may claim")
    contact: Identifier | None = Field(None, description="Restrict to one verified email or phone")
    max_uses: int = Field(1, ge=1, le=50)
    expires_in_days: int = Field(7, ge=1, le=30)


class InviteOut(Model):
    id: uuid.UUID
    token: str
    expires_at: datetime


class InviteRow(Model):
    id: uuid.UUID
    person_name: str | None
    contact: str | None
    uses: int
    max_uses: int
    expires_at: datetime


class InvitePreview(Model):
    family_name: str
    invited_by: str
    claim_name: str | None
    member_count: int


class TokenIn(Model):
    token: str = Field(min_length=20, max_length=100)


class RoleIn(Model):
    role: Literal["ADMIN", "MEMBER"]


class PersonPatch(Model):
    name: str | None = Field(None, min_length=1, max_length=80)
    gender: Literal["MALE", "FEMALE", "OTHER", "UNSPECIFIED"] | None = None
    birth_date: date | None = None
    is_deceased: bool | None = None


async def _views(db: DB, user_id: uuid.UUID, family_id: uuid.UUID | None = None) -> list[FamilyView]:
    everyone = aliased(FamilyMembership)
    count = select(func.count()).select_from(everyone).where(
        everyone.family_network_id == FamilyNetwork.id, everyone.status == "ACTIVE").scalar_subquery()
    q = select(FamilyNetwork, FamilyMembership.role, count, Conversation.id).join(
        FamilyMembership, FamilyMembership.family_network_id == FamilyNetwork.id).join(
        Conversation, (Conversation.family_network_id == FamilyNetwork.id) & (Conversation.type == "FAMILY")).where(
        FamilyMembership.user_id == user_id, FamilyMembership.status == "ACTIVE").order_by(FamilyNetwork.created_at)
    if family_id:
        q = q.where(FamilyNetwork.id == family_id)
    return [FamilyView(id=f.id, name=f.name, description=f.description, chat_history_policy=f.chat_history_policy,
                       role=role, member_count=n, conversation_id=cid, created_at=f.created_at)
            for f, role, n, cid in await db.execute(q)]


@router.get("", response_model=list[FamilyView])
async def list_families(me: Me, db: DB):
    return await _views(db, me.id)


@router.post("", response_model=FamilyView, status_code=201)
async def create(body: FamilyIn, me: Me, db: DB):
    person = await db.scalar(select(Person).where(Person.user_id == me.id))
    fam = await create_family(db, me.id, person, body.name.strip(), body.description, body.chat_history_policy)
    audit(db, me.id, "family.create", "family", fam.id)
    await db.commit()
    return (await _views(db, me.id, fam.id))[0]


@router.get("/{family_id}", response_model=FamilyView)
async def get_family(family_id: uuid.UUID, me: Me, db: DB):
    await require_family(db, me.id, family_id)
    return (await _views(db, me.id, family_id))[0]


@router.patch("/{family_id}", response_model=FamilyView)
async def update_family(family_id: uuid.UUID, body: FamilyIn, me: Me, db: DB):
    await require_family(db, me.id, family_id, admin=True)
    fam = await db.get(FamilyNetwork, family_id)
    fam.name, fam.description, fam.chat_history_policy = body.name.strip(), body.description, body.chat_history_policy
    conv = await db.scalar(select(Conversation).where(Conversation.family_network_id == family_id,
                                                      Conversation.type == "FAMILY"))
    conv.title = fam.name
    await db.commit()
    return (await _views(db, me.id, family_id))[0]


@router.get("/{family_id}/members", response_model=list[MemberView])
async def members(family_id: uuid.UUID, me: Me, db: DB):
    await require_family(db, me.id, family_id)
    rows = (await db.execute(select(Person, FamilyMembership).join(
        FamilyMembership, FamilyMembership.person_id == Person.id).where(
        FamilyMembership.family_network_id == family_id, FamilyMembership.status == "ACTIVE", person_visible(me.id))
        .order_by(Person.display_name))).all()
    cards = await person_cards(db, [p for p, _ in rows], await kin_lookup(db, me.id))
    return [MemberView(person=cards[p.id], role=m.role, joined_at=m.joined_at) for p, m in rows]


@router.put("/{family_id}/members/{person_id}/role", response_model=Ok)
async def set_role(family_id: uuid.UUID, person_id: uuid.UUID, body: RoleIn, me: Me, db: DB):
    await require_family(db, me.id, family_id, admin=True)
    m = await _membership(db, family_id, person_id)
    if not m.user_id:
        raise invalid("Only relatives with an account can be admins")
    if m.role == "ADMIN" and body.role == "MEMBER":
        await _keep_an_admin(db, m)
    m.role = body.role
    audit(db, me.id, "family.role", "person", person_id, role=body.role)
    await db.commit()
    return Ok()


@router.delete("/{family_id}/members/{person_id}", response_model=Ok)
async def remove(family_id: uuid.UUID, person_id: uuid.UUID, me: Me, db: DB):
    """Leave (your own profile) or remove someone (admins)."""
    mine = await require_family(db, me.id, family_id)
    leaving = mine.person_id == person_id
    m = mine if leaving else await _membership(db, family_id, person_id)
    if not leaving and mine.role != "ADMIN":
        raise forbidden("Only a family admin can remove someone")
    if m.role == "ADMIN":
        await _keep_an_admin(db, m)
    user_id = m.user_id
    await remove_member(db, m, "LEFT" if leaving else "REMOVED")
    audit(db, me.id, "family.leave" if leaving else "family.remove", "person", person_id, family=family_id)
    await db.commit()
    if user_id:
        await publish([user_id], "conversations.changed", {"family_id": family_id})
    return Ok()


async def _membership(db: DB, family_id, person_id) -> FamilyMembership:
    m = await db.scalar(select(FamilyMembership).where(
        FamilyMembership.family_network_id == family_id, FamilyMembership.person_id == person_id,
        FamilyMembership.status == "ACTIVE"))
    if not m:
        raise not_found("Relative")
    return m


async def _keep_an_admin(db: DB, m: FamilyMembership) -> None:
    others = await db.execute(select(FamilyMembership.role).where(
        FamilyMembership.family_network_id == m.family_network_id, FamilyMembership.status == "ACTIVE",
        FamilyMembership.user_id.is_not(None), FamilyMembership.id != m.id))
    roles = [r for (r,) in others]
    if roles and "ADMIN" not in roles:
        raise conflict("Make someone else an admin first", "last_admin")


@router.patch("/{family_id}/people/{person_id}", response_model=PersonCard)
async def edit_person(family_id: uuid.UUID, person_id: uuid.UUID, body: PersonPatch, me: Me, db: DB):
    mine = await require_family(db, me.id, family_id)
    await _membership(db, family_id, person_id)
    p = await db.get(Person, person_id)
    if p.user_id is not None:
        raise forbidden("This profile is managed by its owner")
    if p.created_by != me.id and mine.role != "ADMIN":
        raise forbidden("Only an admin or the person who added this profile can edit it")
    data = body.model_dump(exclude_unset=True)
    if name := data.pop("name", None):
        p.display_name = name.strip()
    for k, v in data.items():
        if v is not None or k == "birth_date":
            setattr(p, k, v)
    await enqueue(db, "graph.sync", {"kind": "person", "id": p.id})
    await db.commit()
    return (await person_cards(db, [p], await kin_lookup(db, me.id)))[p.id]


# ---------------------------------------------------------------- invitations
@router.post("/{family_id}/invitations", response_model=InviteOut, status_code=201)
async def invite(family_id: uuid.UUID, body: InviteIn, me: OwnAccount, db: DB):
    await require_family(db, me.id, family_id)
    if body.person_id:
        await _membership(db, family_id, body.person_id)
        p = await db.get(Person, body.person_id)
        if p.user_id:
            raise conflict("That profile already belongs to someone", "already_claimed")
        if p.is_deceased:
            raise invalid("A memorial profile can't be claimed")
        if body.max_uses != 1:
            raise invalid("An invitation to claim a profile can only be used once")
    token = new_token()
    inv = FamilyInvitation(id=uuid.uuid4(), family_network_id=family_id, invited_by=me.id, person_id=body.person_id,
                           token_hash=digest(token), contact=body.contact, max_uses=body.max_uses,
                           expires_at=now() + timedelta(days=body.expires_in_days))
    db.add(inv)
    audit(db, me.id, "family.invite", "family", family_id)
    await db.commit()
    return InviteOut(id=inv.id, token=token, expires_at=inv.expires_at)


@router.get("/{family_id}/invitations", response_model=list[InviteRow])
async def invitations(family_id: uuid.UUID, me: Me, db: DB):
    await require_family(db, me.id, family_id, admin=True)
    rows = await db.execute(select(FamilyInvitation, Person.display_name).outerjoin(
        Person, Person.id == FamilyInvitation.person_id).where(
        FamilyInvitation.family_network_id == family_id, FamilyInvitation.revoked_at.is_(None),
        FamilyInvitation.expires_at > now(), FamilyInvitation.uses < FamilyInvitation.max_uses))
    return [InviteRow(id=i.id, person_name=n, contact=i.contact, uses=i.uses, max_uses=i.max_uses,
                      expires_at=i.expires_at) for i, n in rows]


@router.delete("/{family_id}/invitations/{invitation_id}", response_model=Ok)
async def revoke_invite(family_id: uuid.UUID, invitation_id: uuid.UUID, me: Me, db: DB):
    m = await require_family(db, me.id, family_id)
    inv = await db.get(FamilyInvitation, invitation_id)
    if not inv or inv.family_network_id != family_id:
        raise not_found("Invitation")
    if inv.invited_by != me.id and m.role != "ADMIN":
        raise forbidden()
    inv.revoked_at = now()
    await db.commit()
    return Ok()


async def _open_invite(db: DB, token: str, lock: bool = False) -> FamilyInvitation:
    q = select(FamilyInvitation).where(FamilyInvitation.token_hash == digest(token))
    inv = await db.scalar(q.with_for_update() if lock else q)
    if not inv or inv.revoked_at or inv.expires_at < now() or inv.uses >= inv.max_uses:
        raise ApiError(410, "invitation_closed", "This invitation has expired or was already used. Ask for a new one.")
    return inv


@router.post("/invitations/preview", response_model=InvitePreview)
async def preview(body: TokenIn, me: OwnAccount, db: DB):
    await rate_limit(f"invite:{me.id}", 30, 900)
    inv = await _open_invite(db, body.token)
    fam = await db.get(FamilyNetwork, inv.family_network_id)
    n = await db.scalar(select(func.count()).where(FamilyMembership.family_network_id == fam.id,
                                                   FamilyMembership.status == "ACTIVE"))
    host = await db.scalar(select(UserProfile.display_name).where(UserProfile.user_id == inv.invited_by))
    claim = await db.scalar(select(Person.display_name).where(Person.id == inv.person_id)) if inv.person_id else None
    return InvitePreview(family_name=fam.name, invited_by=host, claim_name=claim, member_count=n)


@router.post("/invitations/accept", response_model=FamilyView)
async def accept(body: TokenIn, me: OwnAccount, db: DB):
    await rate_limit(f"invite:{me.id}", 30, 900)
    inv = await _open_invite(db, body.token, lock=True)
    user = await db.get(User, me.id)
    if inv.contact and not ((inv.contact == user.email and user.email_verified_at)
                            or (inv.contact == user.phone and user.phone_verified_at)):
        raise forbidden("This invitation was sent to a different email or phone")
    mine = await db.scalar(select(Person).where(Person.user_id == me.id))
    if await db.scalar(select(FamilyMembership.id).where(
            FamilyMembership.family_network_id == inv.family_network_id, FamilyMembership.user_id == me.id,
            FamilyMembership.status == "ACTIVE")) and not inv.person_id:
        raise conflict("You're already in this family", "already_member")
    fam = await db.get(FamilyNetwork, inv.family_network_id)
    target = await db.get(Person, inv.person_id) if inv.person_id else None
    if target:
        if target.user_id:
            raise conflict("That profile already belongs to someone", "already_claimed")
        inv.person_id = None  # detach first: the unclaimed profile is deleted by the merge
        await db.flush()
        await claim_person(db, me.id, target)
    else:
        await add_member(db, fam, mine)
    inv.uses += 1
    audit(db, me.id, "family.join", "family", fam.id, claimed=bool(target))
    await db.commit()
    ids = list(await db.scalars(select(FamilyMembership.user_id).where(
        FamilyMembership.family_network_id == fam.id, FamilyMembership.status == "ACTIVE",
        FamilyMembership.user_id.is_not(None))))
    await publish(ids, "family.changed", {"family_id": fam.id})
    return (await _views(db, me.id, fam.id))[0]
