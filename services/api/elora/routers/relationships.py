import uuid
from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, Query
from pydantic import Field
from sqlalchemy import func, select

from ..authz import are_friends, can_contact, person_visible, profile_visible, request_open, require_family
from ..deps import DB, Me
from ..errors import ApiError, conflict, forbidden, invalid, not_found
from ..graph import viewer_graph
from ..infra import audit, enqueue, publish, rate_limit
from ..kinship.engine import Edge, FamilyGraph, Node
from ..kinship.labels import english, explain, native
from ..models import FamilyMembership, FamilyNetwork, FamilyRequest, Person, RelationshipClaim, UserProfile
from ..notify import notify
from ..security import now
from ..views import (
    FriendState,
    KinLookup,
    Model,
    Ok,
    PersonCard,
    UserCard,
    friend_ids,
    friend_states,
    kin_lookup,
    mutual_friends,
    person_cards,
    user_cards,
)

router = APIRouter(prefix="/relationships", tags=["relationships"])

EdgeType = Literal["PARENT_OF", "ADOPTIVE_PARENT_OF", "STEP_PARENT_OF", "GUARDIAN_OF", "SPOUSE_OF", "SIBLING_OF",
                   "HALF_SIBLING_OF"]
# "The new person is the <relation> of the anchor" -> (edge type, anchor is the source)
DIRECT: dict[str, tuple[str, bool]] = {
    "PARENT": ("PARENT_OF", False), "CHILD": ("PARENT_OF", True), "SPOUSE": ("SPOUSE_OF", True),
    "SIBLING": ("SIBLING_OF", True), "HALF_SIBLING": ("HALF_SIBLING_OF", True),
    "ADOPTIVE_PARENT": ("ADOPTIVE_PARENT_OF", False), "ADOPTED_CHILD": ("ADOPTIVE_PARENT_OF", True),
    "STEP_PARENT": ("STEP_PARENT_OF", False), "STEP_CHILD": ("STEP_PARENT_OF", True),
    "GUARDIAN": ("GUARDIAN_OF", False), "WARD": ("GUARDIAN_OF", True),
}
# Wider relations need the connecting relative: (who `via` must be to the anchor, relation of new person to via)
THROUGH: dict[str, tuple[set[str], str]] = {
    "GRANDPARENT": ({"PARENT"}, "PARENT"), "GRANDCHILD": ({"CHILD"}, "CHILD"), "AUNT_UNCLE": ({"PARENT"}, "SIBLING"),
    "NIECE_NEPHEW": ({"SIBLING"}, "CHILD"), "COUSIN": ({"AUNT_UNCLE"}, "CHILD"),
    "PARENT_IN_LAW": ({"SPOUSE"}, "PARENT"), "CHILD_IN_LAW": ({"CHILD"}, "SPOUSE"),
    "SIBLING_IN_LAW": ({"SIBLING"}, "SPOUSE"),
}
Relation = Literal["PARENT", "CHILD", "SPOUSE", "SIBLING", "HALF_SIBLING", "ADOPTIVE_PARENT", "ADOPTED_CHILD",
                   "STEP_PARENT", "STEP_CHILD", "GUARDIAN", "WARD", "GRANDPARENT", "GRANDCHILD", "AUNT_UNCLE",
                   "NIECE_NEPHEW", "COUSIN", "PARENT_IN_LAW", "CHILD_IN_LAW", "SIBLING_IN_LAW"]
PROBLEMS = {
    "CYCLE": "That would make someone their own ancestor.",
    "TOO_MANY_BIRTH_PARENTS": "This person already has two birth parents. Use adoptive or step-parent instead.",
    "PARENT_YOUNGER_THAN_CHILD": "The parent's date of birth is after the child's.",
    "ALREADY_SIBLINGS": "They are already recorded as siblings.",
    "ALREADY_ANCESTOR": "One of them is already recorded as the other's ancestor.",
    "COUPLE_TOO_CLOSE": "They are brother and sister, or parent and child, in this tree, so they can't be a couple. If that is "
                        "wrong, remove the wrong link first.",
    "PARENTS_TOO_CLOSE": "This child already has a parent who is this person's brother, sister, parent or child, so they can't "
                         "be its parents together. Check which parent is right, or use adoptive parent or guardian.",
    "MAKES_COUPLE_TOO_CLOSE": "That would make a couple in this tree brother and sister, or parent and child. Check who is who, "
                              "especially if two relatives have the same name.",
    "SELF_RELATIONSHIP": "Someone can't be related to themselves.",
    "UNKNOWN_PERSON": "That relative isn't in this family.",
}


