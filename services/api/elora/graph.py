"""Loads the authorised family graph for a viewer, from the Neo4j projection or PostgreSQL.

Permission is decided from PostgreSQL first. Neo4j only ever receives the ids the viewer may traverse, so a stale
projection can omit an edge but cannot reveal one.
"""
import asyncio
import logging
import time
import uuid

from neo4j import AsyncGraphDatabase
from neo4j.exceptions import DriverError, Neo4jError
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from .authz import family_ids, not_blocked
from .config import get_settings
from .kinship.engine import EDGE_TYPES, Edge, FamilyGraph, Node
from .models import (
    FamilyMembership,
    FamilyNetwork,
    Person,
    PrivacySettings,
    RelationshipClaim,
    RelationshipSyncEvent,
)
from .observability import GRAPH_LATENCY

log = logging.getLogger("elora.graph")
_drivers: dict[int, object] = {}


def driver():
    st = get_settings()
    if not st.neo4j_uri:
        return None
    key = id(asyncio.get_running_loop())
    if key not in _drivers:
        _drivers[key] = AsyncGraphDatabase.driver(st.neo4j_uri, auth=(st.neo4j_username, st.neo4j_password),
                                                  connection_acquisition_timeout=2, connection_timeout=2,
                                                  max_transaction_retry_time=2)
    return _drivers[key]


async def close() -> None:
    if d := _drivers.pop(id(asyncio.get_running_loop()), None):
        await d.close()


async def healthy() -> str:
    d = driver()
    if d is None:
        return "postgres"
    try:
        await d.verify_connectivity()
        return "neo4j"
    except (Neo4jError, DriverError, OSError):
        return "postgres (neo4j unreachable)"


async def ensure_schema() -> None:
    d = driver()
    if d is None:
        return
    try:
        await d.execute_query("CREATE CONSTRAINT person_id IF NOT EXISTS FOR (p:Person) REQUIRE p.id IS UNIQUE")
        await d.execute_query("CREATE CONSTRAINT family_id IF NOT EXISTS FOR (f:FamilyNetwork) REQUIRE f.id IS UNIQUE")
    except (Neo4jError, DriverError, OSError) as exc:
        log.warning("neo4j schema skipped", extra={"fields": {"error": type(exc).__name__}})


# ---------------------------------------------------------------- authorised view
def _discoverable(user_id):
    """People outside the viewer's networks who opted in. Unclaimed profiles never cross networks by themselves."""
    return and_(PrivacySettings.discoverable.is_(True), not_blocked(user_id, Person.user_id))


async def allowed_people(db: AsyncSession, user_id: uuid.UUID, cross_network: bool,
                         friend: uuid.UUID | None = None) -> dict[uuid.UUID, Person]:
    mine = select(FamilyMembership.person_id).where(
        FamilyMembership.family_network_id.in_(family_ids(user_id)), FamilyMembership.status == "ACTIVE")
    cond = and_(Person.id.in_(mine), or_(Person.user_id.is_(None), Person.user_id == user_id,
                                         not_blocked(user_id, Person.user_id)))
    if cross_network:
        cond = or_(cond, _discoverable(user_id))
    if friend:  # someone who accepted me shows me their own place in the tree; people between us still choose for themselves
        cond = or_(cond, Person.user_id == friend)
    q = select(Person).outerjoin(PrivacySettings, PrivacySettings.user_id == Person.user_id).where(cond)
    return {p.id: p for p in await db.scalars(q)}


