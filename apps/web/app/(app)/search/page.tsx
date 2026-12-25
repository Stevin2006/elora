"use client";
import { byCloseness, standing } from "@elora/core";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { BookOpen, CalendarDays, MessageCircle, Newspaper, Search as SearchIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar, Badge, Empty, Input, Page, SkeletonList } from "@/components/ui";
import { PostCard } from "@/components/post";
import { StoryGrid } from "@/components/story-grid";
import { api, ok, useMe, useTree } from "@/lib/data";
import { useT } from "@/lib/i18n";
import { ago, sentence } from "@/lib/format";
const ICON = { POST: Newspaper, MESSAGE: MessageCircle, STORY: BookOpen, EVENT: CalendarDays };
export default function SearchPage() {
  const t = useT(), [text, setText] = useState(""), [q, setQ] = useState("");
  useEffect(() => { const x = setTimeout(() => setQ(text.trim()), 250); return () => clearTimeout(x); }, [text]);
  const on = q.length > 1;
  const people = useQuery({ queryKey: ["search", "people", q], enabled: on, placeholderData: keepPreviousData, queryFn: () => ok(api.GET("/api/v1/relationships/search", { params: { query: { q } } })) });
  const things = useQuery({ queryKey: ["search", "things", q], enabled: on, placeholderData: keepPreviousData, queryFn: () => ok(api.GET("/api/v1/search", { params: { query: { q } } })) });
  const done = people.data && things.data, none = done && !people.data.length && !things.data.length;
  return (
    <Page title={t("Search")} intro="Search relatives, friends, posts, messages, stories and events you can already open. Anyone else, by their exact username.">
      <div className="relative"><SearchIcon className="absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden /><Input id="explore-search" type="search" aria-label="Search" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="A name, a recipe, a place" maxLength={60} className="min-h-13 pl-12 text-[1.15rem]" /></div>
      <div className="mt-7 grid gap-8" aria-live="polite">
        {!on && <Browse />}{on && !done && <SkeletonList n={4} />}{on && none && <Empty title={`Nothing for "${q}"`}>Try a shorter word, or another spelling. To find someone outside your family, type their whole username.</Empty>}
        {on && !!people.data?.length && <section aria-label="People"><h2 className="mb-2 text-[1.2rem]">People</h2><ul className="grid gap-1">{people.data.map((d) => { const p = d.person; return <li key={p.id}><Link href={`/people/${p.id}`} className="flex items-center gap-3 rounded-control p-2.5 hover:bg-sunken"><Avatar id={p.id} name={p.name} url={p.avatar_url} /><span className="min-w-0 flex-1"><span className="flex items-center gap-2 font-semibold">{p.name}{!d.in_my_networks && d.relationships.length > 0 && <Badge>Through the tree</Badge>}</span><span className="block text-muted">{standing(d)}</span></span></Link></li>; })}</ul></section>}
        {on && !!things.data?.length && <section aria-label="Everything else"><h2 className="mb-2 text-[1.2rem]">Posts, messages and stories</h2><ul className="grid gap-1">{things.data.map((h) => { const Icon = ICON[h.kind]; return <li key={h.kind + h.id}><Link href={h.link} className="flex gap-3 rounded-control p-2.5 hover:bg-sunken"><span className="grid size-11 shrink-0 place-items-center rounded-full bg-tint text-on-tint"><Icon className="size-5" aria-hidden /></span><span className="min-w-0"><span className="block font-semibold">{h.title || h.author?.name || sentence(h.kind)}</span><span className="block break-words">{h.excerpt}</span><span className="text-[0.95rem] text-muted">{sentence(h.kind)}{h.author && h.title ? ` · ${h.author.name}` : ""} · {ago(h.when)}</span></span></Link></li>; })}</ul></section>}
      </div>
    </Page>
  );
}
/** Somewhere to start before anything is typed. */
function Browse() {
  const me = useMe().data!, tree = useTree().data, stories = useQuery({ queryKey: ["stories", "newest"], queryFn: () => ok(api.GET("/api/v1/stories")) }).data?.slice(0, 2);
  const memories = useQuery({ queryKey: ["feed", "explore"], queryFn: () => ok(api.GET("/api/v1/feed", { params: { query: { kind: "memories" } } })) }).data?.items.slice(0, 2), people = byCloseness(tree).filter((n) => n.id !== me.person_id).slice(0, 12);
  const more = "font-semibold text-primary", top = "mb-3 flex items-baseline justify-between";
  return <>
    {people.length > 0 && <section aria-label="Your relatives"><div className={top}><h2 className="text-[1.25rem]">Your relatives</h2><Link href="/tree/discover" className={more}>Discover relations</Link></div><ul className="grid grid-cols-3 gap-x-2 gap-y-5 sm:grid-cols-6">{people.map((n) => <li key={n.id}><Link href={`/people/${n.id}`} className="grid justify-items-center gap-1 rounded-control p-1 text-center hover:bg-sunken"><Avatar id={n.id} name={n.name} url={n.avatar_url} size={60} faded={n.is_deceased} /><span className="w-full truncate font-medium">{n.name.split(" ")[0]}</span><span className="line-clamp-1 text-[0.9rem] text-muted">{n.relationship?.label}</span></Link></li>)}</ul></section>}
    {!!stories?.length && <section aria-label="Newest stories"><div className={top}><h2 className="text-[1.25rem]">Newest stories</h2><Link href="/heritage" className={more}>All stories</Link></div><StoryGrid stories={stories} /></section>}
    {!!memories?.length && <section aria-label="Memories"><div className={top}><h2 className="text-[1.25rem]">Memories</h2><Link href="/?view=memories" className={more}>All memories</Link></div><div className="grid grid-cols-[minmax(0,1fr)] gap-5">{memories.map((p, i) => <PostCard key={p.id} post={p} index={i} />)}</div></section>}
  </>;
}