class NewPerson(Model):
    name: str = Field(min_length=1, max_length=80)
    gender: Literal["MALE", "FEMALE", "OTHER", "UNSPECIFIED"] = "UNSPECIFIED"
    birth_date: date | None = None
    is_deceased: bool = False


class AddRelative(Model):
    family_id: uuid.UUID
    anchor_person_id: uuid.UUID
    relation: Relation = Field(description="The added person is the anchor's <relation>")
    via_person_id: uuid.UUID | None = Field(None, description="Connecting relative, needed for wider relations")
    person_id: uuid.UUID | None = Field(None, description="Connect someone already in the family")
    new_person: NewPerson | None = None
    is_private: bool = False
    also_parent: bool = Field(False, description="With SPOUSE: also the parent of the children who have only the anchor")


class Added(PersonCard):
    asked: bool = Field(False, description="They're in another family of mine, so they were asked to join this one first")


class EdgeView(Model):
    id: uuid.UUID
    from_person_id: uuid.UUID
    to_person_id: uuid.UUID
    type: EdgeType
    verification_status: str
    visibility: str


class TreeNode(PersonCard):
    generation: int
    branch: Literal["MATERNAL", "PATERNAL"] | None = None


class TreeView(Model):
    root_person_id: uuid.UUID | None
    nodes: list[TreeNode]
    edges: list[EdgeView]


class PathStep(Model):
    person: PersonCard
    step: str | None = Field(description="How this person relates to the previous one")


class RelationshipView(Model):
    label: str
    native_label: str | None
    explanation: str
    code: str
    side: str | None
    cousin_degree: int | None
    removed: int
    generation: int
    verified: bool
    path: list[PathStep]


class Discovery(Model):
    person: PersonCard
    in_my_networks: bool
    relationships: list[RelationshipView]
    username: str | None = None
    friendship: FriendState = "NONE"


class Profile(Discovery):
    bio: str = ""
    can_contact: bool = Field(False, description="I may call and write: we share a family, or we're friends")
    can_ask: bool = Field(False, description="I may send a friend request")
    mutual_friends: list[UserCard] = []


ASK_AGAIN = timedelta(days=30)
STEP_WORD = {"U": "parent", "D": "child", "S": "sibling", "P": "spouse"}


async def _describe(db: DB, kin: KinLookup, target: uuid.UUID) -> list[RelationshipView]:
    if kin.me is None or target == kin.me:
        return []
    rels = kin.graph.relationships(kin.me, target)
    cards = await person_cards(db, [kin.people[i] for i in {i for r in rels for i in r.path}])
    out = []
    rels = list({english(r): r for r in reversed(rels)}.values())[::-1]  # one line per name, the closest way first
    for r in rels:
        out.append(RelationshipView(
            label=english(r), native_label=native(r, kin.language), code=r.code, side=r.side,
            explanation=explain(cards[target].name, r, r.genders[1:]), cousin_degree=r.cousin_degree, removed=r.removed,
            generation=r.generation, verified=r.verified,
            path=[PathStep(person=cards[r.path[0]], step=None)] + [
                PathStep(person=cards[i], step=STEP_WORD[k]) for i, k in zip(r.path[1:], r.steps, strict=True)]))
    return out


