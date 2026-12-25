"use client";
import { useQuery } from "@tanstack/react-query";
import { Cake, ChevronDown, ChevronRight, Phone, Plus, UsersRound } from "lucide-react";
import { byCloseness } from "@elora/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CallSheet } from "@/components/call";
import { Composer } from "@/components/composer";
import { April, Sparkle } from "@/components/marks";
import { Feed, type Kind } from "@/components/feed";
import { Avatar, Button, buttonClass, DateChip, Loaded, Menu, Skeleton, Tabs } from "@/components/ui";
import { api, ok, useBirthdays, useEvents, useFamilies, useMe, useTree } from "@/lib/data";
import { clock, until } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useView } from "@/lib/nav";

const KINDS: readonly (readonly [Kind, string])[] = [["all", "All"], ["moments", "Moments"], ["announcements", "Announcements"], ["memories", "Memories"], ["events", "Events"]];
export default function HomePage() {
  const me = useMe().data!;
  const [scope, setScope] = useState("all"), [order, setOrder] = useState<"latest" | "meaningful">("latest");
  const router = useRouter(), asked = useView(), kind = KINDS.find(([k]) => k === asked)?.[0] ?? "all", setKind = (k: Kind) => router.replace(k === "all" ? "/" : `/?view=${k}`, { scroll: false });
  const family = scope === "all" ? undefined : scope;
  const hour = new Date().getHours();
  return (
    <div className="mx-auto max-w-[72rem] px-4 pb-10 pt-3 sm:px-6 lg:mx-0 lg:pt-4">
      <h1 className="text-[1.9rem] sm:text-[2.2rem]">{hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"}, {me.display_name.split(" ")[0]}</h1>
      <p className="text-muted">Stay connected with your family.</p>
      <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-5">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]"><FamilyPicker scope={scope} onChange={setScope} /><Relatives family={family} /></div>
          <div className="lg:hidden"><AprilCard /></div>
          <Composer />
          <div className="flex items-center gap-2"><div className="min-w-0 flex-1"><Tabs label="Kind of post" value={kind} onChange={setKind} options={KINDS} /></div>
            <Button size="sm" tone="quiet" className="shrink-0 text-muted" onClick={() => setOrder(order === "latest" ? "meaningful" : "latest")} aria-label={`Sorted by ${order === "latest" ? "newest first" : "family news first"}. Change`}>{order === "latest" ? "Newest" : "News first"}</Button></div>
          <Feed family={family} kind={kind} order={order} />
          <div className="grid gap-5 lg:hidden"><Upcoming limit={3} /><KnowYourFamily /></div>
        </div>
        <aside className="hidden content-start gap-5 lg:grid" aria-label="At a glance"><AprilCard /><Upcoming limit={4} /><KnowYourFamily /></aside>
      </div>
    </div>
  );
}
function FamilyPicker({ scope, onChange }: { scope: string; onChange: (s: string) => void }) {
  const families = useFamilies().data ?? [], everyone = useTree().data?.nodes.length ?? 0, t = useT(), one = families.find((f) => f.id === scope);
  const name = one?.name ?? (families.length === 1 ? families[0]!.name : t("All families")), n = one?.member_count ?? everyone;
  return (
    <Menu items={[families.length !== 1 && { label: t("All families"), icon: UsersRound, onSelect: () => onChange("all") }, ...families.map((f) => ({ label: f.name, icon: UsersRound, onSelect: () => onChange(families.length === 1 ? "all" : f.id) }))]}
      trigger={<button type="button" className="card flex min-h-[4.25rem] items-center gap-3 px-3.5 text-left transition-colors hover:bg-sunken" aria-label={`Showing ${name}. Change`}>
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-tint text-on-tint"><UsersRound className="size-5" aria-hidden /></span>
        <span className="min-w-0 flex-1 leading-snug"><span className="block truncate font-semibold">{name}</span>{n > 0 && <span className="text-[0.95rem] text-muted">{n} {n === 1 ? "person" : "people"}</span>}</span><ChevronDown className="size-5 shrink-0 text-muted" aria-hidden /></button>} />
  );
}
function Relatives({ family }: { family?: string }) {
  const me = useMe().data, tree = useTree(family).data, families = useFamilies().data ?? [], add = family ?? families[0]?.id;
  const list = byCloseness(tree).filter((n) => n.user_id && n.user_id !== me?.id);
  return (
    <div className="card flex min-h-[4.25rem] items-center gap-2 overflow-hidden px-3">
      <ul aria-label="Relatives" className="flex h-12 min-w-0 flex-1 flex-wrap gap-x-2.5 gap-y-4 overflow-hidden p-0.5">
        {!tree ? <li><Skeleton className="h-11 w-40 rounded-full" /></li> : list.slice(0, 8).map((n) => <li key={n.id}><Link href={`/people/${n.id}`} aria-label={n.name} title={n.name} className="block rounded-full"><Avatar id={n.id} name={n.name} url={n.avatar_url} size={44} /></Link></li>)}
        {tree && !list.length && <li className="self-center text-muted">Invite someone</li>}
      </ul>
      <Link href={add ? `/families/${add}` : "/families"} aria-label="Add a relative" title="Add a relative" className="grid size-11 shrink-0 place-items-center rounded-full bg-tint text-on-tint hover:bg-fill hover:text-on-primary"><Plus className="size-5" aria-hidden /></Link>
    </div>
  );
}
function AprilCard() {
  const q = useQuery({ queryKey: ["april", "suggestion"], staleTime: 120_000, queryFn: () => ok(api.GET("/api/v1/april/suggestion")) }), [calling, setCalling] = useState(false);
  const s = q.data, first = s ? s.person.relationship?.native_label ?? s.person.name.split(" ")[0] : "";
  const row = "flex items-center gap-3 rounded-control bg-surface p-3";
  return (
    <section aria-label="April" className="grid gap-3.5 rounded-card bg-tint p-4 text-on-tint">
      <div className="flex items-center gap-3"><April size={52} className="bg-surface" /><div><h2 className="text-[1.45rem]">April</h2><p>Your family's assistant</p></div></div>
      {q.isLoading ? <Skeleton className="h-20 rounded-control" />
        : s ? <Link href={s.item?.link ?? `/people/${s.person.id}`} className={`${row} text-text transition-colors hover:bg-sunken`}><span className="grid size-10 shrink-0 place-items-center rounded-full bg-tint text-on-tint"><Phone className="size-[1.15rem]" aria-hidden /></span>
            <span className="min-w-0 flex-1 leading-snug"><span className="block font-semibold">It's a good time to call {first}</span><span className="line-clamp-3 text-[0.98rem] text-muted">{s.item?.text ?? "Nothing in particular. Just to say hello."}</span></span><ChevronRight className="size-5 shrink-0 text-muted" aria-hidden /></Link>
        : <p className={`${row} text-text`}>Ask what you missed this week, or who is related to whom.</p>}
      <div className="flex gap-2.5">
        {s?.person.user_id && <Button icon={Phone} className="min-w-0 flex-1 px-3" onClick={() => setCalling(true)}><span className="truncate">Call {first}</span></Button>}
        <Link href="/april" className="flex min-h-11 items-center justify-center gap-2 rounded-control bg-surface px-4 font-semibold text-text only:flex-1 hover:bg-sunken"><Sparkle size={18} />Ask April</Link>
      </div>
      {s?.person.user_id && <CallSheet open={calling} onClose={() => setCalling(false)} user={{ id: s.person.user_id, name: s.person.name, person_id: s.person.id }} />}
    </section>
  );
}
/** One relative a day from the wider family, with how they are related, worked out by the kinship engine. */
function KnowYourFamily() {
  const tree = useTree().data, [today] = useState(() => Math.floor(Date.now() / 86_400_000));
  const wider = byCloseness(tree).filter((n) => !n.is_deceased && n.relationship).reverse(), pool = wider.slice(0, Math.max(1, Math.ceil(wider.length * 0.7)));
  const p = pool[today % (pool.length || 1)];
  const why = useQuery({ queryKey: ["person", p?.id, "why"], enabled: !!p, staleTime: 3_600_000, queryFn: () => ok(api.GET("/api/v1/relationships/with/{person_id}", { params: { path: { person_id: p!.id } } })) }).data?.relationships[0];
  if (!p) return null;
  return (
    <section aria-label="Know your family" className="card p-4">
      <div className="mb-3 flex items-baseline justify-between"><h2 className="text-[1.15rem]">Know your family</h2><Link href="/tree" className="font-semibold text-primary">See tree</Link></div>
      <div className="flex items-center gap-3"><Avatar id={p.id} name={p.name} url={p.avatar_url} size={50} /><p className="min-w-0 flex-1 leading-snug"><span className="block truncate font-semibold">{p.name}</span><span className="text-[0.95rem] text-muted">{why?.explanation ?? p.relationship!.label}</span></p><Link href={`/people/${p.id}`} aria-label={`Meet ${p.name}`} className={buttonClass("primary", "sm")}>Meet</Link></div>
    </section>
  );
}
function Upcoming({ limit }: { limit: number }) {
  const events = useEvents(), birthdays = useBirthdays().data ?? [], t = useT();
  return (
    <section aria-label={t("Coming up")} className="card p-4">
      <div className="mb-2 flex items-baseline justify-between"><h2 className="text-[1.15rem]">{t("Coming up")}</h2><Link href="/events" className="font-semibold text-primary">See all</Link></div>
      <Loaded query={events} loading={<Skeleton className="h-28" />}>{(list) => {
        const rows = [...list.map((e) => ({ id: e.id, at: Date.parse(e.starts_at), title: e.title, when: `${until(e.starts_at)}${e.all_day ? "" : `, ${clock(e.starts_at)}`}`, person: null as null | (typeof birthdays)[number]["person"] })),
          ...birthdays.map((b) => ({ id: b.person.id, at: Date.parse(b.date), title: `${b.person.name}'s birthday`, when: b.days_away === 0 ? "Today" : b.days_away === 1 ? "Tomorrow" : `In ${b.days_away} days`, person: b.person }))].sort((a, b) => a.at - b.at).slice(0, limit);
        return rows.length ? <ul className="grid gap-1">{rows.map((r) => <li key={r.id}><Link href={r.person ? `/people/${r.person.id}` : "/events"} className="flex items-center gap-3 rounded-control p-2 hover:bg-sunken">{r.person ? <Avatar id={r.person.id} name={r.person.name} url={r.person.avatar_url} size={42} /> : <DateChip at={r.at} />}<span className="min-w-0"><span className="block truncate font-semibold leading-snug">{r.title}</span><span className="flex items-center gap-1.5 text-[0.95rem] text-muted">{r.person && <Cake className="size-4" aria-hidden />}{r.when}</span></span></Link></li>)}</ul> : <p className="text-muted">Nothing planned. <Link href="/events" className="font-semibold text-primary">Add an event</Link></p>;
      }}</Loaded>
    </section>
  );
}
