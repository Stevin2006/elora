"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowUp, AudioLines, Cake, Check, Clock, ListFilter, Star, UsersRound } from "lucide-react";
import { byCloseness } from "@elora/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Composer } from "@/components/composer";
import { DemoGuide } from "@/components/demo";
import { Garland } from "@/components/garland";
import { Sparkle } from "@/components/marks";
import { Feed, type Kind } from "@/components/feed";
import { Avatar, Button, buttonClass, DateChip, IconButton, Loaded, Menu, Skeleton, Tabs } from "@/components/ui";
import { api, ok, useBirthdays, useEvents, useFamilies, useMe, useTree } from "@/lib/data";
import { clock, until } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { handOver } from "@/lib/ask";
import { useView } from "@/lib/nav";

const KINDS: readonly (readonly [Kind, string])[] = [["all", "All"], ["moments", "Moments"], ["announcements", "Announcements"], ["memories", "Memories"], ["events", "Events"]];
export default function HomePage() {
  const me = useMe().data!, families = useFamilies().data ?? [], t = useT();
  const [scope, setScope] = useState("all"), [order, setOrder] = useState<"latest" | "meaningful">("latest");
  const router = useRouter(), asked = useView(), kind = KINDS.find(([k]) => k === asked)?.[0] ?? "all", setKind = (k: Kind) => router.replace(k === "all" ? "/" : `/?view=${k}`, { scroll: false });
  const hour = new Date().getHours(), showing = families.find((f) => f.id === scope)?.name ?? t("All families");
  return (
    <div className="mx-auto max-w-[66rem] px-4 pb-14 pt-3 sm:px-6 lg:pt-9">
      <h1 className="mb-5 text-center text-[1.35rem] text-muted sm:text-[1.5rem]">{t(hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening")}, {me.display_name.split(" ")[0]}</h1>
      <Garland />
      <DemoGuide />
      <div className="mt-12 grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <aside className="grid content-start gap-10 lg:order-last lg:pt-1" aria-label="At a glance"><AskApril /><div className="grid gap-10 max-lg:hidden"><Upcoming limit={4} /><KnowYourFamily /></div></aside>
        <div className="min-w-0"><Composer />
          <div className="mt-6 flex items-center gap-2"><div className="min-w-0 flex-1"><Tabs label="Kind of post" value={kind} onChange={setKind} options={KINDS} /></div>
            <Menu items={[...(families.length > 1 ? [{ label: t("All families"), icon: scope === "all" ? Check : UsersRound, onSelect: () => setScope("all") }, ...families.map((f) => ({ label: f.name, icon: scope === f.id ? Check : UsersRound, onSelect: () => setScope(f.id) }))] : []), { label: "Newest first", icon: order === "latest" ? Check : Clock, onSelect: () => setOrder("latest") }, { label: "Family news first", icon: order === "meaningful" ? Check : Star, onSelect: () => setOrder("meaningful") }]}
              trigger={<Button size="sm" tone="quiet" className="max-w-36 shrink-0 text-muted" aria-label={`Showing ${showing}, ${order === "latest" ? "newest" : "family news"} first. Change`}><span className="truncate max-sm:sr-only">{scope === "all" ? t("Filter") : showing}</span><ListFilter className="size-4.5 shrink-0" aria-hidden /></Button>} /></div>
          <Feed family={scope === "all" ? undefined : scope} kind={kind} order={order} />
          <div className="mt-10 grid gap-10 lg:hidden"><Upcoming limit={3} /><KnowYourFamily /></div>
        </div>
      </div>
    </div>
  );
}
/** A question typed here is answered on April's own page. It travels in memory, never in the address. */
function AskApril() {
  const router = useRouter(), t = useT(), [q, setQ] = useState("");
  return (
    <form aria-label="Ask April" className="flex items-center gap-2 rounded-card bg-tint py-1.5 pl-4 pr-1.5 text-on-tint focus-within:ring-2 focus-within:ring-primary" onSubmit={(e) => { e.preventDefault(); if (q.trim()) handOver(q.trim()); router.push("/april"); }}>
      <Sparkle size={20} /><input aria-label="Ask April" value={q} maxLength={2000} onChange={(e) => setQ(e.target.value)} placeholder={t("Ask April")} className="min-h-11 min-w-0 flex-1 bg-transparent outline-none placeholder:text-on-tint/75" />
      {q.trim() ? <IconButton label="Ask" icon={ArrowUp} type="submit" className="bg-fill text-on-primary hover:bg-fill hover:text-on-primary" /> : <Link href="/april/voice" aria-label="Talk with April" title="Talk with April" className="grid size-11 place-items-center rounded-full bg-bg text-primary"><AudioLines className="size-5" aria-hidden /></Link>}
    </form>
  );
}
/** One relative a day from the wider family, with how they are related, worked out by the kinship engine. */
function KnowYourFamily() {
  const t = useT(), tree = useTree().data, [today] = useState(() => Math.floor(Date.now() / 86_400_000));
  const wider = byCloseness(tree).filter((n) => !n.is_deceased && n.relationship).reverse(), pool = wider.slice(0, Math.max(1, Math.ceil(wider.length * 0.7)));
  const p = pool[today % (pool.length || 1)];
  const why = useQuery({ queryKey: ["person", p?.id, "why"], enabled: !!p, staleTime: 3_600_000, queryFn: () => ok(api.GET("/api/v1/relationships/with/{person_id}", { params: { path: { person_id: p!.id } } })) }).data?.relationships[0];
  if (!p) return null;
  return (
    <section aria-label="Know your family" >
      <div className="mb-3 flex items-baseline justify-between"><h2 className="text-[1.2rem]">{t("Know your family")}</h2><Link href="/tree" className="font-semibold text-primary">{t("See tree")}</Link></div>
      <div className="flex items-center gap-3"><Avatar id={p.id} name={p.name} url={p.avatar_url} size={50} /><p className="min-w-0 flex-1 leading-snug"><span className="block truncate font-semibold">{p.name}</span><span className="text-[0.95rem] text-muted">{why?.explanation ?? p.relationship!.label}</span></p><Link href={`/people/${p.id}`} aria-label={`Meet ${p.name}`} className={buttonClass("primary", "sm")}>{t("Meet")}</Link></div>
    </section>
  );
}
function Upcoming({ limit }: { limit: number }) {
  const events = useEvents(), birthdays = useBirthdays().data ?? [], t = useT();
  return (
    <section aria-label={t("Coming up")} >
      <div className="mb-2 flex items-baseline justify-between"><h2 className="text-[1.2rem]">{t("Coming up")}</h2><Link href="/events" className="font-semibold text-primary">{t("See all")}</Link></div>
      <Loaded query={events} loading={<Skeleton className="h-28" />}>{(list) => {
        const rows = [...list.map((e) => ({ id: e.id, at: Date.parse(e.starts_at), title: e.title, when: `${until(e.starts_at)}${e.all_day ? "" : `, ${clock(e.starts_at)}`}`, person: null as null | (typeof birthdays)[number]["person"] })),
          ...birthdays.map((b) => ({ id: b.person.id, at: Date.parse(b.date), title: `${b.person.name}'s birthday`, when: b.days_away === 0 ? t("Today") : b.days_away === 1 ? t("Tomorrow") : `In ${b.days_away} days`, person: b.person }))].sort((a, b) => a.at - b.at).slice(0, limit);
        return rows.length ? <ul className="grid gap-1">{rows.map((r) => <li key={r.id}><Link href={r.person ? `/people/${r.person.id}` : "/events"} className="flex items-center gap-3 rounded-control py-2 hover:bg-sunken">{r.person ? <Avatar id={r.person.id} name={r.person.name} url={r.person.avatar_url} size={42} /> : <DateChip at={r.at} />}<span className="min-w-0"><span className="block truncate font-semibold leading-snug">{r.title}</span><span className="flex items-center gap-1.5 text-[0.95rem] text-muted">{r.person && <Cake className="size-4" aria-hidden />}{r.when}</span></span></Link></li>)}</ul> : <p className="text-muted">Nothing planned. <Link href="/events" className="font-semibold text-primary">Add an event</Link></p>;
      }}</Loaded>
    </section>
  );
}