@router.get("/tree", response_model=TreeView)
async def tree(me: Me, db: DB, family_id: uuid.UUID | None = None):
    """The graph of everyone in my networks, or one of them, with generations relative to me."""
    kin = await kin_lookup(db, me.id)
    ids = set(kin.people)
    if family_id:
        await require_family(db, me.id, family_id)
        ids &= set(await db.scalars(select(FamilyMembership.person_id).where(
            FamilyMembership.family_network_id == family_id, FamilyMembership.status == "ACTIVE")))
    level = kin.graph.rows(kin.me, ids)
    cards = await person_cards(db, [kin.people[i] for i in ids], kin)
    # Shared ancestors stay visible on either side.
    sides = kin.graph.branches(kin.me) if kin.me else {}
    branch = {pid: next(iter(labels)) for pid, labels in sides.items() if len(labels) == 1}
    seen: set[tuple] = set()
    edges = []
    for c in await db.scalars(select(RelationshipClaim).where(
            RelationshipClaim.from_person_id.in_(ids), RelationshipClaim.to_person_id.in_(ids),
            RelationshipClaim.family_network_id.in_(
                [family_id] if family_id else select(FamilyMembership.family_network_id).where(
                    FamilyMembership.user_id == me.id, FamilyMembership.status == "ACTIVE")),
            (RelationshipClaim.visibility == "NETWORK") | (RelationshipClaim.created_by == me.id))):
        key = (c.type, c.from_person_id, c.to_person_id)
        if key not in seen:
            seen.add(key)
            edges.append(EdgeView.model_validate(c))
    nodes = [TreeNode(**cards[i].model_dump(), generation=level.get(i, 0), branch=branch.get(i)) for i in ids]
    nodes.sort(key=lambda n: (-n.generation, n.name))
    return TreeView(root_person_id=kin.me if kin.me in ids else None, nodes=nodes, edges=edges)


@router.get("/search", response_model=list[Discovery])
async def search(me: Me, db: DB, q: str = Query(min_length=2, max_length=60)):
    """Relatives by name, including people outside my networks who opted in *and* have an authorised path to me.
    Friends by name or username. Anyone else only by their exact username, and only if they allow it."""
    await rate_limit(f"people-search:{me.id}", 90, 60)
    kin = await kin_lookup(db, me.id, cross_network=True)
    _, own = await viewer_graph(db, me.id)
    needle = q.casefold().strip().removeprefix("@")
    if len(needle) < 2:
        return []
    out = []
    for p in kin.people.values():
        if needle not in p.display_name.casefold() or p.user_id == me.id:
            continue
        rels = await _describe(db, kin, p.id)
        if p.id not in own and not rels:
            continue  # a stranger stays invisible; we don't even confirm the name exists
        card = (await person_cards(db, [p], kin))[p.id]
        if p.id not in own:
            card.birth_date = None
        out.append(Discovery(person=card, in_my_networks=p.id in own, relationships=rels))
    out.sort(key=lambda d: (not d.in_my_networks, d.person.name))
    out = out[:20]
    seen = {d.person.id for d in out}
    others = [(p, name) for p, name in await db.execute(select(Person, UserProfile.username).join(
        UserProfile, UserProfile.user_id == Person.user_id).where(
        Person.user_id != me.id, profile_visible(me.id), Person.id.not_in(seen),
        (UserProfile.username == needle) | (Person.user_id.in_(friend_ids(me.id)) & (
            UserProfile.display_name.icontains(needle, autoescape=True)
            | UserProfile.username.startswith(needle, autoescape=True)))).limit(20))]
    cards = await person_cards(db, [p for p, _ in others], kin)
    for p, name in others:
        cards[p.id].birth_date = cards[p.id].birth_date if p.id in own else None
        found = Discovery(person=cards[p.id], in_my_networks=p.id in own, relationships=await _describe(db, kin, p.id)
                          if p.id in kin.people else [], username=name)
        out = [found, *out] if name == needle else [*out, found]
    users = [d.person.user_id for d in out if d.person.user_id]
    names = dict((await db.execute(select(UserProfile.user_id, UserProfile.username).join(
        Person, Person.user_id == UserProfile.user_id).where(Person.user_id.in_(users), profile_visible(me.id)))).all())
    states = await friend_states(db, me.id, users)
    for d in out:
        d.username, d.friendship = names.get(d.person.user_id), states.get(d.person.user_id, "NONE")
    return out


