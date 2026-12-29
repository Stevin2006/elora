import uuid
from datetime import date

import httpx

from elora import db, old_links
from elora.models import RelationshipClaim

from .conftest import PASSWORD, dm, drain, join, say, sql


async def test_register_requires_verification_then_login(http, signup):
    u = await signup("Ravi")
    r = await http.post("/api/v1/auth/login", json={"identifier": u.email.upper(), "password": PASSWORD})
    assert r.status_code == 200
    r = await http.post("/api/v1/auth/login", json={"identifier": u.email, "password": "wrong password"})
    assert r.status_code == 401 and r.json()["error"]["code"] == "invalid_credentials"
    r = await http.post("/api/v1/auth/register", json={"identifier": "new-person@example.com", "password": PASSWORD,
                                                       "display_name": "N", "birth_date": "1990-01-01"})
    assert r.status_code == 201
    r = await http.post("/api/v1/auth/login", json={"identifier": "new-person@example.com", "password": PASSWORD})
    assert r.json()["error"]["code"] == "not_verified"


async def test_phone_signup_and_age_gate(http):
    body = {"identifier": "98765 43210", "password": PASSWORD, "display_name": "P", "birth_date": "1990-01-01"}
    r = await http.post("/api/v1/auth/register", json=body)
    assert r.json()["identifier"] == "+919876543210"
    r = await http.post("/api/v1/auth/register", json={**body, "birth_date": str(date.today().replace(year=date.today().year - 9))})
    assert r.json()["error"]["code"] == "too_young"


async def test_refresh_rotation_and_reuse_ends_session(http, signup):
    u = await signup("Uma")
    first = u.refresh
    r = await http.post("/api/v1/auth/refresh", json={"refresh_token": first})
    assert r.status_code == 200 and r.json()["refresh_token"] != first
    assert (await http.post("/api/v1/auth/refresh", json={"refresh_token": first})).status_code == 409  # two tabs
    await sql("update auth_sessions set last_used_at = now() - interval '5 minutes' where user_id = :u", u=u.id)
    assert (await http.post("/api/v1/auth/refresh", json={"refresh_token": first})).status_code == 401
    assert (await http.post("/api/v1/auth/refresh", json={"refresh_token": r.json()["refresh_token"]})).status_code == 401
    await u.get("/users/me", expect=401)


async def test_otp_attempts_are_limited(http, signup):
    u = await signup("Otto")
    code = (await http.post("/api/v1/auth/code", json={"identifier": u.email, "purpose": "RECOVER"})).json()["dev_code"]
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(5):
        r = await http.post("/api/v1/auth/recover", json={"identifier": u.email, "code": wrong, "new_password": PASSWORD})
        assert r.status_code == 422
    r = await http.post("/api/v1/auth/recover", json={"identifier": u.email, "code": code, "new_password": PASSWORD})
    assert r.status_code == 422


async def test_login_is_rate_limited(http, signup):
    u = await signup("Rita")
    codes = [(await http.post("/api/v1/auth/login", json={"identifier": u.email, "password": "x"})).status_code
             for _ in range(12)]
    assert codes[-1] == 429


async def test_logout_is_immediate(signup):
    u = await signup("Lola")
    await u.post("/auth/logout")
    await u.get("/users/me", expect=401)


async def test_family_isolation(family):
    fam_a, (a, _) = await family("Asha", "Bala")
    _, (c,) = await family("Chitra")
    await c.get(f"/families/{fam_a['id']}", expect=404)
    await c.get(f"/families/{fam_a['id']}/members", expect=404)
    await c.get("/relationships/tree", expect=404, family_id=fam_a["id"])
    await c.get(f"/users/{a.id}", expect=404)
    await c.post("/conversations/direct", {"user_id": a.id}, expect=404)
    assert await c.get("/relationships/search", q="Asha") == []


