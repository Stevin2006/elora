"""Asking a relative from another family to join: nothing opens until they accept."""
from .conftest import join, sql
from .test_identity_family import add, links


async def couple(signup):
    """Saranya has Kumar in her family as her husband. He also has a family of his own, which she isn't in."""
    she, he = await signup("Saranya", birth="1960-01-01"), await signup("Kumar", gender="MALE")  # old enough to be a mother
    hers, his = await she.post("/families", {"name": "Hers"}), await he.post("/families", {"name": "His"})
    await join(she, he, hers["id"])
    await she.post("/relationships", {"family_id": hers["id"], "anchor_person_id": she.person, "relation": "SPOUSE",
                                      "person_id": he.person})
    return she, he, hers, his


async def ask(u, fam, anchor, relation, person, expect=None, **kw):
    return await u.post("/relationships", {"family_id": fam["id"], "anchor_person_id": anchor, "relation": relation,
                                           "person_id": person, **kw}, expect)


async def requests(u):
    return await u.get("/families/requests")


async def test_a_wife_from_another_family_joins_once_she_accepts(signup):
    she, he, _, his = await couple(signup)
    [hint] = (await requests(he))["suggested"]
    assert (hint["family_name"], hint["person"]["name"], hint["person"]["relationship"]["label"]) == ("His", "Saranya", "wife")
    assert (await requests(she))["suggested"] == []  # he is already in hers

    assert (await ask(he, his, he.person, "SPOUSE", she.person))["asked"]
    post = await he.post("/posts", {"body": "Only for His", "audience": {"family_ids": [his["id"]]}})
    await she.get(f"/families/{his['id']}", expect=404)
    await she.get(f"/posts/{post['id']}", expect=404)
    assert await links(he, his) == set()
    out = await requests(he)
    assert out["suggested"] == [] and out["outgoing"][0]["person"]["name"] == "Saranya"
    [r] = (await requests(she))["incoming"]
    assert (r["family_name"], r["person"]["name"], r["relation"], r["anchor_is_requester"]) == ("His", "Kumar", "wife", True)
    assert [n["title"] for n in (await she.get("/notifications"))["items"]] == ["Kumar asks you to join His"]
    await ask(he, his, he.person, "SPOUSE", she.person, expect=409)

    await he.post(f"/families/requests/{r['id']}/accept", expect=404)  # only she can answer
    await she.post(f"/families/requests/{r['id']}/accept")
    assert await links(he, his) == {("Kumar", "SPOUSE_OF", "Saranya")}
    [edge] = (await he.get("/relationships/tree", family_id=his["id"]))["edges"]
    assert edge["verification_status"] == "VERIFIED"  # both of them have now said so
    await she.get(f"/posts/{post['id']}")
    assert (await requests(she))["incoming"] == [] and (await she.get("/notifications"))["items"] == []
    assert "Saranya joined His" in [n["title"] for n in (await he.get("/notifications"))["items"]]
    await she.post(f"/families/requests/{r['id']}/accept", expect=404)


async def test_declining_is_quiet_and_lasts_a_month(signup):
    she, he, _, his = await couple(signup)
    await ask(he, his, he.person, "SPOUSE", she.person)
    [r] = (await requests(she))["incoming"]
    await she.post(f"/families/requests/{r['id']}/decline")
    assert (await requests(he)) == {"incoming": [], "outgoing": [], "suggested": []}
    assert (await he.get("/notifications"))["items"] == []
    await she.get(f"/families/{his['id']}", expect=404)
    await ask(he, his, he.person, "SPOUSE", she.person, expect=409)
    await sql("update family_requests set responded_at = now() - interval '31 days' where id = :i", i=r["id"])
    assert (await ask(he, his, he.person, "SPOUSE", she.person))["asked"]


async def test_taking_back_blocking_or_leaving_ends_a_request(signup):
    she, he, _, his = await couple(signup)
    other = await signup("Other")
    await join(he, other, his["id"])
    await ask(he, his, he.person, "SPOUSE", she.person)
    [r] = (await requests(he))["outgoing"]
    await she.req("DELETE", f"/families/requests/{r['id']}", expect=404)
    await he.delete(f"/families/requests/{r['id']}")
    assert (await requests(she))["incoming"] == []
    await she.post(f"/families/requests/{r['id']}/accept", expect=404)

    await ask(he, his, he.person, "SPOUSE", she.person)
    [r] = (await requests(she))["incoming"]
    await she.put(f"/privacy/blocks/{he.id}")
    await she.post(f"/families/requests/{r['id']}/accept", expect=404)
    await she.delete(f"/privacy/blocks/{he.id}")
    await he.put(f"/families/{his['id']}/members/{other.person}/role", {"role": "ADMIN"})
    await he.delete(f"/families/{his['id']}/members/{he.person}")
    assert (await requests(she))["incoming"] == []
    await she.post(f"/families/requests/{r['id']}/accept", expect=404)  # nobody who asked is there any more


async def test_only_someone_i_share_a_family_with_can_be_asked(signup):
    she, he, hers, his = await couple(signup)
    stranger = await signup("Stranger")
    await ask(he, his, he.person, "SPOUSE", stranger.person, expect=404)
    father = await add(she, hers, she.person, "PARENT", "Her father")
    r = await ask(he, his, he.person, "PARENT_IN_LAW", father, expect=422, via_person_id=he.person)
    assert r["error"]["code"] == "no_account"  # nobody could say yes for him
    await ask(she, his, he.person, "SPOUSE", she.person, expect=404)  # she can't let herself in


async def test_a_link_that_no_longer_fits_is_left_out(signup):
    she, he, _, his = await couple(signup)
    await ask(he, his, he.person, "PARENT", she.person)
    await add(he, his, he.person, "PARENT", "Mother")
    await add(he, his, he.person, "PARENT", "Father")
    [r] = (await requests(she))["incoming"]
    await she.post(f"/families/requests/{r['id']}/accept")
    await she.get(f"/families/{his['id']}")
    assert not any("Saranya" in link for link in await links(he, his))


async def test_a_private_link_stays_private(signup):
    she, he, _, his = await couple(signup)
    other = await signup("Other")
    await join(he, other, his["id"])
    await ask(he, his, he.person, "SPOUSE", she.person, is_private=True)
    [r] = (await requests(she))["incoming"]
    await she.post(f"/families/requests/{r['id']}/accept")
    assert await links(he, his) == {("Kumar", "SPOUSE_OF", "Saranya")} and await links(other, his) == set()


async def test_the_relative_they_are_linked_to_may_get_an_account_meanwhile(signup):
    she, he, _, his = await couple(signup)
    child = await add(he, his, he.person, "CHILD", "Kid")
    await ask(he, his, child, "PARENT", she.person)
    kid = await signup("Kid")
    await join(he, kid, his["id"], child)
    [r] = (await requests(she))["incoming"]
    assert (r["anchor_name"], r["relation"], r["anchor_is_requester"]) == ("Kid", "mother", False)
    await she.post(f"/families/requests/{r['id']}/accept")
    assert ("Saranya", "PARENT_OF", "Kid") in await links(kid, his)
    [edge] = [e for e in (await kid.get("/relationships/tree"))["edges"] if e["from_person_id"] == she.person and e["type"] == "PARENT_OF"]
    assert edge["verification_status"] == "UNVERIFIED"  # the child hasn't confirmed it
