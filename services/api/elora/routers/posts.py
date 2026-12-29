import uuid
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Query
from pydantic import Field
from sqlalchemy import and_, delete, func, select, tuple_
from sqlalchemy.dialects.postgresql import insert

from ..april import provider
from ..authz import family_ids, is_blocked, not_blocked, post_visible, require_family, require_post, shares_family
from ..deps import DB, Me
from ..errors import forbidden, invalid, not_found
from ..infra import enqueue, publish
from ..models import (
    Comment,
    FamilyMembership,
    FamilyNetwork,
    MediaAsset,
    Post,
    PostAudience,
    PostMedia,
    PostMention,
    Reaction,
    SavedPost,
    Story,
)
from ..notify import notify
from ..security import now
from ..views import (
    MediaView,
    Model,
    Ok,
    UserCard,
    decode_cursor,
    encode_cursor,
    kin_lookup,
    media_view,
    user_cards,
)
from .stories import TranslateIn

router = APIRouter(tags=["feed"])
# What the home page's filters mean.
KINDS = {"moments": ["UPDATE", "MILESTONE"], "announcements": ["ANNOUNCEMENT"], "memories": ["STORY"],
         "events": ["BIRTHDAY", "ANNIVERSARY"]}
Emoji = Literal["❤️", "😂", "😮", "😢", "🙏", "🎉", "👍"]
PostType = Literal["UPDATE", "ANNOUNCEMENT", "MILESTONE", "BIRTHDAY", "ANNIVERSARY", "STORY"]


class Audience(Model):
    family_ids: list[uuid.UUID] = Field(default=[], max_length=20)
    user_ids: list[uuid.UUID] = Field(default=[], max_length=100)
    only_me: bool = False
    hide_branches: list[Literal["MATERNAL", "PATERNAL"]] = Field(default=[], max_length=2)


class PostIn(Model):
    type: PostType = "UPDATE"
    body: str = Field("", max_length=5000)
    media_ids: list[uuid.UUID] = Field(default=[], max_length=10)
    mention_ids: list[uuid.UUID] = Field(default=[], max_length=30)
    story_id: uuid.UUID | None = None
    audience: Audience


class PostEdit(Model):
    mention_ids: list[uuid.UUID] | None = Field(None, max_length=30)
    body: str = Field(max_length=5000)


class ReactionCount(Model):
    emoji: str
    count: int


class PostView(Model):
    id: uuid.UUID
    author: UserCard
    type: str
    body: str
    media: list[MediaView]
    audience_label: str
    story_id: uuid.UUID | None
    mentions: list[UserCard]
    reactions: list[ReactionCount]
    my_reaction: str | None
    comment_count: int
    saved: bool
    mine: bool
    created_at: datetime
    edited_at: datetime | None


class FeedPage(Model):
    items: list[PostView]
    next_cursor: str | None


class CommentIn(Model):
    body: str = Field(min_length=1, max_length=2000)
    parent_id: uuid.UUID | None = None


class CommentView(Model):
    id: uuid.UUID
    parent_id: uuid.UUID | None
    author: UserCard
    body: str
    created_at: datetime
    mine: bool
    deleted: bool


class ReactionIn(Model):
    emoji: Emoji | None = Field(description="null removes the reaction")


async def reactions_for(db: DB, me: uuid.UUID, target: str, ids: list[uuid.UUID]):
    counts: dict[uuid.UUID, list[ReactionCount]] = {}
    for tid, emoji, n in await db.execute(select(Reaction.target_id, Reaction.emoji, func.count()).where(
            Reaction.target_type == target, Reaction.target_id.in_(ids)).group_by(Reaction.target_id, Reaction.emoji)
            .order_by(func.count().desc())):
        counts.setdefault(tid, []).append(ReactionCount(emoji=emoji, count=n))
    mine = dict((await db.execute(select(Reaction.target_id, Reaction.emoji).where(
        Reaction.target_type == target, Reaction.target_id.in_(ids), Reaction.user_id == me))).all())
    return counts, mine


