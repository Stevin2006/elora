"use client";
import type { Comment } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { Ellipsis, Flag, Send, Trash2 } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { PostCard } from "@/components/post";
import { ReportDialog } from "@/components/report";
import { Avatar, Button, IconButton, Loaded, Menu, Page, Skeleton, Textarea } from "@/components/ui";
import { api, ok, useAct } from "@/lib/data";
import { ago } from "@/lib/format";
export default function PostPage() {
  const { id } = useParams<{ id: string }>(), router = useRouter(), at = { params: { path: { post_id: id } } };
  const post = useQuery({ queryKey: ["post", id], queryFn: () => ok(api.GET("/api/v1/posts/{post_id}", at)) });
  const comments = useQuery({ queryKey: ["comments", id], queryFn: () => ok(api.GET("/api/v1/posts/{post_id}/comments", at)) });
  const [text, setText] = useState(""), [reply, setReply] = useState<Comment | null>(null), [report, setReport] = useState<string | null>(null);
  const refresh = [["comments", id], ["post", id], ["feed"]];
  const add = useAct(() => ok(api.POST("/api/v1/posts/{post_id}/comments", { ...at, body: { body: text.trim(), parent_id: reply?.id ?? null } })), { refresh, onDone: () => { setText(""); setReply(null); } });
  const remove = useAct((comment_id: string) => ok(api.DELETE("/api/v1/comments/{comment_id}", { params: { path: { comment_id } } })), { refresh });
  const line = (c: Comment) => (
    <div className="flex gap-3"><Avatar id={c.author.id} name={c.author.name} url={c.author.avatar_url} size={38} />
      <div className="min-w-0 flex-1">{c.deleted ? <p className="py-2 italic text-muted">Comment deleted</p> : <><div className="w-fit max-w-full rounded-[20px] rounded-tl-md bg-sunken px-4 py-2.5"><p className="font-semibold leading-snug">{c.author.name}</p><p className="whitespace-pre-wrap break-words">{c.body}</p></div>
        <div className="flex items-center gap-1 pl-3 text-[0.95rem] text-muted"><time dateTime={c.created_at}>{ago(c.created_at)}</time>{!c.parent_id && <Button size="sm" tone="quiet" className="text-muted" onClick={() => setReply(c)}>Reply</Button>}
          <Menu trigger={<IconButton label="Comment options" icon={Ellipsis} className="size-9" />} items={[c.mine ? { label: "Delete", icon: Trash2, danger: true, onSelect: () => remove.mutate(c.id) } : { label: "Report", icon: Flag, onSelect: () => setReport(c.id) }]} /></div></>}</div></div>
  );
  return (
    <Page title="Post" back>
      <Loaded query={post} loading={<Skeleton className="h-64 rounded-card" />}>{(p) => <PostCard post={p} detail onDeleted={() => router.push("/")} />}</Loaded>
      <section aria-label="Comments" className="mt-7 grid gap-5">
        <Loaded query={comments}>{(all) => all.length ? <>{all.filter((c) => !c.parent_id).map((c) => <div key={c.id} className="grid gap-3">{line(c)}{all.filter((r) => r.parent_id === c.id).map((r) => <div key={r.id} className="ml-12">{line(r)}</div>)}</div>)}</> : <p className="text-muted">No comments yet.</p>}</Loaded>
        <form className="sticky bottom-20 rounded-card bg-surface p-2.5 shadow-lift ring-1 ring-line lg:bottom-4" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add.mutate(); }}>
          {reply && <p className="flex items-center justify-between px-3 text-muted">Replying to {reply.author.name}<Button size="sm" tone="quiet" onClick={() => setReply(null)}>Cancel</Button></p>}
          <div className="flex items-end gap-2"><Textarea aria-label="Write a comment" placeholder="Write a comment" rows={1} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} className="border-0 bg-transparent focus:ring-0" /><IconButton label="Send comment" icon={Send} type="submit" disabled={!text.trim() || add.isPending} className="bg-primary text-on-primary hover:bg-primary hover:text-on-primary" /></div>
        </form>
      </section>
      <ReportDialog target={report ? { target_type: "COMMENT", target_id: report } : null} onClose={() => setReport(null)} />
    </Page>
  );
}
