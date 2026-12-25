"use client";
import type { EventKind } from "@elora/shared-types";
import { useState } from "react";
import { api, ok, useAct, useFamilies } from "@/lib/data";
import { sentence } from "@/lib/format";
import { Button, Dialog, Field, Input, Select, Textarea, Toggle } from "./ui";

const KINDS: EventKind[] = ["GATHERING", "WEDDING", "FESTIVAL", "BIRTHDAY", "ANNIVERSARY", "TRIP", "OTHER"];
export function AddEvent({ open, onClose, plan, onAdded }: { open: boolean; onClose: () => void; plan?: { title: string; date: string; time?: string | null }; onAdded?: () => void }) {
  const families = useFamilies().data ?? [], [f, setF] = useState({ title: plan?.title ?? "", family_id: "", date: plan?.date ?? "", time: plan?.time ?? "", location: "", description: "", kind: "GATHERING" as EventKind }), [all_day, setAll] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const add = useAct(() => ok(api.POST("/api/v1/events", { body: { title: f.title.trim(), family_id: f.family_id || families[0]!.id, kind: f.kind, location: f.location, description: f.description, all_day, starts_at: new Date(`${f.date}T${all_day ? "09:00" : f.time}`).toISOString() } })), { refresh: [["events"]], done: "Event added", onDone: () => { setF({ ...f, title: "", description: "" }); onAdded?.(); onClose(); } });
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
