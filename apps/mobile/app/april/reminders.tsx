import { clock, dayLabel } from "@elora/core";
import type { Reminder } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { Check, Pencil, Plus, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { Button, Card, DateField, Empty, Field, IconBtn, Input, Loaded, Pick, Row, Screen, Sheet, T } from "@/components/ui";
import { api, ok, saveReminder, useAct, useMe, useTree } from "@/lib/data";
const REPEAT = [["", "Just once"], ["1", "Every day"], ["7", "Every week"], ["30", "Every 30 days"], ["365", "Every year"]] as const;
const evening = () => { const d = new Date(Date.now() + 86_400_000); d.setHours(18, 0, 0, 0); return d; };
export default function Reminders() {
  const q = useQuery({ queryKey: ["reminders"], queryFn: () => ok(api.GET("/api/v1/reminders")) }), [edit, setEdit] = useState<Reminder | "new" | null>(null);
  const finish = useAct((v: { id: string; done: boolean }) => ok(api.PUT("/api/v1/reminders/{reminder_id}/status", { params: { path: { reminder_id: v.id }, query: { done: v.done } } })), { refresh: [["reminders"]] });
  return <Screen back title="Reminders" onRefresh={q.refetch} intro="April sends you a notification at the time you choose. Only you see these." actions={<IconBtn tone="soft" label="Add a reminder" icon={Plus} onPress={() => setEdit("new")} />}>
    <Loaded query={q}>{(l) => l.length ? <View style={{ gap: 12 }}>{l.map((r) => { const every = REPEAT.find(([d]) => d && +d === r.repeat_days)?.[1] ?? (r.repeat_days ? `Every ${r.repeat_days} days` : null); return <Card key={r.id}><T size={18} weight={600}>{r.text}</T><T color="muted">{r.status === "SENT" ? "Reminded " : ""}{dayLabel(r.due_at)} at {clock(r.due_at)}{every ? ` · ${every.toLowerCase()}` : ""}</T>
      <Row gap={2} style={{ marginLeft: -12 }}><IconBtn label={`Change "${r.text}"`} icon={Pencil} onPress={() => setEdit(r)} /><IconBtn label={`Mark "${r.text}" as done`} icon={Check} onPress={() => finish.mutate({ id: r.id, done: true })} /><IconBtn label={`Remove "${r.text}"`} icon={Trash2} onPress={() => finish.mutate({ id: r.id, done: false })} /></Row></Card>; })}</View>
      : <Empty title="No reminders" action={<Button title="Add one" onPress={() => setEdit("new")} />}>Set one for a birthday call, a visit or a promise. You can also ask April to suggest one.</Empty>}</Loaded>
    {edit && <Edit reminder={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}</Screen>;
}
function Edit({ reminder: r, onClose }: { reminder: Reminder | null; onClose: () => void }) {
  const me = useMe().data, people = useTree().data?.nodes.filter((n) => n.id !== me?.person_id && !n.is_deceased) ?? [];
  const [text, setText] = useState(r?.text ?? ""), [due, setDue] = useState(r ? new Date(r.due_at) : evening()), [person, setPerson] = useState(r?.person_id ?? ""), [repeat, setRepeat] = useState<string>(r?.repeat_days ? `${r.repeat_days}` : "");
  const save = useAct(() => saveReminder({ text: text.trim(), due_at: due.toISOString(), person_id: person || null, repeat_days: repeat ? +repeat : null }, r?.id), { refresh: [["reminders"]], done: r ? "Reminder changed" : "Reminder set", onDone: onClose });
  return <Sheet open onClose={onClose} title={r ? "Change reminder" : "Add a reminder"}><Field label="What should April remind you about?"><Input value={text} onChangeText={setText} maxLength={300} placeholder="Call Paati after her check-up" /></Field><DateField label="When" value={due} onChange={setDue} time />
    <Field label="About someone"><Pick label="About someone" value={person} onChange={setPerson} options={[["", "No one in particular"], ...people.map((n) => [n.id, n.name] as const)]} /></Field><Field label="Repeat"><Pick label="Repeat" value={repeat} onChange={setRepeat} options={REPEAT} /></Field>
    <Button title={r ? "Save" : "Set reminder"} busy={save.isPending} disabled={!text.trim()} onPress={() => save.mutate(undefined)} /></Sheet>;
}