async def set_reaction(db: DB, me: uuid.UUID, target: str, target_id: uuid.UUID, emoji: str | None) -> None:
    if emoji is None:
        await db.execute(delete(Reaction).where(Reaction.user_id == me, Reaction.target_type == target,
                                                Reaction.target_id == target_id))
    else:
        await db.execute(insert(Reaction).values(id=uuid.uuid4(), user_id=me, target_type=target, target_id=target_id,
                                                 emoji=emoji).on_conflict_do_update(
            index_elements=["user_id", "target_type", "target_id"], set_={"emoji": emoji}))
    await db.commit()


async def present(db: DB, me: uuid.UUID, posts: list[Post]) -> list[PostView]:
    if not posts:
        return []
    ids = [p.id for p in posts]
    media: dict[uuid.UUID, list[MediaView]] = {}
    for pid, m in await db.execute(select(PostMedia.post_id, MediaAsset).join(
            MediaAsset, MediaAsset.id == PostMedia.media_id).where(PostMedia.post_id.in_(ids))
            .order_by(PostMedia.position)):
        media.setdefault(pid, []).append(media_view(m))
    mentions: dict[uuid.UUID, list[uuid.UUID]] = {}
    for pid, uid in await db.execute(select(PostMention.post_id, PostMention.user_id).where(
            PostMention.post_id.in_(ids))):
        mentions.setdefault(pid, []).append(uid)
    fams = dict((await db.execute(select(FamilyNetwork.id, FamilyNetwork.name).where(
        FamilyNetwork.id.in_(family_ids(me))))).all())
    aud: dict[uuid.UUID, list[PostAudience]] = {}
    for a in await db.scalars(select(PostAudience).where(PostAudience.post_id.in_(ids))):
        aud.setdefault(a.post_id, []).append(a)
    counts, mine = await reactions_for(db, me, "POST", ids)
    comments = dict((await db.execute(select(Comment.post_id, func.count()).where(
        Comment.post_id.in_(ids), Comment.deleted_at.is_(None), not_blocked(me, Comment.author_id))
        .group_by(Comment.post_id))).all())
    saved = set(await db.scalars(select(SavedPost.post_id).where(SavedPost.user_id == me, SavedPost.post_id.in_(ids))))
    cards = await user_cards(db, {p.author_id for p in posts} | {u for m in mentions.values() for u in m},
                             await kin_lookup(db, me))

    def label(p: Post) -> str:
        rows = aud.get(p.id, [])
        if p.author_id == me and not rows:
            return "Only you"
        # Never name a family the viewer isn't in.
        names = [fams[a.family_network_id] for a in rows if a.family_network_id in fams]
        return ", ".join(names) if names else "Selected people"

    return [PostView(id=p.id, author=cards[p.author_id], type=p.type, body=p.body, media=media.get(p.id, []),
                     audience_label=label(p), story_id=p.story_id,
                     mentions=[cards[u] for u in mentions.get(p.id, []) if u in cards],
                     reactions=counts.get(p.id, []), my_reaction=mine.get(p.id), comment_count=comments.get(p.id, 0),
                     saved=p.id in saved, mine=p.author_id == me, created_at=p.created_at, edited_at=p.edited_at)
            for p in posts]


