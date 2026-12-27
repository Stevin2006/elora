"""Asking a relative from another family to join mine. Sending one is `POST /relationships`; they decide here."""
import uuid
from datetime import datetime

from fastapi import APIRouter
from sqlalchemy import exists, func, or_, select, update
from sqlalchemy.orm import aliased

from ..authz import not_blocked, request_open
from ..deps import DB, Me
from ..errors import not_found
from ..familyops import add_member
from ..infra import audit, publish
from ..kinship.engine import FamilyGraph, Node
from ..kinship.labels import english
from ..models import (
    FamilyMembership,
    FamilyNetwork,
    FamilyRequest,
    Notification,
    Person,
    RelationshipClaim,
    UserProfile,
)
from ..notify import notify
from ..security import now
from ..views import Model, Ok, UserCard, kin_lookup, user_cards
from .relationships import ASK_AGAIN, _family_graph, direct_edge, lock_family, record

router = APIRouter(prefix="/families/requests", tags=["families"])


class FamilyRequestView(Model):
    id: uuid.UUID
    family_name: str
    member_count: int
    person: UserCard  # who asked me, or whom I asked
    anchor_name: str
    anchor_is_requester: bool
    relation: str | None  # "wife": what the person asked would be to the anchor
    created_at: datetime


class JoinSuggestion(Model):
    """My husband or wife in one family, who isn't in another of mine."""
    family_id: uuid.UUID
    family_name: str
    person: UserCard


class FamilyRequestsView(Model):
    incoming: list[FamilyRequestView]
    outgoing: list[FamilyRequestView]
    suggested: list[JoinSuggestion]


def _relation(r: FamilyRequest, anchor: Person, person: Person) -> str | None:
    graph = FamilyGraph([Node(p.id, p.display_name, p.gender, None) for p in (anchor, person)],
                        [direct_edge(anchor.id, r.relation, person.id)])
    found = graph.relationships(anchor.id, person.id, limit=1)
    return english(found[0]) if found else None


async def _suggested(db: DB, me: uuid.UUID) -> list[JoinSuggestion]:
    mine, both, here, theirs = [aliased(FamilyMembership) for _ in range(4)]
    myself, asked = aliased(Person), aliased(FamilyRequest)
    rows = (await db.execute(select(FamilyNetwork.id, FamilyNetwork.name, Person.user_id).distinct()
        .select_from(RelationshipClaim)
        .join(myself, or_(myself.id == RelationshipClaim.from_person_id, myself.id == RelationshipClaim.to_person_id))
        .join(Person, or_(Person.id == RelationshipClaim.from_person_id, Person.id == RelationshipClaim.to_person_id))
        # Both of us are in the family where the marriage is recorded.
        .join(both, (both.family_network_id == RelationshipClaim.family_network_id) & (both.user_id == me)
              & (both.status == "ACTIVE"))
        .join(theirs, (theirs.family_network_id == RelationshipClaim.family_network_id)
              & (theirs.person_id == Person.id) & (theirs.status == "ACTIVE"))
        .join(mine, (mine.user_id == me) & (mine.status == "ACTIVE"))
        .join(FamilyNetwork, FamilyNetwork.id == mine.family_network_id)
        .where(myself.user_id == me, Person.user_id.is_not(None), Person.user_id != me,
               RelationshipClaim.type == "SPOUSE_OF", RelationshipClaim.verification_status != "DISPUTED",
               or_(RelationshipClaim.visibility == "NETWORK", RelationshipClaim.created_by == me),
               not_blocked(me, Person.user_id),
               ~exists().where(here.family_network_id == FamilyNetwork.id, here.person_id == Person.id,
                               here.status == "ACTIVE"),
               ~exists().where(asked.family_network_id == FamilyNetwork.id, asked.user_id == Person.user_id,
                               or_(asked.status == "PENDING", (asked.status == "DECLINED")
                                   & (asked.responded_at > now() - ASK_AGAIN))))
        .order_by(FamilyNetwork.name))).all()
    cards = await user_cards(db, [u for _, _, u in rows], await kin_lookup(db, me)) if rows else {}
    return [JoinSuggestion(family_id=f, family_name=n, person=cards[u]) for f, n, u in rows if u in cards]