async def viewer_graph(db: AsyncSession, user_id: uuid.UUID, *, cross_network: bool = False,
                       friend: uuid.UUID | None = None) -> tuple[FamilyGraph, dict[uuid.UUID, Person]]:
    start = time.perf_counter()
    people = await allowed_people(db, user_id, cross_network, friend)
    ids = list(people)
    in_mine = RelationshipClaim.family_network_id.in_(family_ids(user_id))
    visible = or_(and_(in_mine, or_(RelationshipClaim.visibility == "NETWORK",
                                    RelationshipClaim.created_by == user_id)),
                  # Outside my networks an edge is usable only if it is not private; both ends must be allowed too.
                  and_(cross_network, RelationshipClaim.visibility == "NETWORK"))
    claims = list(await db.scalars(select(RelationshipClaim).where(
        RelationshipClaim.from_person_id.in_(ids), RelationshipClaim.to_person_id.in_(ids),
        RelationshipClaim.verification_status != "DISPUTED", visible)))
    source = "postgres"
    edges = None
    if (d := driver()) is not None:
        try:
            edges = await _neo4j_edges(d, [str(c.id) for c in claims])
            source = "neo4j"
        except (Neo4jError, DriverError, OSError) as exc:
            log.warning("neo4j read failed, using postgres", extra={"fields": {"error": type(exc).__name__}})
        if edges is not None and len(edges) != len(claims):
            edges, source = None, "postgres"  # projection is behind; the authority wins
    if edges is None:
        edges = [Edge(c.from_person_id, c.to_person_id, c.type, c.verification_status == "VERIFIED") for c in claims]
    graph = FamilyGraph([Node(p.id, p.display_name, p.gender, p.birth_date) for p in people.values()], edges)
    GRAPH_LATENCY.labels(source).observe(time.perf_counter() - start)
    return graph, people


async def _neo4j_edges(d, claim_ids: list[str]) -> list[Edge]:
    res = await d.execute_query(
        "MATCH (a:Person)-[r]->(b:Person) WHERE r.id IN $ids "
        "RETURN a.id AS a, b.id AS b, type(r) AS t, r.verified AS v", ids=claim_ids, routing_="r")
    return [Edge(uuid.UUID(x["a"]), uuid.UUID(x["b"]), x["t"], bool(x["v"])) for x in res.records]


# ---------------------------------------------------------------- projection (called by the outbox worker)
async def sync_entity(db: AsyncSession, kind: str, entity_id: uuid.UUID) -> None:
    """Idempotent: projects current PostgreSQL state, so replays and reordering are harmless."""
    d = driver()
    if d is None:
        return
    action = "UPSERT"
    if kind == "person":
        p = await db.get(Person, entity_id)
        if p:
            await d.execute_query("MERGE (p:Person {id:$id}) SET p.gender=$g, p.claimed=$c",
                                  id=str(p.id), g=p.gender, c=p.user_id is not None)
            nets = [str(x) for x in await db.scalars(select(FamilyMembership.family_network_id).where(
                FamilyMembership.person_id == p.id, FamilyMembership.status == "ACTIVE"))]
            await d.execute_query(
                "MATCH (p:Person {id:$id}) OPTIONAL MATCH (p)-[m:MEMBER_OF]->(f) WHERE NOT f.id IN $nets DELETE m "
                "WITH DISTINCT p UNWIND $nets AS n MERGE (f:FamilyNetwork {id:n}) MERGE (p)-[:MEMBER_OF]->(f)",
                id=str(p.id), nets=nets)
        else:
            action = "DELETE"
            await d.execute_query("MATCH (p:Person {id:$id}) DETACH DELETE p", id=str(entity_id))
    elif kind == "family":
        if not await db.get(FamilyNetwork, entity_id):
            action = "DELETE"
            await d.execute_query("MATCH (f:FamilyNetwork {id:$id}) DETACH DELETE f", id=str(entity_id))
    else:
        c = await db.get(RelationshipClaim, entity_id)
        await d.execute_query("MATCH (:Person)-[r {id:$id}]->(:Person) DELETE r", id=str(entity_id))
        if c:
            if c.type not in EDGE_TYPES:  # the type is interpolated below, so it must come from the fixed set
                raise ValueError("unexpected edge type")
            await d.execute_query(
                f"MERGE (a:Person {{id:$a}}) MERGE (b:Person {{id:$b}}) CREATE (a)-[r:{c.type}]->(b) "
                "SET r.id=$id, r.verified=$v, r.provenance=$p, r.visibility=$vis, r.created_at=$at",
                a=str(c.from_person_id), b=str(c.to_person_id), id=str(c.id),
                v=c.verification_status == "VERIFIED", p=c.provenance, vis=c.visibility, at=c.created_at.isoformat())
        else:
            action = "DELETE"
    db.add(RelationshipSyncEvent(entity_type=kind, entity_id=entity_id, action=action))