@router.get("/feed", response_model=FeedPage)
async def feed(me: Me, db: DB, family_id: uuid.UUID | None = None, author_id: uuid.UUID | None = None,
               kind: Literal["moments", "announcements", "memories", "events"] | None = None,
               saved: bool = False, order: Literal["latest", "meaningful"] = "latest", cursor: str | None = None,
               limit: int = Query(20, ge=1, le=50)):
    q = select(Post).where(post_visible(me.id))
    if family_id:
        await require_family(db, me.id, family_id)
        q = q.where(Post.id.in_(select(PostAudience.post_id).where(PostAudience.family_network_id == family_id)))
    if kind:
        q = q.where(Post.type.in_(KINDS[kind]))
    if author_id:
        q = q.where(Post.author_id == author_id)
    if saved:
        q = q.join(SavedPost, and_(SavedPost.post_id == Post.id, SavedPost.user_id == me.id))
    if cursor:
        q = q.where(tuple_(Post.created_at, Post.id) < decode_cursor(cursor))
    rows = list(await db.scalars(q.order_by(Post.created_at.desc(), Post.id.desc()).limit(limit + 1)))
    page, more = rows[:limit], len(rows) > limit
    nxt = encode_cursor(page[-1].created_at, page[-1].id) if more else None
    if order == "meaningful":
        # Reorders within a page only: life news before chatter. No engagement signals are used.
        weight = {"ANNOUNCEMENT": 0, "MILESTONE": 0, "BIRTHDAY": 1, "ANNIVERSARY": 1}
        page = sorted(page, key=lambda p: weight.get(p.type, 2))
    return FeedPage(items=await present(db, me.id, page), next_cursor=nxt)


@router.post("/posts", response_model=PostView, status_code=201)
async def create_post(body: PostIn, me: Me, db: DB):
    a = body.audience
    if a.only_me == bool(a.family_ids or a.user_ids):
        raise invalid("Choose who can see this post", "audience_required")
    if not body.body.strip() and not body.media_ids and not body.story_id:
        raise invalid("Write something or add a photo")
    for fid in a.family_ids:
        await require_family(db, me.id, fid)
    for uid in {*a.user_ids, *body.mention_ids}:
        if uid != me.id and not await shares_family(db, me.id, uid):
            raise not_found("Relative")
    media = list(await db.scalars(select(MediaAsset).where(
        MediaAsset.id.in_(body.media_ids), MediaAsset.owner_id == me.id,
        MediaAsset.status.in_(["READY", "PROCESSING"]))))
    if len(media) != len(set(body.media_ids)):
        raise invalid("One of the files hasn't finished uploading")
    if body.story_id:
        story = await db.get(Story, body.story_id)
        if not story or story.deleted_at or story.visibility != "FAMILY" or \
                set(a.family_ids) != {story.family_network_id}:
            raise invalid("A story can only be shared with the family it belongs to")
        await require_family(db, me.id, story.family_network_id)
    if a.hide_branches:
        if not a.family_ids or a.user_ids or body.story_id:
            raise invalid("Choose families for branch privacy")
        kin = await kin_lookup(db, me.id)
        if not kin.me:
            raise invalid("Link your profile to the tree first")
        # Store only explicit recipients. No overlapping network, search or notification can bypass this.
        members = await db.execute(select(FamilyMembership.person_id, FamilyMembership.user_id).where(
            FamilyMembership.family_network_id.in_(a.family_ids), FamilyMembership.status == "ACTIVE",
            FamilyMembership.user_id.is_not(None), FamilyMembership.user_id != me.id))
        sides = kin.graph.branches(kin.me)
        for side in a.hide_branches:  # hiding from nobody would show the post to the very people it was meant to miss
            if not any(side in s for s in sides.values()):
                parent = "mother" if side == "MATERNAL" else "father"
                raise invalid(f"The tree doesn't say who your {parent} is, so that side can't be hidden. "
                              f"Add your {parent} and their gender to the tree, or choose people one by one.")
        allowed = {uid for pid, uid in members if pid in kin.people and
                   not sides.get(pid, set()).intersection(a.hide_branches)}
        if not allowed:
            raise invalid("No relatives remain. Choose another branch or Only me.")
        a.user_ids, a.family_ids = list(allowed), []
    post = Post(id=uuid.uuid4(), author_id=me.id, type=body.type, body=body.body.strip(), story_id=body.story_id)
    db.add(post)
    await db.flush()
    db.add_all([PostAudience(post_id=post.id, family_network_id=f) for f in set(a.family_ids)]
               + [PostAudience(post_id=post.id, user_id=u) for u in set(a.user_ids)]
               + [PostMedia(post_id=post.id, media_id=m, position=i) for i, m in enumerate(body.media_ids)]
               + [PostMention(post_id=post.id, user_id=u) for u in set(body.mention_ids)])
    await enqueue(db, "index", {"type": "POST", "id": post.id})
    await db.flush()
    # A mention notifies only someone who can already see the post.
    visible_to = await audience_ids(db, post)
    for u in set(body.mention_ids) & visible_to - {me.id}:
        await notify(db, u, "MENTION", "You were mentioned in a post", post.body[:120], f"/posts/{post.id}")
    if body.type == "ANNOUNCEMENT":
        for u in visible_to - {me.id} - set(body.mention_ids):
            await notify(db, u, "ANNOUNCEMENT", "Family announcement", post.body[:120], f"/posts/{post.id}")
    await db.commit()
    await publish(visible_to, "feed.changed", {"post_id": post.id})
    return (await present(db, me.id, [post]))[0]