@router.get("", response_model=FamilyRequestsView)
async def list_requests(me: Me, db: DB):
    anchor, member = aliased(Person), aliased(FamilyMembership)
    count = select(func.count()).where(member.family_network_id == FamilyNetwork.id,
                                       member.status == "ACTIVE").scalar_subquery()
    rows = (await db.execute(select(FamilyRequest, FamilyNetwork.name, count, anchor, Person).join(
        FamilyNetwork, FamilyNetwork.id == FamilyRequest.family_network_id).join(
        anchor, anchor.id == FamilyRequest.anchor_person_id).join(Person, Person.user_id == FamilyRequest.user_id).where(
        or_(FamilyRequest.user_id == me.id, FamilyRequest.requester_id == me.id), request_open())
        .order_by(FamilyRequest.created_at.desc()))).all()
    out = FamilyRequestsView(incoming=[], outgoing=[], suggested=await _suggested(db, me.id))
    cards = await user_cards(db, [i for r, *_ in rows for i in (r.requester_id, r.user_id)], await kin_lookup(db, me.id))
    for r, family, n, a, p in rows:
        box, who = (out.incoming, r.requester_id) if r.user_id == me.id else (out.outgoing, r.user_id)
        box.append(FamilyRequestView(
            id=r.id, family_name=family, member_count=n, person=cards[who], created_at=r.created_at,
            anchor_name=cards[a.user_id].name if a.user_id in cards else a.display_name,
            anchor_is_requester=a.user_id == r.requester_id, relation=_relation(r, a, p)))
    return out


async def _mine(db: DB, me: uuid.UUID, request_id: uuid.UUID, column) -> FamilyRequest:
    r = await db.scalar(select(FamilyRequest).where(FamilyRequest.id == request_id, column == me, request_open())
                        .with_for_update(of=FamilyRequest))
    if not r:
        raise not_found("Request")
    return r


async def _settle(db: DB, r: FamilyRequest) -> None:
    """The request's own alert has nothing left to ask."""
    await db.execute(update(Notification).where(Notification.dedupe_key == f"family-ask:{r.id}").values(
        dismissed_at=now(), read_at=func.coalesce(Notification.read_at, now())))


@router.post("/{request_id}/accept", response_model=Ok)
async def accept(request_id: uuid.UUID, me: Me, db: DB):
    family_id = await db.scalar(select(FamilyRequest.family_network_id).where(
        FamilyRequest.id == request_id, FamilyRequest.user_id == me.id))
    if not family_id:
        raise not_found("Request")
    await lock_family(db, family_id)  # before the row, in the same order as asking
    r = await _mine(db, me.id, request_id, FamilyRequest.user_id)
    fam, person = await db.get(FamilyNetwork, family_id), await db.scalar(select(Person).where(Person.user_id == me.id))
    if not await db.scalar(select(FamilyMembership.id).where(
            FamilyMembership.family_network_id == family_id, FamilyMembership.user_id == me.id,
            FamilyMembership.status == "ACTIVE")):  # an invitation link may have brought them in meanwhile
        await add_member(db, fam, person)
    graph, known = await _family_graph(db, family_id)
    new = direct_edge(r.anchor_person_id, r.relation, person.id)
    # The tree may have changed since they were asked. They still join; a link that no longer fits is left out.
    if not graph.linked(new.source, new.target, new.type) and not graph.problems_with(new):
        involved = r.anchor_person_id == await db.scalar(select(Person.id).where(Person.user_id == r.requester_id))
        await record(db, r.requester_id, family_id, graph, known, new, private=r.is_private,
                     child_added=r.relation == "CHILD",
                     **({"verification_status": "VERIFIED", "verified_by": me.id} if involved else {}))
    r.status, r.responded_at = "ACCEPTED", now()
    await _settle(db, r)
    name = await db.scalar(select(UserProfile.display_name).where(UserProfile.user_id == me.id))
    await notify(db, r.requester_id, "FAMILY", f"{name} joined {fam.name}", link=f"/people/{person.id}",
                 dedupe=f"family-yes:{r.id}")
    audit(db, me.id, "family.join", "family", family_id, asked=True)
    await db.commit()
    await publish(list(await db.scalars(select(FamilyMembership.user_id).where(
        FamilyMembership.family_network_id == family_id, FamilyMembership.status == "ACTIVE",
        FamilyMembership.user_id.is_not(None)))), "family.changed", {"family_id": family_id})
    return Ok()


@router.post("/{request_id}/decline", response_model=Ok)
async def decline(request_id: uuid.UUID, me: Me, db: DB):
    """They aren't told."""
    r = await _mine(db, me.id, request_id, FamilyRequest.user_id)
    r.status, r.responded_at = "DECLINED", now()
    await _settle(db, r)
    audit(db, me.id, "family.decline", "family", r.family_network_id)
    both, family_id = [r.user_id, r.requester_id], r.family_network_id
    await db.commit()
    await publish(both, "family.changed", {"family_id": family_id})
    return Ok()


@router.delete("/{request_id}", response_model=Ok)
async def take_back(request_id: uuid.UUID, me: Me, db: DB):
    r = await _mine(db, me.id, request_id, FamilyRequest.requester_id)
    await _settle(db, r)
    both, family_id = [r.user_id, r.requester_id], r.family_network_id
    await db.delete(r)
    audit(db, me.id, "family.unask", "family", family_id)
    await db.commit()
    await publish(both, "family.changed", {"family_id": family_id})
    return Ok()
