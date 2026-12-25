"use client";
import type { EventKind, FamilyEvent } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { Ellipsis, MapPin, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Avatar, Badge, Button, DateChip, Dialog, Empty, Field, IconButton, Input, Loaded, Menu, Page, Select, Tabs, Textarea, Toggle } from "@/components/ui";
import { cn } from "@/lib/cn";
import { api, ok, useAct, useBirthdays, useFamilies } from "@/lib/data";
import { clock, dayLabel, sentence, until } from "@/lib/format";
const KINDS: EventKind[] = ["GATHERING", "WEDDING", "FESTIVAL", "BIRTHDAY", "ANNIVERSARY", "TRIP", "OTHER"];
export default function EventsPage() {
  const [tab, setTab] = useState<"next" | "past">("next"), [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: ["events", tab], queryFn: () => ok(api.GET("/api/v1/events", { params: { query: { past: tab === "past" } } })) }), birthdays = useBirthdays().data ?? [];
  return (
    <Page title="Events" actions={<Button icon={Plus} onClick={() => setAdding(true)}>Add event</Button>}>
      <Tabs label="Which events" value={tab} onChange={setTab} options={[["next", "Coming up"], ["past", "Past"]]} />
      <div className="mt-5 grid gap-8">
        <Loaded query={q}>{(list) => list.length ? <ul className="grid gap-4">{list.map((e, i) => <EventCard key={e.id} e={e} i={i} past={tab === "past"} />)}</ul> : <Empty title={tab === "next" ? "Nothing planned yet" : "No past events"}>Add a lunch, a trip or a festival and everyone in the family can reply.</Empty>}</Loaded>
        {tab === "next" && birthdays.length > 0 && <section aria-label="Birthdays"><h2 className="mb-3 text-[1.3rem]">Birthdays</h2><ul className="grid gap-1 sm:grid-cols-2">{birthdays.map((b) => <li key={b.person.id}><Link href={`/people/${b.person.id}`} className="flex items-center gap-3 rounded-control p-2.5 hover:bg-sunken"><Avatar id={b.person.id} name={b.person.name} url={b.person.avatar_url} /><span><span className="block font-semibold">{b.person.name}</span><span className="text-muted">{b.days_away === 0 ? "Today" : b.days_away === 1 ? "Tomorrow" : `In ${b.days_away} days`}</span></span></Link></li>)}</ul></section>}
      </div>
      <AddEvent open={adding} onClose={() => setAdding(false)} />
    </Page>
  );
}
function EventCard({ e, i, past }: { e: FamilyEvent; i: number; past: boolean }) {
  const refresh = [["events"]], at = { params: { path: { event_id: e.id } } };
  const rsvp = useAct((response: "YES" | "NO" | "MAYBE") => ok(api.PUT("/api/v1/events/{event_id}/rsvp", { ...at, body: { response } })), { refresh });
  const remove = useAct(() => ok(api.DELETE("/api/v1/events/{event_id}", at)), { refresh, done: "Event removed" });
  return (
    <li className="card rise p-5" style={{ "--i": i } as React.CSSProperties}>
      <div className="flex gap-4"><DateChip at={Date.parse(e.starts_at)} /><div className="min-w-0 flex-1"><h2 className="text-[1.25rem]">{e.title}</h2><p className="text-muted">{past ? dayLabel(e.starts_at) : until(e.starts_at)}{!e.all_day && ` at ${clock(e.starts_at)}`} · {e.family_name}</p>{e.location && <p className="mt-1 flex items-center gap-1.5 text-muted"><MapPin className="size-4" aria-hidden />{e.location}</p>}</div>
        {e.kind !== "GATHERING" && e.kind !== "OTHER" && <Badge className="h-fit">{sentence(e.kind)}</Badge>}{e.mine && <Menu trigger={<IconButton label="Event options" icon={Ellipsis} className="-mr-2 -mt-1" />} items={[{ label: "Remove event", icon: Trash2, danger: true, onSelect: () => remove.mutate() }]} />}</div>
      {e.description && <p className="mt-3 whitespace-pre-wrap">{e.description}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Your reply">{!past && ([["YES", "Going"], ["MAYBE", "Maybe"], ["NO", "Can't go"]] as const).map(([v, n]) => <button key={v} type="button" aria-pressed={e.my_response === v} onClick={() => rsvp.mutate(v)} className={cn("min-h-10 rounded-full px-4 font-medium", e.my_response === v ? "bg-primary text-on-primary" : "bg-sunken hover:bg-tint")}>{n}</button>)}<span className="ml-auto text-muted">{e.going} going</span></div>
    </li>
  );
}
function AddEvent({ open, onClose }: { open: boolean; onClose: () => void }) {
  const families = useFamilies().data ?? [], [f, setF] = useState({ title: "", family_id: "", date: "", time: "", location: "", description: "", kind: "GATHERING" as EventKind }), [all_day, setAll] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const add = useAct(() => ok(api.POST("/api/v1/events", { body: { title: f.title.trim(), family_id: f.family_id || families[0]!.id, kind: f.kind, location: f.location, description: f.description, all_day, starts_at: new Date(`${f.date}T${all_day ? "09:00" : f.time}`).toISOString() } })), { refresh: [["events"]], done: "Event added", onDone: () => { setF({ ...f, title: "", description: "" }); onClose(); } });
  return (
    <Dialog open={open} onClose={onClose} title="Add an event">
      {families.length === 0 ? <p>Create or join a family first, then plan something together.</p> : <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        <Field label="What's happening?">{(p) => <Input {...p} required value={f.title} onChange={set("title")} maxLength={120} />}</Field>
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Family">{(p) => <Select {...p} value={f.family_id || families[0]!.id} onChange={set("family_id")}>{families.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}</Field><Field label="Kind">{(p) => <Select {...p} value={f.kind} onChange={set("kind")}>{KINDS.map((k) => <option key={k} value={k}>{sentence(k)}</option>)}</Select>}</Field>
          <Field label="Date">{(p) => <Input {...p} type="date" required value={f.date} onChange={set("date")} />}</Field>{!all_day && <Field label="Time">{(p) => <Input {...p} type="time" required value={f.time} onChange={set("time")} />}</Field>}</div>
        <Toggle label="All day" checked={all_day} onChange={setAll} /><Field label="Where">{(p) => <Input {...p} value={f.location} onChange={set("location")} maxLength={160} />}</Field><Field label="Details">{(p) => <Textarea {...p} value={f.description} onChange={set("description")} maxLength={2000} />}</Field>
        <Button type="submit" busy={add.isPending}>Add event</Button></form>}
    </Dialog>
  );
}