@router.get("/with/{person_id}", response_model=Profile)
async def relationship_with(person_id: uuid.UUID, me: Me, db: DB):
    """One person's page: how we're related, whether we're friends, and which friends we share."""
    known = await db.scalar(select(Person).where(Person.id == person_id, profile_visible(me.id)))
    friends = bool(known) and await are_friends(db, me.id, known.user_id)
    kin = await kin_lookup(db, me.id, cross_network=True, friend=known.user_id if friends else None)
    _, own = await viewer_graph(db, me.id)
    if person_id not in kin.people and not known:
        raise not_found("Person")
    rels = await _describe(db, kin, person_id) if person_id in kin.people else []
    if person_id not in own and not rels and not known:
        raise not_found("Person")
    card = (await person_cards(db, [known or kin.people[person_id]], kin))[person_id]
    if person_id not in own:
        card.birth_date = None
    out = Profile(person=card, in_my_networks=person_id in own, relationships=rels)
    if (user := card.user_id) and user != me.id:
        profile = await db.get(UserProfile, user)
        if known:  # a relative who can only be found through the tree keeps these to themselves
            out.username, out.bio = profile.username, profile.bio
        out.friendship = (await friend_states(db, me.id, [user])).get(user, "NONE")
        out.can_contact = await can_contact(db, me.id, user)
        out.can_ask = out.friendship == "NONE"
        shared = await mutual_friends(db, me.id, [user]) if known else {}
        out.mutual_friends = sorted((await user_cards(db, shared.get(user, []))).values(), key=lambda c: c.name)
    return out


async def _family_graph(db: DB, family_id: uuid.UUID) -> tuple[FamilyGraph, FamilyGraph]:
    """The whole family including private links, used only to refuse contradictions; and what the family may know, the
    only one that further links are worked out from."""
    people = [Node(p.id, p.display_name, p.gender, p.birth_date) for p in await db.scalars(select(Person).join(
        FamilyMembership, FamilyMembership.person_id == Person.id).where(
        FamilyMembership.family_network_id == family_id, FamilyMembership.status == "ACTIVE"))]
    claims = list(await db.scalars(select(RelationshipClaim).where(RelationshipClaim.family_network_id == family_id)))
    return FamilyGraph(people, [Edge(c.from_person_id, c.to_person_id, c.type) for c in claims]), FamilyGraph(people, [
        Edge(c.from_person_id, c.to_person_id, c.type) for c in claims
        if c.visibility == "NETWORK" and c.verification_status != "DISPUTED"])


async def _link(db: DB, by: uuid.UUID | None, family_id: uuid.UUID, e: Edge, **kw) -> None:
    claim = RelationshipClaim(id=uuid.uuid4(), family_network_id=family_id, from_person_id=e.source, to_person_id=e.target,
                              type=e.type, created_by=by, **kw)
    db.add(claim)
    await enqueue(db, "graph.sync", {"kind": "edge", "id": claim.id})
    audit(db, by, "relationship.add", "relationship", claim.id, type=e.type)


def direct_edge(anchor: uuid.UUID, relation: str, person: uuid.UUID) -> Edge:
    etype, anchor_first = DIRECT[relation]
    return Edge(anchor, person, etype) if anchor_first else Edge(person, anchor, etype)


async def lock_family(db: DB, family_id: uuid.UUID) -> None:
    """Serialise additions per family so two people can't create a contradiction at the same moment."""
    await db.execute(select(func.pg_advisory_xact_lock(family_id.int & 0x7FFFFFFFFFFFFFFF)))


async def record(db: DB, by: uuid.UUID, family_id: uuid.UUID, graph: FamilyGraph, known: FamilyGraph, new: Edge, *,
                 private: bool, child_added: bool, **kw) -> None:
    """Stores a checked link and those that follow from it."""
    await _link(db, by, family_id, new, visibility="PRIVATE" if private else "NETWORK", **kw)
    if private:  # what follows from a private link would give it away
        return
    graph.add(new)
    known.add(new)
    await _add_what_follows(db, by, family_id, graph, known, new, child_added=child_added)


