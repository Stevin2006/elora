"""Usernames and friends: finding someone, agreeing, and what that does and doesn't open."""
from datetime import date

from .conftest import dm, drain, join, say, sql
from .test_identity_family import cross_network


async def name(u) -> str:
    return (await u.get("/users/me"))["username"]


async def profile(viewer, other, **kw):
    return await viewer.get(f"/relationships/with/{other.person}", **kw)


async def befriend(a, b):
    assert (await a.put(f"/friends/{b.id}"))["state"] == "REQUESTED"
    assert (await b.post(f"/friends/{a.id}/accept"))["state"] == "FRIENDS"


async def find(viewer, q):
    return [d["person"]["user_id"] for d in await viewer.get("/relationships/search", q=q)]


async def test_usernames_are_unique_and_checked(signup):
    a, b = await signup("Nandini Rao"), await signup("Nandini Rao")
    assert (await name(a)).startswith("nandini.rao.") and await name(a) != await name(b)
    pick = f"nandu_{a.id[:6]}"
    assert (await a.patch("/users/me", {"username": f"@{pick.upper()}"}))["username"] == pick
    await b.patch("/users/me", {"username": pick}, expect=409)
    for bad in ("ab", "9lives", "two..dots", "ends.", "sp ace", "april", "நந்தினி", "x" * 31):
        await b.patch("/users/me", {"username": bad}, expect=422)
    assert (await name(await signup("நந்தினி"))).startswith("member.")


async def test_strangers_are_found_only_by_exact_username_and_only_if_allowed(signup):
    a, b = await signup("Seeker"), await signup("Hiddenperson")
    await b.patch("/users/me", {"username": f"hp_{b.id[:8]}", "bio": "Plays the flute"})
    who = await name(b)
    assert await find(b, "seeker") == []  # the first username isn't just the name
    assert await find(a, "@" + who) == [b.id] and await find(a, who.upper()) == [b.id]
    assert await find(a, who[:-1]) == [] and await find(a, "Hiddenperson") == []  # no guessing, no browsing
    p = await profile(a, b)
    assert p["bio"] == "Plays the flute" and p["can_ask"] and not p["can_contact"] and not p["in_my_networks"]
    assert p["person"]["birth_date"] is None and p["person"]["relationship"] is None and p["relationships"] == []
    await b.put("/privacy", {**await b.get("/privacy"), "findable": False})
    assert await find(a, who) == []
    await profile(a, b, expect=404)
    await a.put(f"/friends/{b.id}", expect=404)


async def test_an_older_app_does_not_reset_the_new_setting(signup):
    u = await signup("Oldapp")
    old = {k: v for k, v in (await u.get("/privacy")).items() if k != "findable"}
    assert (await u.put("/privacy", old))["findable"]


async def test_under_eighteen_cannot_be_found_by_strangers(signup):
    teen, other = await signup("Teen", birth=date(date.today().year - 15, 1, 1)), await signup("Older")
    p = await teen.get("/privacy")
    assert not p["findable"] and await find(other, await name(teen)) == []
    await teen.put("/privacy", {**p, "findable": True}, expect=403)
    assert (await teen.put(f"/friends/{other.id}"))["state"] == "REQUESTED"  # they can still choose their own friends
    assert (await profile(other, teen))["friendship"] == "INCOMING"


