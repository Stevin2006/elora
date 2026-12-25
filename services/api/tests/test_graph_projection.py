"""Runs against a real Neo4j when one is reachable, touching only nodes created here."""
import os
import uuid
from types import SimpleNamespace

import pytest

from elora import db, graph

from .conftest import drain, sql

URI = os.environ.get("TEST_NEO4J_URI", "bolt://localhost:7690")


@pytest.fixture
async def neo(monkeypatch):
    st = SimpleNamespace(neo4j_uri=URI, neo4j_username="neo4j",
                         neo4j_password=os.environ.get("TEST_NEO4J_PASSWORD", "elora_dev_password"))
    monkeypatch.setattr(graph, "get_settings", lambda: st)
    if await graph.healthy() != "neo4j":
        await graph.close()
        if os.environ.get("REQUIRE_NEO4J"):
            pytest.fail("Neo4j is required but not reachable")
        pytest.skip("Neo4j is not running")
    await graph.ensure_schema()
    made: list[str] = []
    yield made
    await graph.driver().execute_query("MATCH (n) WHERE n.id IN $ids DETACH DELETE n", ids=made)
    await graph.close()


def shape(g):
    return {n: sorted(map(str, steps)) for n, steps in g.adj.items() if steps}


async def test_projection_matches_postgres_and_falls_back(family, neo, monkeypatch):
    fam, (a, b) = await family("Asha", "Bala")
    neo += [fam["id"], a.person, b.person]
    await a.post("/relationships", {"family_id": fam["id"], "anchor_person_id": a.person, "relation": "SIBLING",
                                    "person_id": b.person})
    r = await a.post("/relationships", {"family_id": fam["id"], "anchor_person_id": a.person, "relation": "PARENT",
                                        "new_person": {"name": "Meera", "gender": "FEMALE"}})
    neo += [str(x) for (x,) in await sql("select id from persons where display_name='Meera' and created_by=:u", u=a.id)]
    assert r
    used = []
    real = graph.GRAPH_LATENCY.labels
    monkeypatch.setattr(graph.GRAPH_LATENCY, "labels", lambda s: used.append(s) or real(s))

    async with db.session() as s:  # nothing projected yet: PostgreSQL answers
        before, _ = await graph.viewer_graph(s, uuid.UUID(a.id))
    await drain()
    async with db.session() as s:
        after, _ = await graph.viewer_graph(s, uuid.UUID(a.id))
        kin = after.relationships(uuid.UUID(a.person), uuid.UUID(neo[-1]))
    assert used == ["postgres", "neo4j"] and shape(before) == shape(after) and kin[0].code

    # Replaying an event must not duplicate an edge, and deleting the claim must remove it.
    (edge,), = await sql("select id from relationship_claims where family_network_id=:f and type='SIBLING_OF'",
                         f=fam["id"])
    async with db.session() as s:
        await graph.sync_entity(s, "edge", edge)
        await graph.sync_entity(s, "edge", edge)
    count = "MATCH ()-[r {id:$id}]->() RETURN count(r) AS n"
    assert (await graph.driver().execute_query(count, id=str(edge))).records[0]["n"] == 1
    await sql("delete from relationship_claims where id=:e", e=edge)
    async with db.session() as s:
        await graph.sync_entity(s, "edge", edge)
    assert (await graph.driver().execute_query(count, id=str(edge))).records[0]["n"] == 0