async def audience_ids(db: DB, post: Post) -> set[uuid.UUID]:
    rows = await db.scalars(select(FamilyMembership.user_id).join(
        PostAudience, PostAudience.family_network_id == FamilyMembership.family_network_id).where(
        PostAudience.post_id == post.id, FamilyMembership.status == "ACTIVE", FamilyMembership.user_id.is_not(None)))
    direct = await db.scalars(select(PostAudience.user_id).where(PostAudience.post_id == post.id,
                                                                 PostAudience.user_id.is_not(None)))
    ids = {*rows, *direct}
    return {u for u in ids if u == post.author_id or not await is_blocked(db, u, post.author_id)} | {post.author_id}


@router.get("/posts/{post_id}", response_model=PostView)
async def get_post(post_id: uuid.UUID, me: Me, db: DB):
    return (await present(db, me.id, [await require_post(db, me.id, post_id)]))[0]


async def _own(db: DB, me: uuid.UUID, post_id: uuid.UUID) -> Post:
    post = await require_post(db, me, post_id)
    if post.author_id != me:
        raise forbidden("Only the author can change this post")
    return post


@router.patch("/posts/{post_id}", response_model=PostView)
async def edit_post(post_id: uuid.UUID, body: PostEdit, me: Me, db: DB):
    post = await _own(db, me.id, post_id)
    if not body.body.strip() and not post.story_id and not await db.scalar(
            select(PostMedia.media_id).where(PostMedia.post_id == post.id)):
        raise invalid("Write something or add a photo")
    if body.mention_ids is not None:
        previous = set(await db.scalars(select(PostMention.user_id).where(PostMention.post_id == post.id)))
        current = set(body.mention_ids)
        added = current - previous
        for uid in added:
            if uid != me.id and not await shares_family(db, me.id, uid):
                raise not_found("Relative")
        await db.execute(delete(PostMention).where(PostMention.post_id == post.id,
                                                   PostMention.user_id.in_(previous - current)))
        db.add_all([PostMention(post_id=post.id, user_id=u) for u in added])
        if added:
            visible_to = await audience_ids(db, post)
            for u in (added & visible_to) - {me.id}:
                await notify(db, u, "MENTION", "You were mentioned in a post", body.body.strip()[:120], f"/posts/{post.id}")
    post.body, post.edited_at = body.body.strip(), now()
    await enqueue(db, "index", {"type": "POST", "id": post.id})
    await db.commit()
    return (await present(db, me.id, [post]))[0]


@router.post("/posts/{post_id}/translate", response_model=str)
async def translate_post(post_id: uuid.UUID, body: TranslateIn, me: Me, db: DB):
    post = await require_post(db, me.id, post_id)
    if not post.body:
        raise invalid("There is no text to translate")
    await provider.spend(me.id)
    result = await provider.translate_chat(post.body, body.language)
    return result[0] if result else post.body


