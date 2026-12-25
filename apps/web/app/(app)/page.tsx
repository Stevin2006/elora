"use client";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Cake } from "lucide-react";
import type { components } from "@elora/shared-types";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Composer } from "@/components/composer";
import { Kolam } from "@/components/kolam";
import { PostCard } from "@/components/post";
import { Avatar, Button, buttonClass, DateChip, Empty, Loaded, Notice, Skeleton, Tabs } from "@/components/ui";
import { api, ok, useBirthdays, useEvents, useFamilies, useMe } from "@/lib/data";
import { clock, until } from "@/lib/format";
import { useT } from "@/lib/i18n";

type FeedPage = components["schemas"]["FeedPage"];
export default function HomePage() {
  const t = useT(), me = useMe().data!, families = useFamilies().data;
  const [scope, setScope] = useState("all"), [order, setOrder] = useState<"latest" | "meaningful">("latest");
  const saved = scope === "saved";
  const q = useInfiniteQuery({
    queryKey: ["feed", scope, order], initialPageParam: "", getNextPageParam: (p: FeedPage) => p.next_cursor ?? undefined,
    queryFn: ({ pageParam }): Promise<FeedPage> => ok(api.GET("/api/v1/feed", { params: { query: { family_id: saved || scope === "all" ? undefined : scope, saved, order, cursor: pageParam || undefined } } })),
  });
  const end = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = q;
  useEffect(() => { const el = end.current; if (!el || !hasNextPage) return; const o = new IntersectionObserver((x) => { if (x[0]?.isIntersecting && !isFetchingNextPage) void fetchNextPage(); }, { rootMargin: "600px" }); o.observe(el); return () => o.disconnect(); }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  const posts = q.data?.pages.flatMap((p) => p.items);
  const hour = new Date().getHours();
  return (
    <div className="mx-auto grid max-w-[68rem] grid-cols-[minmax(0,1fr)] gap-8 px-4 pb-10 pt-4 sm:px-8 lg:pt-8 xl:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="mx-auto grid w-full max-w-[40rem] grid-cols-[minmax(0,1fr)] content-start gap-5">
        <h1 className="text-[1.9rem] sm:text-[2.2rem]">{hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"}, {me.display_name.split(" ")[0]}</h1>
        <div className="xl:hidden"><Upcoming limit={2} /></div>
        <Composer />
        <div className="flex items-center gap-2"><div className="min-w-0 flex-1"><Tabs label="Show posts from" value={scope} onChange={setScope} options={[["all", t("All families")], ...(families ?? []).map((f) => [f.id, f.name] as const), ["saved", "Saved"]]} /></div>
          {!saved && <Button size="sm" tone="quiet" className="text-muted" onClick={() => setOrder(order === "latest" ? "meaningful" : "latest")} aria-label={`Sorted by ${order === "latest" ? "newest first" : "family news first"}. Change`}>{order === "latest" ? "Newest first" : "News first"}</Button>}</div>
        {q.error && !posts ? <Notice tone="error"><p>{q.error.message}</p><Button size="sm" tone="danger" className="mt-2" onClick={() => q.refetch()}>Try again</Button></Notice>
          : !posts ? <div role="status" aria-label="Loading posts" className="grid gap-5"><Skeleton className="h-64 rounded-card" /><Skeleton className="h-40 rounded-card" /></div>
          : posts.length ? posts.map((p, i) => <PostCard key={p.id} post={p} index={i} />)
          : saved ? <Empty title="Nothing saved yet">Save a post from its menu to find it here later.</Empty>
          : families?.length === 0 ? <Empty title="Bring your family in" action={<Link href="/families" className={buttonClass()}>Create or join a family</Link>}>Posts, calls and stories all start with a family.</Empty>
          : <Empty title="It's quiet here">Be the first to share something. A photo of lunch counts.</Empty>}
        <div ref={end} />{isFetchingNextPage && <Skeleton className="h-40 rounded-card" />}
        {posts && posts.length > 4 && !hasNextPage && <p className="py-4 text-center text-muted">That's everything. Maybe call someone?</p>}
      </div>
      <aside className="hidden content-start gap-6 xl:grid" aria-label="At a glance">
        <Link href="/april" className="group grid justify-items-start gap-3 rounded-card bg-[#2b1260] p-5 text-white"><Kolam size={54} weight={4} className="text-[#c4b0ff]" /><span className="display text-xl">What did I miss this week?</span><span className="text-white/75">Ask April. She only looks at what your family has shared with you.</span></Link>
        <Upcoming limit={5} />
      </aside>
    </div>
  );
}
function Upcoming({ limit }: { limit: number }) {
  const events = useEvents(), birthdays = useBirthdays().data ?? [], t = useT();
  return (
    <section aria-label={t("Coming up")}>
      <div className="mb-2 flex items-baseline justify-between"><h2 className="text-[1.15rem]">{t("Coming up")}</h2><Link href="/events" className="font-semibold text-primary">See all</Link></div>
      <Loaded query={events} loading={<Skeleton className="h-28" />}>{(list) => {
        const rows = [...list.map((e) => ({ id: e.id, at: Date.parse(e.starts_at), title: e.title, when: `${until(e.starts_at)}${e.all_day ? "" : `, ${clock(e.starts_at)}`}`, person: null as null | (typeof birthdays)[number]["person"] })),
          ...birthdays.map((b) => ({ id: b.person.id, at: Date.parse(b.date), title: `${b.person.name}'s birthday`, when: b.days_away === 0 ? "Today" : b.days_away === 1 ? "Tomorrow" : `In ${b.days_away} days`, person: b.person }))].sort((a, b) => a.at - b.at).slice(0, limit);
        return rows.length ? <ul className="grid gap-1">{rows.map((r) => <li key={r.id}><Link href={r.person ? `/people/${r.person.id}` : "/events"} className="flex items-center gap-3 rounded-control p-2 hover:bg-sunken">{r.person ? <Avatar id={r.person.id} name={r.person.name} url={r.person.avatar_url} size={42} /> : <DateChip at={r.at} />}<span className="min-w-0"><span className="block truncate font-semibold leading-snug">{r.title}</span><span className="flex items-center gap-1.5 text-[0.95rem] text-muted">{r.person && <Cake className="size-4" aria-hidden />}{r.when}</span></span></Link></li>)}</ul> : <p className="text-muted">Nothing planned. <Link href="/events" className="font-semibold text-primary">Add an event</Link></p>;
      }}</Loaded>
    </section>
  );
}