async def _add_what_follows(db: DB, by: uuid.UUID | None, family_id: uuid.UUID, graph: FamilyGraph, known: FamilyGraph,
                            new: Edge, *, child_added: bool = False) -> list[Edge]:
    out = []
    for e in known.follows(new, child_added=child_added):
        if not graph.linked(e.source, e.target) and not graph.problems_with(e):
            graph.add(e)
            await _link(db, by, family_id, e, provenance="WORKED_OUT")
            out.append(e)
    return out


async def complete(db: DB, c: RelationshipClaim, graph: FamilyGraph, known: FamilyGraph) -> list[Edge]:
    """Adds what follows from a link that is already there; see `old_links`."""
    out = await _add_what_follows(db, c.created_by, c.family_network_id, graph, known,
                                  Edge(c.from_person_id, c.to_person_id, c.type))
    for e in out:
        known.add(e)
    return out


async def _ask_to_join(db: DB, me: Me, family_id: uuid.UUID, person: Person, anchor: uuid.UUID, relation: str,
                       private: bool) -> None:
    """Joining opens a family's posts and chat to them, and theirs to it, so they decide."""
    old = await db.scalar(select(FamilyRequest).where(FamilyRequest.family_network_id == family_id,
                                                      FamilyRequest.user_id == person.user_id).with_for_update())
    if old and await db.scalar(select(FamilyRequest.id).where(FamilyRequest.id == old.id, request_open())):
        raise conflict("They've already been asked to join this family", "already_asked")
    if old and old.status == "DECLINED" and old.responded_at > now() - ASK_AGAIN:
        raise conflict("They've already been asked. You can ask again after a month.", "asked_recently")
    await rate_limit(f"family-ask:{me.id}", 30, 86_400)
    if old:
        await db.delete(old)
        await db.flush()
    r = FamilyRequest(id=uuid.uuid4(), family_network_id=family_id, requester_id=me.id, user_id=person.user_id,
                      anchor_person_id=anchor, relation=relation, is_private=private)
    db.add(r)
    name = await db.scalar(select(UserProfile.display_name).where(UserProfile.user_id == me.id))
    family = await db.scalar(select(FamilyNetwork.name).where(FamilyNetwork.id == family_id))
    await notify(db, person.user_id, "FAMILY", f"{name} asks you to join {family}", link="/families?view=invitations",
                 dedupe=f"family-ask:{r.id}")
    audit(db, me.id, "family.ask", "user", person.user_id, family=family_id)
    await db.commit()
    await publish([me.id, person.user_id], "family.changed", {"family_id": family_id})