async def test_one_account_many_families_with_separate_chats(family):
    fam, (a, b) = await family("Asha", "Bala")
    second = await b.post("/families", {"name": "Other side"})
    fams = await b.get("/families")
    assert {f["id"] for f in fams} == {fam["id"], second["id"]}
    assert len({f["conversation_id"] for f in fams}) == 2
    assert [f["id"] for f in await a.get("/families")] == [fam["id"]]


async def test_invitation_rules(family, signup):
    fam, (a, b) = await family("Asha", "Bala")
    guest, other = await signup("Gita"), await signup("Omar")
    inv = await a.post(f"/families/{fam['id']}/invitations", {"contact": guest.email})
    await other.post("/families/invitations/accept", {"token": inv["token"]}, expect=403)
    await guest.post("/families/invitations/accept", {"token": inv["token"]})
    await other.post("/families/invitations/accept", {"token": inv["token"]}, expect=410)
    inv = await b.post(f"/families/{fam['id']}/invitations", {})
    await a.delete(f"/families/{fam['id']}/invitations/{inv['id']}")
    await other.post("/families/invitations/accept", {"token": inv["token"]}, expect=410)


async def add(u, fam, anchor, relation, name, gender="FEMALE", birth=None, expect=None, **kw):
    r = await u.post("/relationships", {"family_id": fam["id"], "anchor_person_id": anchor, "relation": relation,
                                        "new_person": {"name": name, "gender": gender, "birth_date": birth}, **kw}, expect)
    return r.get("id")


async def test_tree_claim_and_viewer_relative_labels(family, signup):
    fam, (a,) = await family("Asha")
    mother = await add(a, fam, a.person, "PARENT", "Meena", birth="1965-01-01")
    aunt = await add(a, fam, a.person, "AUNT_UNCLE", "Tara", via_person_id=mother)
    cousin = await add(a, fam, aunt, "CHILD", "Anjali")
    labels = {m["person"]["name"]: (m["person"]["relationship"] or {}).get("label")
              for m in await a.get(f"/families/{fam['id']}/members")}
    assert labels == {"Asha": None, "Meena": "mother", "Tara": "maternal aunt", "Anjali": "maternal cousin"}
    found = (await a.get(f"/relationships/with/{cousin}"))["relationships"][0]
    assert found["explanation"] == \
        "Anjali is your mother's sister's daughter, making her your maternal cousin."
    guest = await signup("Anjali")
    await join(a, guest, fam["id"], cousin)
    tree = await guest.get("/relationships/tree")
    asha = next(n for n in tree["nodes"] if n["name"] == "Asha")
    assert asha["relationship"]["label"] == "maternal cousin" and tree["root_person_id"] == guest.person
    assert len(tree["nodes"]) == 4  # claimed, not duplicated
    await a.post(f"/families/{fam['id']}/invitations", {"person_id": guest.person}, expect=409)


async def links(u, fam) -> set[tuple]:
    """Every link in this family's tree, by name. A couple is in alphabetical order."""
    t = await u.get("/relationships/tree", family_id=fam["id"])
    name = {n["id"]: n["name"] for n in t["nodes"]}
    out = [(name[e["from_person_id"]], e["type"], name[e["to_person_id"]]) for e in t["edges"]]
    return {(min(a, b), k, max(a, b)) if k in ("SPOUSE_OF", "SIBLING_OF") else (a, k, b) for a, k, b in out}


async def test_brothers_and_parents_are_linked_with_each_other(family):
    for first in ("brother", "parents"):  # the order they are added in makes no difference
        fam, (a,) = await family("Asha")
        steps = [("SIBLING", "Bala"), ("PARENT", "Father"), ("PARENT", "Mother")]
        for relation, name in steps if first == "brother" else steps[1:] + steps[:1]:
            await add(a, fam, a.person, relation, name)
        assert await links(a, fam) == {("Asha", "SIBLING_OF", "Bala"), ("Father", "SPOUSE_OF", "Mother"),
                                       *((p, "PARENT_OF", c) for p in ("Father", "Mother") for c in ("Asha", "Bala"))}, first