async def test_request_accept_then_chat_and_call(signup):
    a, b = await signup("Asker"), await signup("Answerer")
    await a.post("/conversations/direct", {"user_id": b.id}, expect=404)  # being findable isn't permission to write
    await a.put(f"/friends/{b.id}")
    await drain()
    [alert] = (await b.get("/notifications"))["items"]
    assert alert["title"] == "Asker wants to be your friend" and alert["link"] == f"/people/{a.person}"
    await a.post("/conversations/direct", {"user_id": b.id}, expect=404)  # nor is having asked
    await a.post(f"/friends/{b.id}/accept", expect=404)  # and nobody accepts their own request
    assert [f["user"]["id"] for f in (await b.get("/friends"))["incoming"]] == [a.id]
    assert [f["user"]["id"] for f in (await a.get("/friends"))["outgoing"]] == [b.id]
    await b.post(f"/friends/{a.id}/accept")
    await drain()
    assert (await b.get("/notifications"))["items"] == []  # the question has been answered
    assert (await a.get("/notifications"))["items"][0]["title"] == "Answerer is now your friend"
    conv = await dm(a, b)
    await say(a, conv, "Hello!")
    assert (await b.get("/conversations"))[0]["last_message"]
    call = await a.post("/calls", {"conversation_id": conv})
    await a.post(f"/calls/{call['call']['id']}/leave")
    assert await find(a, "answer") == [b.id]  # friends are found by name


async def test_friendship_does_not_open_family_things(family, signup):
    fam, (a, relative) = await family("Host", "Relative")
    friend = await signup("Outsidefriend")
    await befriend(a, friend)
    post = await a.post("/posts", {"body": "Family only", "audience": {"family_ids": [fam["id"]]}})
    await friend.get(f"/posts/{post['id']}", expect=404)
    await friend.get(f"/families/{fam['id']}", expect=404)
    await friend.get(f"/april/briefing/{a.person}", expect=404)
    assert relative.id not in {n["user_id"] for n in (await friend.get("/relationships/tree"))["nodes"]}
    await friend.post("/conversations/direct", {"user_id": relative.id}, expect=404)
    assert (await profile(friend, a))["person"]["birth_date"] is None


async def test_unfriending_stops_messages_and_calls(signup):
    a, b = await signup("Once"), await signup("Friendly")
    await befriend(a, b)
    conv = await dm(a, b)
    await b.delete(f"/friends/{a.id}")
    await a.post(f"/conversations/{conv}/messages", {"client_id": "x" * 12, "body": "still there?"}, expect=403)
    await a.post("/calls", {"conversation_id": conv}, expect=403)
    assert (await profile(a, b))["friendship"] == "NONE"


async def test_declining_is_quiet_and_cannot_be_nagged(signup):
    a, b = await signup("Eager"), await signup("Unsure")
    await a.put(f"/friends/{b.id}")
    assert (await b.post(f"/friends/{a.id}/decline"))["state"] == "NONE"
    await drain()
    assert (await a.get("/notifications"))["items"] == []
    await a.delete(f"/friends/{b.id}")  # taking it back doesn't wipe the answer
    await a.put(f"/friends/{b.id}", expect=409)
    assert (await b.put(f"/friends/{a.id}"))["state"] == "REQUESTED"  # the one who declined may change their mind
    assert (await a.put(f"/friends/{b.id}"))["state"] == "FRIENDS"  # asking someone who asked you is a yes
    await sql("update friendships set status = 'DECLINED', responded_at = now() - interval '31 days' "
              "where requester_id = :b", b=b.id)
    assert (await b.put(f"/friends/{a.id}"))["state"] == "REQUESTED"


async def test_blocking_ends_it(signup):
    a, b = await signup("Blocker"), await signup("Blocked")
    await befriend(a, b)
    await a.put(f"/privacy/blocks/{b.id}")
    assert (await b.get("/friends"))["friends"] == [] and await find(b, await name(a)) == []
    await profile(b, a, expect=404)
    await b.put(f"/friends/{a.id}", expect=404)
    await a.delete(f"/privacy/blocks/{b.id}")
    assert (await profile(a, b))["friendship"] == "NONE"  # unblocking doesn't restore it


async def test_only_mutual_friends_are_shown(signup):
    a, b, both, hers = [await signup(n) for n in ("Mala", "Nisha", "Common", "Private")]
    await befriend(a, both)
    await befriend(b, both)
    await befriend(b, hers)
    p = await profile(a, b)
    assert [m["name"] for m in p["mutual_friends"]] == ["Common"]
    await befriend(a, b)
    assert (await a.get("/friends"))["friends"][1]["mutual_count"] == 1
    await profile(a, hers)  # findable herself, but nothing says she is Nisha's friend
    assert (await profile(a, hers))["mutual_friends"][0]["name"] == "Nisha"  # Nisha is my friend too, so this is mutual


