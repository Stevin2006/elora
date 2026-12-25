"use client";
import { useQuery } from "@tanstack/react-query";
import { Check, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Avatar, Button, Dialog, Empty, Field, IconButton, Input, Loaded, Page, Select } from "@/components/ui";
import { api, ok, useAct, useMe, useTree } from "@/lib/data";
import { clock, dayLabel } from "@/lib/format";
const REPEAT = [["", "Just once"], ["1", "Every day"], ["7", "Every week"], ["30", "Every 30 days"], ["365", "Every year"]] as const;
export default function RemindersPage() {
  const q = useQuery({ queryKey: ["reminders"], queryFn: () => ok(api.GET("/api/v1/reminders")) }), people = useTree().data?.nodes, [adding, setAdding] = useState(false);
  const finish = useAct((v: { id: string; done: boolean }) => ok(api.PUT("/api/v1/reminders/{reminder_id}/status", { params: { path: { reminder_id: v.id }, query: { done: v.done } } })), { refresh: [["reminders"]] });
  return (
    <Page title="Reminders" back="/april" intro="April sends you a notification at the time you choose. Only you see these." actions={<Button icon={Plus} onClick={() => setAdding(true)}><span className="max-sm:sr-only">Add reminder</span></Button>}>
      <Loaded query={q}>{(list) => list.length ? <ul className="grid gap-2">{list.map((r) => { const who = people?.find((p) => p.id === r.person_id), every = REPEAT.find(([d]) => d && +d === r.repeat_days)?.[1] ?? (r.repeat_days ? `Every ${r.repeat_days} days` : null); return (
        <li key={r.id} className="card flex items-center gap-3 p-4">{who && <Link href={`/people/${who.id}`} aria-label={who.name}><Avatar id={who.id} name={who.name} url={who.avatar_url} /></Link>}<span className="min-w-0 flex-1"><span className="block font-semibold [overflow-wrap:anywhere]">{r.text}</span><span className="text-muted">{r.status === "SENT" ? "Reminded " : ""}{dayLabel(r.due_at)} at {clock(r.due_at)}{every && ` · ${every.toLowerCase()}`}</span></span>
          <IconButton label={`Mark "${r.text}" as done`} icon={Check} onClick={() => finish.mutate({ id: r.id, done: true })} /><IconButton label={`Remove "${r.text}"`} icon={Trash2} onClick={() => finish.mutate({ id: r.id, done: false })} /></li>); })}</ul>
        : <Empty title="No reminders" action={<Button onClick={() => setAdding(true)}>Add one</Button>}>Set one for a birthday call, a visit or a promise. You can also ask April to suggest one.</Empty>}</Loaded>
      {adding && <Add onClose={() => setAdding(false)} />}
    </Page>
  );
}
function Add({ onClose }: { onClose: () => void }) {
  const me = useMe().data!, people = useTree().data?.nodes.filter((n) => n.id !== me.person_id && !n.is_deceased) ?? [], [f, setF] = useState({ text: "", date: "", time: "18:00", person: "", repeat: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const add = useAct(() => ok(api.POST("/api/v1/reminders", { body: { text: f.text.trim(), due_at: new Date(`${f.date}T${f.time}`).toISOString(), person_id: f.person || null, repeat_days: f.repeat ? +f.repeat : null } })), { refresh: [["reminders"]], done: "Reminder set", onDone: onClose });
  return <Dialog open onClose={onClose} title="Add a reminder"><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
    <Field label="What should April remind you about?">{(p) => <Input {...p} required maxLength={300} value={f.text} onChange={set("text")} placeholder="Call Paati after her check-up" />}</Field>
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Date">{(p) => <Input {...p} type="date" required value={f.date} onChange={set("date")} />}</Field><Field label="Time">{(p) => <Input {...p} type="time" required value={f.time} onChange={set("time")} />}</Field>
      <Field label="About someone">{(p) => <Select {...p} value={f.person} onChange={set("person")}><option value="">No one in particular</option>{people.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</Select>}</Field><Field label="Repeat">{(p) => <Select {...p} value={f.repeat} onChange={set("repeat")}>{REPEAT.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</Select>}</Field></div>
    <Button type="submit" busy={add.isPending} disabled={!f.text.trim()}>Set reminder</Button></form></Dialog>;
}