async def test_a_child_belongs_to_both_partners(family):
    fam, (a,) = await family("Asha")
    father = await add(a, fam, a.person, "PARENT", "Father")
    await add(a, fam, a.person, "PARENT", "Mother")
    await add(a, fam, father, "CHILD", "Bala")
    assert {("Father", "PARENT_OF", "Bala"), ("Mother", "PARENT_OF", "Bala")} <= await links(a, fam)


async def test_nothing_is_assumed_for_halves_steps_second_partners_or_private_links(family):
    fam, (a,) = await family("Asha")
    father = await add(a, fam, a.person, "PARENT", "Father")
    await add(a, fam, father, "SPOUSE", "Second wife")
    await add(a, fam, a.person, "PARENT", "Mother")
    await add(a, fam, a.person, "HALF_SIBLING", "Half")
    await add(a, fam, a.person, "STEP_PARENT", "Step")
    await add(a, fam, a.person, "SIBLING", "Secret", is_private=True)
    got = await links(a, fam)
    assert ("Father", "SPOUSE_OF", "Mother") not in got and not {x for x in got if x[1] == "PARENT_OF" and x[2] != "Asha"}
    # A brother added by somebody else must not be worked out from what only I can see.
    fam, (a, b) = await family("Asha", "Bala")
    await add(a, fam, a.person, "PARENT", "Hidden parent", is_private=True)
    await a.post("/relationships", {"family_id": fam["id"], "anchor_person_id": a.person, "relation": "SIBLING", "person_id": b.person})
    assert await links(b, fam) == {("Asha", "SIBLING_OF", "Bala")}


async def test_a_link_that_was_worked_out_can_be_removed_and_stays_removed(family):
    fam, (a,) = await family("Asha")
    await add(a, fam, a.person, "PARENT", "Father")
    await add(a, fam, a.person, "PARENT", "Mother")
    couple = next(e for e in (await a.get("/relationships/tree"))["edges"] if e["type"] == "SPOUSE_OF")
    assert couple["verification_status"] == "UNVERIFIED"
    await a.delete(f"/relationships/{couple['id']}")
    await add(a, fam, a.person, "CHILD", "Kid")
    assert ("Father", "SPOUSE_OF", "Mother") not in await links(a, fam)


async def test_a_new_partner_can_also_be_the_parent_of_the_children(family):
    for also in (True, False):
        fam, (a,) = await family("Asha")
        await add(a, fam, a.person, "SIBLING", "Bala")
        mother = await add(a, fam, a.person, "PARENT", "Mother")
        await add(a, fam, mother, "SPOUSE", "Father", gender="MALE", also_parent=also)
        found = {x for x in await links(a, fam) if x[0] == "Father" and x[1] == "PARENT_OF"}
        assert found == ({("Father", "PARENT_OF", "Asha"), ("Father", "PARENT_OF", "Bala")} if also else set())


async def test_links_from_before_are_completed_once(family):
    fam, (a,) = await family("Asha")
    father = await add(a, fam, a.person, "PARENT", "Father")
    await add(a, fam, a.person, "PARENT", "Mother")
    await add(a, fam, a.person, "SIBLING", "Bala")
    await add(a, fam, father, "SIBLING", "Uncle")
    whole = await links(a, fam)
    # As it was before: the brother has only a father, and nobody recorded the couple.
    for e in (await a.get("/relationships/tree"))["edges"]:
        if e["verification_status"] == "UNVERIFIED" and e["type"] in ("PARENT_OF", "SPOUSE_OF"):
            async with db.session() as s:
                if (await s.get(RelationshipClaim, uuid.UUID(e["id"]))).provenance == "WORKED_OUT":
                    await a.delete(f"/relationships/{e['id']}")
    before = await links(a, fam)
    assert before < whole
    async with db.session() as s:
        shown = await old_links.run(s, False, uuid.UUID(fam["id"]))
    assert shown and await links(a, fam) == before  # only looking changes nothing
    async with db.session() as s:
        await old_links.run(s, True, uuid.UUID(fam["id"]))
    assert await links(a, fam) == whole
    async with db.session() as s:
        assert await old_links.run(s, True, uuid.UUID(fam["id"])) == []