@router.delete("/posts/{post_id}", response_model=Ok)
async def delete_post(post_id: uuid.UUID, me: Me, db: DB):
    post = await _own(db, me.id, post_id)
    post.deleted_at, post.body = now(), ""
    await enqueue(db, "purge", {"type": "POST", "id": post.id})
    await db.commit()
    return Ok()


@router.put("/posts/{post_id}/reaction", response_model=Ok)
async def react(post_id: uuid.UUID, body: ReactionIn, me: Me, db: DB):
    await require_post(db, me.id, post_id)
    await set_reaction(db, me.id, "POST", post_id, body.emoji)
    return Ok()


@router.put("/posts/{post_id}/saved", response_model=Ok)
async def save(post_id: uuid.UUID, me: Me, db: DB, saved: bool = True):
    await require_post(db, me.id, post_id)
    if saved:
        await db.execute(insert(SavedPost).values(user_id=me.id, post_id=post_id).on_conflict_do_nothing())
    else:
        await db.execute(delete(SavedPost).where(SavedPost.user_id == me.id, SavedPost.post_id == post_id))
    await db.commit()
    return Ok()


@router.get("/posts/{post_id}/comments", response_model=list[CommentView], tags=["comments"])
async def comments(post_id: uuid.UUID, me: Me, db: DB):
    await require_post(db, me.id, post_id)
    rows = list(await db.scalars(select(Comment).where(Comment.post_id == post_id, not_blocked(me.id, Comment.author_id))
                                 .order_by(Comment.created_at).limit(500)))
    parents = {c.parent_id for c in rows if not c.deleted_at}
    rows = [c for c in rows if not c.deleted_at or c.id in parents]
    cards = await user_cards(db, {c.author_id for c in rows}, await kin_lookup(db, me.id))
    return [CommentView(id=c.id, parent_id=c.parent_id, author=cards[c.author_id], body=c.body,
                        created_at=c.created_at, mine=c.author_id == me.id, deleted=bool(c.deleted_at)) for c in rows]


@router.post("/posts/{post_id}/comments", response_model=CommentView, status_code=201, tags=["comments"])
async def comment(post_id: uuid.UUID, body: CommentIn, me: Me, db: DB):
    post = await require_post(db, me.id, post_id)
    if body.parent_id:
        parent = await db.get(Comment, body.parent_id)
        if not parent or parent.post_id != post_id or parent.deleted_at:
            raise not_found("Comment")
    c = Comment(id=uuid.uuid4(), post_id=post_id, author_id=me.id, parent_id=body.parent_id, body=body.body.strip(),
                created_at=now())
    db.add(c)
    await enqueue(db, "index", {"type": "COMMENT", "id": c.id})
    cards = await user_cards(db, [me.id])
    if post.author_id != me.id:
        await notify(db, post.author_id, "COMMENT", f"{cards[me.id].name} commented on your post", c.body[:120],
                     f"/posts/{post_id}")
    await db.commit()
    await publish([post.author_id], "post.changed", {"post_id": post_id})
    return CommentView(id=c.id, parent_id=c.parent_id, author=cards[me.id], body=c.body, created_at=c.created_at,
                       mine=True, deleted=False)


@router.delete("/comments/{comment_id}", response_model=Ok, tags=["comments"])
async def delete_comment(comment_id: uuid.UUID, me: Me, db: DB):
    c = await db.get(Comment, comment_id)
    if not c or c.deleted_at:
        raise not_found("Comment")
    post = await require_post(db, me.id, c.post_id)
    if me.id not in (c.author_id, post.author_id):
        raise forbidden()
    c.deleted_at, c.body = now(), ""
    await enqueue(db, "purge", {"type": "COMMENT", "id": c.id})
    await db.commit()
    return Ok()
