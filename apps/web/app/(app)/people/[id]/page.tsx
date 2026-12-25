"use client";
import { useQuery } from "@tanstack/react-query";
import { Ban, Ellipsis, Flag } from "lucide-react";
import { useParams } from "next/navigation";
import { useState } from "react";
import { PersonActions } from "@/components/person-actions";
import { Confirm, PostCard } from "@/components/post";
import { RelationshipPath } from "@/components/relationship";
import { ReportDialog } from "@/components/report";
import { Avatar, IconButton, Loaded, Menu, Notice, Page, Skeleton, Toggle } from "@/components/ui";
import { api, ok, useAct, useMe } from "@/lib/data";
import { fullDate } from "@/lib/format";
export default function PersonPage() {
  const { id } = useParams<{ id: string }>(), me = useMe().data;
  const q = useQuery({ queryKey: ["person", id], queryFn: () => ok(api.GET("/api/v1/relationships/with/{person_id}", { params: { path: { person_id: id } } })) });
  const user = q.data?.person.user_id;
  const posts = useQuery({ queryKey: ["feed", "author", user], enabled: !!user, queryFn: () => ok(api.GET("/api/v1/feed", { params: { query: { author_id: user! } } })) });
  const [report, setReport] = useState(false), [blocking, setBlocking] = useState(false), relative = !!q.data?.in_my_networks;
  const at = { params: { path: { person_id: id } } };
  const saved = useQuery({ queryKey: ["preferences", id], enabled: relative, queryFn: () => ok(api.GET("/api/v1/people/{person_id}/preferences", at)) });
  const prefs = { nudges: saved.data?.nudges ?? true, briefings: saved.data?.briefings ?? true };
  const block = useAct(() => ok(api.PUT("/api/v1/privacy/blocks/{user_id}", { params: { path: { user_id: user! } } })), { done: "Blocked", refresh: [["feed"], ["conversations"], ["tree"], ["blocks"], ["person", id]], onDone: () => setBlocking(false) });
  const pref = useAct((body: typeof prefs) => ok(api.PUT("/api/v1/people/{person_id}/preferences", { ...at, body })), { refresh: [["briefing", id], ["preferences", id]] });
  return (
    <Page title={q.data?.person.name ?? "Profile"} back actions={user && user !== me?.id ? <Menu trigger={<IconButton label="More" icon={Ellipsis} />} items={[{ label: "Report", icon: Flag, onSelect: () => setReport(true) }, { label: "Block", icon: Ban, danger: true, onSelect: () => setBlocking(true) }]} /> : null}>
      <Loaded query={q} loading={<Skeleton className="h-60 rounded-card" />}>{({ person: p, relationships, in_my_networks }) => (
        <div className="grid gap-6">
          <div className="flex items-center gap-5"><Avatar id={p.id} name={p.name} url={p.avatar_url} size={104} faded={p.is_deceased} /><div className="text-muted">{p.relationship && <p className="text-xl font-semibold text-text">Your {p.relationship.label}{p.relationship.native_label && <span className="font-normal text-muted"> · {p.relationship.native_label}</span>}</p>}{p.birth_date && <p>Born {fullDate(p.birth_date)}</p>}{p.is_deceased && <p>In loving memory</p>}{!p.claimed && !p.is_deceased && <p>Not on Elora yet</p>}</div></div>
          {in_my_networks && <PersonActions person={p} />}
          {!in_my_networks && <Notice>You found each other through the tree, but you aren't in a family together on Elora. Being related doesn't share anyone's posts, and you can message or call once one of you invites the other to a family.</Notice>}
          {relationships.length > 0 && <section aria-label="How you're related" className="card grid gap-6 p-5">{relationships.map((r) => <RelationshipPath key={r.path.map((s) => s.person.id).join()} r={r} />)}</section>}
          {user && user !== me?.id && in_my_networks && <section className="card divide-y divide-line px-5 py-1" aria-label="April and this person"><Toggle label="Suggest when to reach out" hint="April may remind you about birthdays, promises and long gaps." checked={prefs.nudges} onChange={(nudges) => pref.mutate({ ...prefs, nudges })} /><Toggle label="Show a briefing before calls" checked={prefs.briefings} onChange={(briefings) => pref.mutate({ ...prefs, briefings })} /></section>}
          {!!posts.data?.items.length && <section aria-label="Posts" className="grid gap-5"><h2 className="text-[1.3rem]">Recent posts</h2>{posts.data.items.map((x, i) => <PostCard key={x.id} post={x} index={i} />)}</section>}
        </div>)}</Loaded>
      <ReportDialog target={report && user ? { target_type: "USER", target_id: user } : null} onClose={() => setReport(false)} />
      <Confirm open={blocking} onClose={() => setBlocking(false)} title={`Block ${q.data?.person.name}?`} text="You won't see each other's posts or be able to message or call. They aren't told. You can undo this in Settings." action="Block" busy={block.isPending} onYes={() => block.mutate()} />
    </Page>
  );
}