async def test_contradictions_are_refused(family):
    fam, (a,) = await family("Asha")
    kid = await add(a, fam, a.person, "CHILD", "Kid", birth="2015-01-01")
    r = await a.post("/relationships", {"family_id": fam["id"], "anchor_person_id": a.person, "relation": "PARENT",
                                        "person_id": kid}, expect=409)
    assert "CYCLE" in r["error"]["details"]["problems"]
    await add(a, fam, a.person, "PARENT", "Too young", birth="1999-01-01", expect=409)
    await add(a, fam, a.person, "COUSIN", "Nobody", expect=422)


async def test_a_brother_and_sister_cannot_be_married_or_have_a_child(family):
    fam, (a,) = await family("Asha")
    await add(a, fam, a.person, "PARENT", "Meena")
    bro = await add(a, fam, a.person, "SIBLING", "Bala")
    kid = await add(a, fam, bro, "CHILD", "Nila")
    link = {"family_id": fam["id"], "anchor_person_id": a.person}
    r = await a.post("/relationships", {**link, "relation": "SPOUSE", "person_id": bro}, expect=409)
    assert r["error"]["details"]["problems"] == ["COUPLE_TOO_CLOSE"] and "brother and sister" in r["error"]["message"]
    r = await a.post("/relationships", {**link, "relation": "CHILD", "person_id": kid}, expect=409)
    assert r["error"]["details"]["problems"] == ["PARENTS_TOO_CLOSE"]


async def cross_network(signup, discoverable: bool):
    """Asha -- mother Meena -- sister Tara (both networks) -- daughter Anjali (other network only)."""
    asha, meena, tara, anjali = [await signup(n) for n in ("Asha", "Meena", "Tara", "Anjali")]
    fam = await asha.post("/families", {"name": "One"})
    other = await tara.post("/families", {"name": "Two"})
    await join(asha, meena, fam["id"])
    await join(asha, tara, fam["id"])
    await join(tara, anjali, other["id"])
    for fid, anchor, rel, who, by in ((fam["id"], asha.person, "PARENT", meena.person, asha),
                                      (fam["id"], meena.person, "SIBLING", tara.person, asha),
                                      (other["id"], tara.person, "CHILD", anjali.person, tara)):
        await sql("update users set birth_date = '1960-01-01' where id in (:a, :b)", a=meena.id, b=tara.id)
        await sql("update persons set birth_date = null")
        await by.post("/relationships", {"family_id": fid, "anchor_person_id": anchor, "relation": rel, "person_id": who})
    p = await anjali.get("/privacy")
    await anjali.put("/privacy", {**p, "discoverable": discoverable})
    return asha, meena, tara, anjali


async def test_cross_network_discovery_needs_opt_in_and_grants_nothing(signup):
    asha, _, tara, anjali = await cross_network(signup, True)
    hit = (await asha.get("/relationships/search", q="anjali"))[0]
    assert not hit["in_my_networks"] and hit["person"]["birth_date"] is None
    assert hit["relationships"][0]["label"] == "maternal cousin"
    post = await anjali.post("/posts", {"body": "Only for Two", "audience": {
        "family_ids": [(await anjali.get("/families"))[0]["id"]]}})
    await asha.get(f"/posts/{post['id']}", expect=404)  # being related is not permission
    await asha.post("/conversations/direct", {"user_id": anjali.id}, expect=404)
    await anjali.put(f"/privacy/blocks/{asha.id}")
    assert await asha.get("/relationships/search", q="anjali") == []