@router.post("", response_model=Added, status_code=201)
async def add_relative(body: AddRelative, me: Me, db: DB):
    """Adds someone new, links two people in this family, or asks a relative from another of my families to join."""
    await require_family(db, me.id, body.family_id)
    if (body.person_id is None) == (body.new_person is None):
        raise invalid("Choose someone already in the family or add a new person")
    await lock_family(db, body.family_id)
    graph, known = await _family_graph(db, body.family_id)
    anchor, relation = body.anchor_person_id, body.relation
    outsider = None
    if body.person_id and body.person_id not in graph.nodes:
        outsider = await db.scalar(select(Person).where(Person.id == body.person_id, person_visible(me.id)))
    if anchor not in graph.nodes or (body.person_id and body.person_id not in graph.nodes and not outsider):
        raise not_found("Relative")
    if outsider and not outsider.user_id:
        raise invalid("They aren't in this family and have no account to ask. Add them as someone new.", "no_account")
    if relation in THROUGH:
        needed, relation = THROUGH[relation]
        via = body.via_person_id
        if via is None:
            raise invalid("Choose the relative who connects them", "connecting_relative_needed",
                          connecting_relation=sorted(needed))
        found = {r.code for r in graph.relationships(anchor, via)} if via in graph.nodes else set()
        if not found & needed:
            raise invalid("That relative doesn't connect them in this way", "wrong_connecting_relative",
                          connecting_relation=sorted(needed))
        anchor = via
    if body.new_person:
        np = body.new_person
        person = Person(id=uuid.uuid4(), display_name=np.name.strip(), gender=np.gender, birth_date=np.birth_date,
                        is_deceased=np.is_deceased, created_by=me.id)
        db.add(person)
        await db.flush()
        db.add(FamilyMembership(family_network_id=body.family_id, person_id=person.id))
        graph.nodes[person.id] = known.nodes[person.id] = Node(person.id, person.display_name, person.gender, person.birth_date)
        await enqueue(db, "graph.sync", {"kind": "person", "id": person.id})
    else:
        person = outsider or await db.get(Person, body.person_id)
        if outsider:
            graph.nodes[person.id] = Node(person.id, person.display_name, person.gender, person.birth_date)
    new = direct_edge(anchor, relation, person.id)
    if problems := graph.problems_with(new):
        raise ApiError(409, "contradiction", PROBLEMS[problems[0]], {"problems": problems})
    if graph.linked(new.source, new.target, new.type):
        raise ApiError(409, "already_related", "That relationship is already recorded")
    if outsider:
        await _ask_to_join(db, me, body.family_id, person, anchor, relation, body.is_private)
    else:
        await record(db, me.id, body.family_id, graph, known, new, private=body.is_private,
                     child_added=relation == "CHILD")
        if relation == "SPOUSE" and body.also_parent and not body.is_private:
            for child in known.children_of_one(anchor):
                e = Edge(person.id, child, "PARENT_OF")
                if not graph.linked(e.source, e.target) and not graph.problems_with(e):
                    await record(db, me.id, body.family_id, graph, known, e, private=False, child_added=False)
        await db.commit()
    card = (await person_cards(db, [person], await kin_lookup(db, me.id)))[person.id]
    return Added(**card.model_dump(), asked=bool(outsider))


async def _claim(db: DB, me: Me, claim_id: uuid.UUID) -> tuple[RelationshipClaim, FamilyMembership]:
    c = await db.get(RelationshipClaim, claim_id)
    if not c or (c.visibility == "PRIVATE" and c.created_by != me.id):
        raise not_found("Relationship")
    return c, await require_family(db, me.id, c.family_network_id)


@router.post("/{claim_id}/verify", response_model=Ok)
async def verify(claim_id: uuid.UUID, me: Me, db: DB, agree: bool = True):
    """Only the two people described may confirm or dispute it; an admin may act for profiles without an account."""
    c, mine = await _claim(db, me, claim_id)
    a, b = await db.get(Person, c.from_person_id), await db.get(Person, c.to_person_id)
    involved = me.id in (a.user_id, b.user_id)
    if not involved and not (mine.role == "ADMIN" and not (a.user_id and b.user_id)):
        raise forbidden("Only the people in this relationship can confirm it")
    c.verification_status, c.verified_by = ("VERIFIED" if agree else "DISPUTED"), me.id
    await enqueue(db, "graph.sync", {"kind": "edge", "id": c.id})
    audit(db, me.id, "relationship.verify", "relationship", c.id, agree=agree)
    await db.commit()
    return Ok()


@router.delete("/{claim_id}", response_model=Ok)
async def remove(claim_id: uuid.UUID, me: Me, db: DB):
    c, mine = await _claim(db, me, claim_id)
    people = {(await db.get(Person, i)).user_id for i in (c.from_person_id, c.to_person_id)}
    if c.created_by != me.id and mine.role != "ADMIN" and me.id not in people:
        raise forbidden("Only an admin or someone in this relationship can remove it")
    await db.delete(c)
    await enqueue(db, "graph.sync", {"kind": "edge", "id": claim_id})
    audit(db, me.id, "relationship.remove", "relationship", claim_id)
    await db.commit()
    return Ok()
