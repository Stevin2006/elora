"use client";
import { useRouter } from "next/navigation";
import { useView } from "@/lib/nav";
import type { FamilyEvent } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { CalendarPlus, ChevronLeft, ChevronRight, Ellipsis, MapPin, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Marigold, Sparkle } from "@/components/marks";
import { AddEvent } from "@/components/add-event";
import { Avatar, Button, DateChip, Empty, IconButton, Loaded, LoadFailed, Menu, Page, Tabs } from "@/components/ui";
import { cn } from "@/lib/cn";
import { api, failed, ok, useAct, useBirthdays } from "@/lib/data";
import { useT } from "@/lib/i18n";
import { clock, dayLabel, sentence, until } from "@/lib/format";
export default function EventsPage() {
  const t = useT(), view = useView(), tab = view === "past" ? "past" : "next", router = useRouter(), [adding, setAdding] = useState(false), [plan, setPlan] = useState<Plan | null>(null);
  const ideas = useQuery({ queryKey: ["events", "ideas"], queryFn: () => ok(api.GET("/api/v1/events/suggestions")) }).data ?? [];
  const answer = useAct((memory_id: string) => ok(api.POST("/api/v1/events/suggestions/{memory_id}/answered", { params: { path: { memory_id } } })), { refresh: [["events", "ideas"]] });
  const q = useQuery({ queryKey: ["events", tab], queryFn: () => ok(api.GET("/api/v1/events", { params: { query: { past: tab === "past" } } })) }), birthdays = useBirthdays().data ?? [];
  return (
    <Page title={t("Calendar")} actions={<><Button tone="soft" icon={CalendarPlus} className="max-sm:px-3.5" onClick={() => void saveCalendar()}><span className="max-sm:sr-only">Add to my calendar</span></Button><Button icon={Plus} className="max-sm:px-3.5" onClick={() => setAdding(true)}><span className="max-sm:sr-only">Add event</span></Button></>}>
      {view === "calendar" ? <Calendar plans={ideas} /> : <div className="grid gap-8">
        {tab === "next" && ideas.length > 0 && <section aria-label="Your plans"><h2 className="text-[1.3rem]">Your plans</h2><p className="mb-3 text-muted">April added these from your chats and calls. Only you see them.</p><ul className="grid gap-3 xl:grid-cols-2">{ideas.map((i) => <li key={i.memory_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card bg-tint p-3 pl-4 text-on-tint"><Sparkle size={24} className="shrink-0" /><p className="min-w-56 flex-1"><strong>{i.text}</strong><span className="block">{planTime(i)}</span></p><span className="flex gap-1"><Button size="sm" onClick={() => setPlan({ memory_id: i.memory_id, title: i.text.slice(0, 120), date: i.date, time: i.time })}>Share with family</Button><Button size="sm" tone="quiet" onClick={() => answer.mutate(i.memory_id)}>Remove</Button></span></li>)}</ul></section>}
        <Loaded query={q}>{(list) => list.length ? <ul className="grid gap-x-12 lg:grid-cols-2">{list.map((e, i) => <EventCard key={e.id} e={e} i={i} past={tab === "past"} />)}</ul> : <Empty title={tab === "next" ? "Nothing planned yet" : "No past events"}>Add a lunch, a trip or a festival and everyone in the family can reply.</Empty>}</Loaded>
        {tab === "next" && birthdays.length > 0 && <section aria-label="Birthdays"><h2 className="mb-3 text-[1.3rem]">Birthdays</h2><ul className="grid gap-1 sm:grid-cols-2 xl:grid-cols-3">{birthdays.map((b) => <li key={b.person.id}><Link href={`/people/${b.person.id}`} className="flex items-center gap-3 rounded-control p-2.5 hover:bg-sunken"><Avatar id={b.person.id} name={b.person.name} url={b.person.avatar_url} /><span><span className="block font-semibold">{b.person.name}</span><span className="text-muted">{b.days_away === 0 ? "Today" : b.days_away === 1 ? "Tomorrow" : `In ${b.days_away} days`}</span></span></Link></li>)}</ul></section>}
      </div>}
      {plan && <AddEvent open plan={plan} onAdded={() => answer.mutate(plan.memory_id)} onClose={() => setPlan(null)} />}
      <AddEvent open={adding || view === "new"} onClose={() => { setAdding(false); if (view === "new") router.replace("/events"); }} />
    </Page>
  );
}
type Plan = { memory_id: string; title: string; date: string; time?: string | null };
const planTime = (i: { date: string; time?: string | null }) => `${dayLabel(`${i.date}T12:00:00`)}${i.time ? ` at ${clock(`${i.date}T${i.time}:00`)}` : ""}`;
/** A standard calendar file, which Google, Apple and Outlook calendars all open. */
async function saveCalendar(event_id?: string) {
  try {
    const text = await ok(api.GET("/api/v1/events/calendar.ics", { params: { query: { event_id } }, parseAs: "text" })), a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text as string], { type: "text/calendar" })); a.download = "elora.ics"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (e) { failed(e); }
}
function EventCard({ e, i, past }: { e: FamilyEvent; i: number; past: boolean }) {
  const refresh = [["events"]], at = { params: { path: { event_id: e.id } } };
  const rsvp = useAct((response: "YES" | "NO" | "MAYBE") => ok(api.PUT("/api/v1/events/{event_id}/rsvp", { ...at, body: { response } })), { refresh });
  const remove = useAct(() => ok(api.DELETE("/api/v1/events/{event_id}", at)), { refresh, done: "Event removed" });
  return (
    <li className="rise border-b border-line py-6" style={{ "--i": i } as React.CSSProperties}>
      <div className="flex gap-4"><DateChip at={Date.parse(e.starts_at)} /><div className="min-w-0 flex-1"><h2 className="text-[1.25rem]">{e.title}</h2><p className="text-muted">{past ? dayLabel(e.starts_at) : until(e.starts_at)}{!e.all_day && ` at ${clock(e.starts_at)}`} · {e.family_name}</p>{e.location && <p className="mt-1 flex items-center gap-1.5 text-muted"><MapPin className="size-4" aria-hidden />{e.location}</p>}</div>
        {e.kind !== "GATHERING" && e.kind !== "OTHER" && <span className="mt-1 flex h-fit items-center gap-1.5 font-semibold text-muted max-sm:hidden"><Marigold size={13} />{sentence(e.kind)}</span>}{<Menu trigger={<IconButton label="Event options" icon={Ellipsis} className="-mr-2 -mt-1" />} items={[{ label: "Add to my calendar", icon: CalendarPlus, onSelect: () => void saveCalendar(e.id) }, ...(e.mine ? [{ label: "Remove event", icon: Trash2, danger: true, onSelect: () => remove.mutate() }] : [])]} />}</div>
      {e.description && <p className="mt-3 whitespace-pre-wrap">{e.description}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Your reply">{!past && ([["YES", "Going"], ["MAYBE", "Maybe"], ["NO", "Can't go"]] as const).map(([v, n]) => <button key={v} type="button" aria-pressed={e.my_response === v} onClick={() => rsvp.mutate(v)} className={cn("min-h-10 rounded-control px-4 font-medium", e.my_response === v ? "bg-fill text-on-primary" : "bg-sunken hover:bg-tint")}>{n}</button>)}<span className="ml-auto text-muted">{e.going} going</span></div>
    </li>
  );
}
/** A month at a time, with the family's events and birthdays on their days. */
function Calendar({ plans }: { plans: { memory_id: string; text: string; date: string; time?: string | null }[] }) {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); }), [picked, setPicked] = useState(() => key(new Date()));
  const get = (past: boolean) => ok(api.GET("/api/v1/events", { params: { query: { past, limit: 100 } } }));
  const events = useQuery({ queryKey: ["events", "calendar"], queryFn: async () => (await Promise.all([get(true), get(false)])).flat() }), birthdays = useQuery({ queryKey: ["birthdays", "year"], queryFn: () => ok(api.GET("/api/v1/events/birthdays", { params: { query: { within_days: 365 } } })) });
  const start = new Date(month); start.setDate(1 - ((month.getDay() + 6) % 7));
  const weeks = Math.ceil((((month.getDay() + 6) % 7) + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7), days = Array.from({ length: weeks * 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const on = (d: Date) => [...(events.data ?? []).filter((e) => key(new Date(e.starts_at)) === key(d)).map((e) => ({ id: e.id, href: null as string | null, title: e.title, when: `${e.all_day ? "All day" : clock(e.starts_at)} · ${e.family_name}${e.location ? ` · ${e.location}` : ""}` })),
    ...(birthdays.data ?? []).filter((b) => b.date.slice(5) === key(d).slice(5)).map((b) => ({ id: b.person.id, href: `/people/${b.person.id}`, title: `${b.person.name}'s birthday`, when: "Birthday" })),
    ...plans.filter((p) => p.date === key(d)).map((p) => ({ id: p.memory_id, href: null as string | null, title: p.text, when: `${p.time ? clock(`${p.date}T${p.time}:00`) : "All day"} · Only you see this` }))];
  const go = (n: number) => { const m = new Date(month.getFullYear(), month.getMonth() + n, 1), now = new Date(); setMonth(m); setPicked(key(m.getMonth() === now.getMonth() && m.getFullYear() === now.getFullYear() ? now : m)); };
  const day = days.find((d) => key(d) === picked) ?? days[0]!, list = on(day), long = (d: Date) => d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
  return (
    <div className="grid gap-6">
      {(events.error ?? birthdays.error) && <LoadFailed error={(events.error ?? birthdays.error)!} retry={() => { void events.refetch(); void birthdays.refetch(); }} />}
      <section aria-label="Calendar"><div className="mb-3 flex items-center"><h2 className="mr-auto text-[1.5rem]" aria-live="polite">{month.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</h2><IconButton label="Earlier month" icon={ChevronLeft} onClick={() => go(-1)} /><IconButton label="Later month" icon={ChevronRight} onClick={() => go(1)} /></div>
        <div aria-hidden className="grid grid-cols-7 gap-1 pb-1 text-center text-[0.9rem] text-muted sm:pl-3 sm:text-left">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d}>{d}</span>)}</div>
        <div className="grid grid-cols-7 gap-1">{days.map((d) => { const k = key(d), n = on(d), here = d.getMonth() === month.getMonth(), today = k === key(new Date()); return (
          <button key={k} type="button" aria-pressed={k === picked} aria-label={`${long(d)}${n.length ? `, ${n.map((x) => x.title).join(", ")}` : ""}`} onClick={() => setPicked(k)} className={cn("flex min-h-13 min-w-0 flex-col gap-0.5 rounded-control p-1.5 text-left sm:min-h-20", k === picked ? "bg-tint text-on-tint ring-2 ring-inset ring-primary" : "hover:bg-sunken", !here && "text-muted")}>
            <span className={cn("grid size-7 place-items-center rounded-full tabular-nums max-sm:mx-auto", today && "bg-fill font-bold text-on-primary")}>{d.getDate()}</span>
            {n.length > 0 && <span className="mx-auto size-2 rounded-full bg-turmeric sm:hidden" />}{n.slice(0, 2).map((x) => <span key={x.id} className="hidden truncate rounded bg-turmeric/25 px-1 text-[0.82rem] leading-5 text-text sm:block">{x.title}</span>)}{n.length > 2 && <span className="hidden text-[0.82rem] sm:block">{n.length - 2} more</span>}</button>); })}</div></section>
      <section aria-label="On this day" aria-live="polite"><h2 className="mb-2 text-[1.2rem]">{long(day)}</h2>{list.length ? <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{list.map((x) => <li key={x.id} className="card p-4">{x.href ? <Link href={x.href} className="font-semibold text-primary">{x.title}</Link> : <p className="font-semibold">{x.title}</p>}<p className="text-muted">{x.when}</p></li>)}</ul> : <p className="text-muted">Nothing on this day.</p>}</section>
    </div>
  );
}
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