async def test_hidden_people_and_private_edges_stay_hidden(signup):
    asha, meena, tara, anjali = await cross_network(signup, False)
    assert await asha.get("/relationships/search", q="anjali") == []
    # Someone who knows her username may open her page, but it says nothing about the family.
    assert (await asha.get(f"/relationships/with/{anjali.person}"))["relationships"] == []
    await anjali.put("/privacy", {**await anjali.get("/privacy"), "findable": False})
    await asha.get(f"/relationships/with/{anjali.person}", expect=404)
    await anjali.put("/privacy", {**await anjali.get("/privacy"), "discoverable": True})
    await sql("update relationship_claims set visibility='PRIVATE' where to_person_id = :p", p=anjali.person)
    assert await asha.get("/relationships/search", q="anjali") == []


async def test_leaving_revokes_chat_and_feed(family):
    fam, (a, b, c) = await family("Asha", "Bala", "Chitra")
    conv = fam["conversation_id"]
    post = await a.post("/posts", {"body": "Hello all", "audience": {"family_ids": [fam["id"]]}})
    await b.get(f"/posts/{post['id']}")
    await b.delete(f"/families/{fam['id']}/members/{c.person}", expect=403)
    await a.delete(f"/families/{fam['id']}/members/{b.person}")
    await b.get(f"/posts/{post['id']}", expect=404)
    await b.get(f"/conversations/{conv}/messages", expect=404)
    await b.post(f"/conversations/{conv}/messages", {"client_id": "abcdefgh1", "body": "still here?"}, expect=404)
    assert await b.get("/conversations") == []


async def test_last_admin_cannot_abandon_family(family):
    fam, (a, b) = await family("Asha", "Bala")
    await a.delete(f"/families/{fam['id']}/members/{a.person}", expect=409)
    await a.put(f"/families/{fam['id']}/members/{b.person}/role", {"role": "ADMIN"})
    await a.delete(f"/families/{fam['id']}/members/{a.person}")


async def test_only_the_people_involved_verify_a_relationship(family):
    fam, (a, b, c) = await family("Asha", "Bala", "Chitra")
    await a.post("/relationships", {"family_id": fam["id"], "anchor_person_id": a.person, "relation": "SIBLING",
                                    "person_id": b.person})
    edge = (await a.get("/relationships/tree"))["edges"][0]
    await c.post(f"/relationships/{edge['id']}/verify", expect=403)
    await b.post(f"/relationships/{edge['id']}/verify", agree=False)
    member = next(m for m in await a.get(f"/families/{fam['id']}/members") if m["person"]["id"] == b.person)
    assert member["person"]["relationship"] is None  # a disputed claim is not used


async def test_account_deletion_and_export(family):
    fam, (a, b) = await family("Asha", "Bala")
    conv = await dm(b, a)
    secret = await say(b, conv, "a secret from Bala")
    post = await b.post("/posts", {"body": "Bala's post", "audience": {"family_ids": [fam["id"]]}})
    data = await b.get("/privacy/export")
    assert data["posts"][0]["body"] == "Bala's post" and data["account"]["email"] == b.email
    await drain()
    assert len(await sql("select 1 from search_documents where source_id = any(cast(:ids as uuid[]))",
                         ids=[secret["id"], post["id"]])) == 1  # the post; April was never let into that chat
    await b.post("/users/me/delete", {"password": "nope"}, expect=403)
    await b.post("/users/me/delete", {"password": PASSWORD})
    await b.get("/users/me", expect=401)
    await drain()
    await a.get(f"/posts/{post['id']}", expect=404)
    assert all(m["deleted"] for m in (await a.get(f"/conversations/{conv}/messages"))["items"])
    theirs = {"ids": [secret["id"], post["id"]]}  # by id: other tests in this database have a Bala too
    assert not await sql("select 1 from search_documents where source_id = any(cast(:ids as uuid[]))", **theirs)
    assert not await sql("select 1 from users where id = :i", i=b.id)


async def test_errors_are_uniform_and_never_echo_input(http):
    r = await http.post("/api/v1/auth/login", json={"identifier": "not-an-identifier", "password": "hunter2hunter2"})
    e = r.json()["error"]
    assert r.status_code == 422 and e["code"] == "invalid_request" and e["request_id"] and "hunter2" not in r.text
    assert isinstance(r, httpx.Response) and r.headers["x-request-id"]
