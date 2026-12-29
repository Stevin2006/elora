"use client";
import type { Proposal } from "@elora/shared-types";
import { AlarmClock, Check, Drama, Phone, Send } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { clock, dayLabel } from "@/lib/format";
import { api, failed, ok, openDirect, rehearsePath, saveReminder, useAct, useTree } from "@/lib/data";
import { CallSheet } from "./call";
import { Button, Input, Textarea } from "./ui";
const local = (iso?: string | null) => { const d = iso ? new Date(iso) : new Date(Date.now() + 86_400_000); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
/** April only ever suggests. Nothing is sent, scheduled or dialled until this card is confirmed, through the same API as doing it by hand. */
export function ProposalCard({ p }: { p: Proposal }) {
  const router = useRouter(), person = useTree().data?.nodes.find((n) => n.id === p.person_id || (p.user_id && n.user_id === p.user_id)), who = person?.name.split(" ")[0];
  const [text, setText] = useState(p.text ?? ""), [due, setDue] = useState(local(p.due_at)), [done, setDone] = useState<string | null>(null), [calling, setCalling] = useState(false);
  const go = useAct(async () => {
    if (p.action === "CREATE_REMINDER") { const at = new Date(due).toISOString(); await saveReminder({ text: text.trim(), due_at: at, person_id: p.person_id ?? null }, p.reminder_id); return `${p.reminder_id ? "Reminder changed to" : "Reminder set for"} ${dayLabel(at)} at ${clock(at)}`; }
    const c = await openDirect(p.user_id!);
    await ok(api.POST("/api/v1/conversations/{conversation_id}/messages", { params: { path: { conversation_id: c.id } }, body: { client_id: crypto.randomUUID(), body: text.trim(), media_ids: [], voice: false } }));
    return "Sent";
  }, { refresh: [["reminders"], ["conversations"], ["messages"]], onDone: setDone });
  if (done) return <p role="status" className="mt-3 flex items-center gap-2 font-semibold text-success"><Check className="size-5" aria-hidden />{done}{p.action === "CREATE_REMINDER" && <Link href="/april/reminders" className="text-primary">See all</Link>}</p>;
  return (
    <section aria-label={p.title} className="mt-3 grid gap-3 rounded-card bg-surface p-4 text-text ring-1 ring-line">
      <h3 className="text-[1.08rem]">{p.title}</h3>
      {p.action === "CREATE_REMINDER" && <><Input aria-label="Reminder" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} /><Input aria-label="When" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} /><Button icon={AlarmClock} busy={go.isPending} disabled={!text.trim() || !due} onClick={() => go.mutate()}>{p.reminder_id ? "Change reminder" : "Set reminder"}</Button></>}
      {p.action === "SEND_MESSAGE" && (p.user_id ? <><Textarea aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} /><Button icon={Send} busy={go.isPending} disabled={!text.trim()} onClick={() => go.mutate()}>Send{who && ` to ${who}`}</Button></> : <p className="text-muted">They aren't on Elora yet, so there's no one to send this to.</p>)}
      {p.action === "START_CALL" && (p.user_id ? <><Button icon={Phone} onClick={() => setCalling(true)}>Call {who}</Button><CallSheet open={calling} onClose={() => setCalling(false)} user={{ id: p.user_id, name: person?.name ?? "them", person_id: p.person_id }} /></> : <p className="text-muted">They aren't on Elora yet, so you can't call them here.</p>)}
      {p.action === "START_REHEARSAL" && <Button icon={Drama} onClick={() => void rehearsePath(person ?? { id: p.person_id }, text).then((to) => router.push(to)).catch(failed)}>Rehearse</Button>}
    </section>
  );
}