async def test_a_friend_who_is_a_distant_relative_shows_how(signup):
    asha, _, tara, anjali = await cross_network(signup, False)
    p = await profile(asha, anjali)
    assert p["relationships"] == []  # she hasn't agreed to be placed in the tree for outsiders
    await befriend(asha, anjali)
    p = await profile(asha, anjali)
    assert p["person"]["relationship"]["label"] == "maternal first cousin"
    assert [s["step"] for s in p["relationships"][0]["path"]] == [None, "parent", "sibling", "child"]
    assert p["can_contact"]


async def test_a_relative_found_through_the_tree_can_be_asked(signup):
    asha, _, _, anjali = await cross_network(signup, True)
    await anjali.put("/privacy", {**await anjali.get("/privacy"), "findable": False})
    p = await profile(asha, anjali)
    assert p["relationships"] and p["can_ask"] and not p["can_contact"] and p["bio"] == "" and p["username"] is None
    assert (await asha.get("/relationships/search", q="anjali"))[0]["username"] is None
    assert (await asha.put(f"/friends/{anjali.id}"))["state"] == "REQUESTED"


async def test_leaving_the_family_ends_private_contact_unless_friends(family):
    fam, (a, b, c) = await family("Stays", "Leaves", "Staysfriend")
    with_a, with_c = await dm(b, a), await dm(b, c)
    await befriend(b, c)
    await a.delete(f"/families/{fam['id']}/members/{b.person}")
    await b.post(f"/conversations/{with_a}/messages", {"client_id": "y" * 12, "body": "hi"}, expect=403)
    await say(b, with_c, "hi")


async def test_account_deletion_removes_friendships(signup):
    from .conftest import PASSWORD
    a, b = await signup("Goes"), await signup("Remains")
    await befriend(a, b)
    assert len((await a.get("/privacy/export"))["friends"]) == 1
    await a.post("/users/me/delete", {"password": PASSWORD})
    await drain()
    assert (await b.get("/friends"))["friends"] == []


async def test_family_members_need_no_friendship(family, signup):
    fam, (a, b) = await family("Sis", "Bro")
    p = await profile(a, b)
    assert p["in_my_networks"] and p["can_contact"] and p["friendship"] == "NONE"
    c = await signup("Joins")
    await befriend(a, c)
    await join(a, c, fam["id"])
    assert (await profile(a, c))["in_my_networks"]


async def test_a_friend_can_be_rehearsed_with_but_only_from_a_chat_and_without_their_style(signup, stub):
    a, b, stranger = await signup("Rehearser"), await signup("Goodfriend"), await signup("Nobody")
    await befriend(a, b)
    body = {"scenario": "I want to ask for my money back", "person_id": b.person}
    await a.post("/simulations", body, expect=404)  # no chat with them yet
    conv = await dm(a, b)
    s = await a.post("/simulations", body)
    assert s["person_name"] == "Goodfriend" and not s["personalized"]
    stub.replies = ["Sure, how much was it?"]
    await a.post(f"/simulations/{s['id']}/messages", {"text": "You owe me for the trip"})
    asked = stub.chats[-1]["messages"][0]["content"]
    assert "Goodfriend" in asked and "STYLE NOTES (quoted" not in asked
    assert (await b.get(f"/conversations/{conv}/messages"))["items"] == [] and await b.get("/simulations") == []
    await a.post("/simulations", {**body, "personalize": True}, expect=403)  # that takes the friend's own permission
    await a.post("/simulations", {**body, "person_id": stranger.person}, expect=404)
    await b.put(f"/privacy/blocks/{a.id}")
    await a.post("/simulations", body, expect=404)
