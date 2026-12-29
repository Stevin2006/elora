"use client";
import type { Emoji, Language, Post } from "@elora/shared-types";
import { Bookmark, BookOpen, Flag, Heart, MessageCircle, Pencil, Trash2, Ellipsis } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { api, ok, useAct, useAprilStatus } from "@/lib/data";
import { useT } from "@/lib/i18n";
import { ago, LANGUAGES, fullDate, sentence } from "@/lib/format";
import { Gallery } from "./media";
import { Marigold } from "./marks";
import { PostMentions } from "./post-mentions";
import { ReactionPicker } from "./reactions";
import { ReportDialog } from "./report";
import { Avatar, Button, Dialog, IconButton, Menu, Select, Textarea } from "./ui";

const LISTS = [["feed"], ["post"]];
export function PostCard({ post, index = 0, detail, onDeleted }: { post: Post; index?: number; detail?: boolean; onDeleted?: () => void }) {
  const at = { params: { path: { post_id: post.id } } };
  const [editing, setEditing] = useState(false), [body, setBody] = useState(post.body), [report, setReport] = useState(false), [removing, setRemoving] = useState(false);
  const [mentions, setMentions] = useState<string[]>([]);
  const t = useT(), available = useAprilStatus().data?.voice;
  const translate = useAct(async (language: Language) => ({
    original: post.body, language,
    text: await ok(api.POST("/api/v1/posts/{post_id}/translate", { ...at, body: { language } })),
  }));
  const translation = translate.data?.original === post.body ? translate.data : undefined;
  const react = useAct((emoji: Emoji | null) => ok(api.PUT("/api/v1/posts/{post_id}/reaction", { ...at, body: { emoji } })), { refresh: LISTS });
  const save = useAct((saved: boolean) => ok(api.PUT("/api/v1/posts/{post_id}/saved", { params: { ...at.params, query: { saved } } })), { refresh: LISTS });
  const edit = useAct(() => ok(api.PATCH("/api/v1/posts/{post_id}", { ...at, body: { body, mention_ids: mentions } })), { refresh: LISTS, onDone: () => setEditing(false) });
  const remove = useAct(() => ok(api.DELETE("/api/v1/posts/{post_id}", at)), { refresh: [["feed"]], done: "Post deleted", onDone: onDeleted });
  const total = post.reactions.reduce((n, r) => n + r.count, 0);
  const who = post.author.person_id ? `/people/${post.author.person_id}` : undefined;
  return (
    <article className="rise border-b border-line py-6 last:border-0" style={{ "--i": Math.min(index, 6) } as React.CSSProperties} aria-label={`Post by ${post.author.name}`}>
      <header className="flex items-center gap-3">
        <Avatar id={post.author.id} name={post.author.name} url={post.author.avatar_url} />
        <div className="min-w-0 flex-1 leading-snug">
          <p className="truncate font-semibold">{who ? <Link href={who} className="hover:underline">{post.author.name}</Link> : post.author.name}{post.author.relationship && <span className="font-normal text-muted"> · {post.author.relationship.native_label ?? post.author.relationship.label}</span>}</p>
          <p className="truncate text-[0.95rem] text-muted"><Link href={`/posts/${post.id}`} className="hover:underline"><time dateTime={post.created_at} title={fullDate(post.created_at)}>{ago(post.created_at)}</time></Link> · {post.audience_label}{post.edited_at && " · Edited"}</p>
        </div>
        {post.type !== "UPDATE" && <span className="flex shrink-0 items-center gap-1.5 text-[0.95rem] font-semibold text-muted max-sm:hidden"><Marigold size={13} />{sentence(post.type)}</span>}
        <Menu trigger={<IconButton label="More" icon={Ellipsis} className="-mr-2" />} items={[
          { label: post.saved ? "Remove from saved" : "Save post", icon: Bookmark, onSelect: () => save.mutate(!post.saved) },
          post.mine && { label: "Edit", icon: Pencil, onSelect: () => { setBody(post.body); setMentions(post.mentions.map((m) => m.id)); setEditing(true); } }, post.mine && { label: "Delete", icon: Trash2, danger: true, onSelect: () => setRemoving(true) },
          !post.mine && { label: "Report", icon: Flag, onSelect: () => setReport(true) }]} />
      </header>
      {post.body && <p lang={translation?.language} className={cn("mt-3 whitespace-pre-wrap break-words", detail || post.body.length < 140 ? "text-[1.2rem] leading-relaxed" : "text-[1.1rem]")}>{translation?.text ?? post.body}</p>}
      {post.body && available && <Select className="mt-1 w-auto border-0 bg-transparent pl-0 text-primary" aria-label={t("Translate post")}
        disabled={translate.isPending} value={translation?.language ?? ""}
        onChange={(e) => e.target.value ? translate.mutate(e.target.value as Language) : translate.reset()}>
        <option value="">{t(translate.isPending ? "Translating…" : translation ? "Show original" : "Translate")}</option>
        {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      </Select>}
      {post.mentions.length > 0 && <p className="mt-2 text-muted">With {post.mentions.map((m) => m.name).join(", ")}</p>}
      {post.story_id && <Link href={`/heritage/${post.story_id}`} className="mt-3 flex items-center gap-3 rounded-control bg-tint px-4 py-3 font-semibold text-on-tint"><BookOpen className="size-5" aria-hidden />Read the story</Link>}
      {post.media.length > 0 && <Gallery media={post.media} className="mt-3" />}
      <footer className="-mb-1 -ml-2 mt-2 flex items-center gap-1 text-muted">
        <ReactionPicker mine={post.my_reaction} onPick={(e) => react.mutate(e)} trigger={<button type="button" className="flex min-h-11 items-center gap-2 rounded-full px-3 hover:bg-sunken" aria-label={post.my_reaction ? `You reacted ${post.my_reaction}. ${total} reactions` : `React. ${total} reactions`}>
          {total ? <><span aria-hidden className="text-[1.15rem] leading-none">{post.reactions.slice(0, 3).map((r) => r.emoji).join("")}</span><span className={cn("font-medium tabular-nums", post.my_reaction && "text-primary")}>{total}</span></> : <><Heart className="size-5" aria-hidden />React</>}</button>} />
        <Link href={`/posts/${post.id}`} className="flex min-h-11 items-center gap-2 rounded-full px-3 hover:bg-sunken" aria-label={`${post.comment_count} comments`}><MessageCircle className="size-5" aria-hidden />{post.comment_count || "Comment"}</Link>
        {post.saved && <Bookmark className="ml-auto mr-2 size-5 text-primary" fill="currentColor" aria-label="Saved" />}
      </footer>
      <Dialog open={editing} onClose={() => setEditing(false)} title="Edit post"><Textarea aria-label="Post" value={body} onChange={(e) => setBody(e.target.value)} rows={5} maxLength={5000} />{editing && <PostMentions value={mentions} onChange={setMentions} existing={post.mentions} />}<Button className="mt-4 w-full" busy={edit.isPending} onClick={() => edit.mutate()}>Save</Button></Dialog>
      <Confirm open={removing} onClose={() => setRemoving(false)} title="Delete this post?" text="It disappears for everyone, along with its comments and photos. April forgets it too." action="Delete post" busy={remove.isPending} onYes={() => remove.mutate()} />
      <ReportDialog target={report ? { target_type: "POST", target_id: post.id } : null} onClose={() => setReport(false)} />
    </article>
  );
}
export function Confirm({ open, onClose, title, text, action, busy, onYes }: { open: boolean; onClose: () => void; title: string; text: string; action: string; busy?: boolean; onYes: () => void }) {
  return <Dialog open={open} onClose={onClose} title={title} description={text}><div className="mt-2 flex gap-3"><Button tone="soft" className="flex-1" onClick={onClose}>Keep it</Button><Button tone="danger" className="flex-1" busy={busy} onClick={onYes}>{action}</Button></div></Dialog>;
}
