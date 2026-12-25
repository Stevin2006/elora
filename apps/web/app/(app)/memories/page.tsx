"use client";
import type { Memory, MemoryType } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, Ellipsis, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Marigold } from "@/components/marks";
import { Button, Dialog, Empty, Field, IconButton, Input, Loaded, Menu, Page, Select, Tabs, Textarea } from "@/components/ui";
import { api, ok, useAct } from "@/lib/data";
import { ago, fullDate, sentence } from "@/lib/format";
const TYPES: MemoryType[] = ["LIFE_UPDATE", "EVENT", "COMMITMENT", "FOLLOW_UP", "PREFERENCE", "PERSONAL_MILESTONE", "HEALTH_UPDATE", "UNRESOLVED_TOPIC", "IMPORTANT_DISCUSSION"];
const at = (memory_id: string) => ({ params: { path: { memory_id } } });
export default function MemoriesPage() {
  const [tab, setTab] = useState<"ACTIVE" | "RESOLVED">("ACTIVE"), [edit, setEdit] = useState<Memory | "new" | null>(null);
  const q = useQuery({ queryKey: ["memories", tab], queryFn: () => ok(api.GET("/api/v1/memories", { params: { query: { status: tab } } })) });
  const set = useAct((v: { id: string; status: "RESOLVED" | "ACTIVE" | "OUTDATED" }) => ok(api.PATCH("/api/v1/memories/{memory_id}", { ...at(v.id), body: { status: v.status } })), { refresh: [["memories"], ["briefing"]] });
  const remove = useAct((id: string) => ok(api.DELETE("/api/v1/memories/{memory_id}", at(id))), { refresh: [["memories"], ["briefing"]], done: "Forgotten" });
  return (
    <Page title="What April remembers" back="/april" intro="Kept for you alone, with where each came from. Change or remove anything." actions={<Button icon={Plus} onClick={() => setEdit("new")}><span className="max-sm:sr-only">Add</span></Button>}>
      <Tabs label="Which memories" value={tab} onChange={setTab} options={[["ACTIVE", "Current"], ["RESOLVED", "Done"]]} />
      <div className="mt-4"><Loaded query={q}>{(list) => list.length ? <ul className="grid">{list.map((m, i) => <li key={m.id} className="rise border-b border-line py-5 last:border-0" style={{ "--i": i } as React.CSSProperties}><div className="flex items-start gap-2"><div className="min-w-0 flex-1"><p className="text-[1.12rem]">{m.content}</p><p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.97rem] text-muted"><span className="flex items-center gap-1.5 font-semibold"><Marigold size={13} />{sentence(m.memory_type)}</span>{m.people.join(", ")}{m.follow_up_date && <span>Follow up {fullDate(m.follow_up_date)}</span>}</p></div>
        {(m.memory_type === "COMMITMENT" || m.memory_type === "FOLLOW_UP") && tab === "ACTIVE" && <IconButton label="Mark as done" icon={Check} onClick={() => set.mutate({ id: m.id, status: "RESOLVED" })} />}
        <Menu trigger={<IconButton label="Memory options" icon={Ellipsis} className="-mr-2" />} items={[{ label: "Correct it", icon: Pencil, onSelect: () => setEdit(m) }, tab === "RESOLVED" ? { label: "Bring it back", onSelect: () => set.mutate({ id: m.id, status: "ACTIVE" }) } : { label: "No longer true", onSelect: () => set.mutate({ id: m.id, status: "OUTDATED" }) }, { label: "Forget this", icon: Trash2, danger: true, onSelect: () => remove.mutate(m.id) }]} /></div>
        {m.sources.length > 0 ? <details className="group mt-2"><summary className="flex min-h-9 w-fit cursor-pointer list-none items-center gap-1.5 font-semibold text-primary">Where this came from<ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden /></summary>{m.sources.map((s) => <blockquote key={s.source_id} className="mt-1 border-l-3 border-turmeric pl-4"><p>{s.excerpt}</p><footer className="text-[0.95rem] text-muted">{s.source_type === "TRANSCRIPT" ? "From a call everyone agreed to transcribe" : `From a ${sentence(s.source_type).toLowerCase()}`}, {ago(s.source_timestamp)}{m.extraction_confidence < 0.75 && ". April isn't sure about this one"}</footer></blockquote>)}</details> : <p className="mt-2 text-[0.95rem] text-muted">You added this {ago(m.created_at)}</p>}</li>)}</ul>
        : <Empty title={tab === "ACTIVE" ? "Nothing to remember yet" : "Nothing marked done"} action={tab === "ACTIVE" && <Button onClick={() => setEdit("new")}>Add a memory</Button>}>{tab === "ACTIVE" ? "Add things yourself, or let April note them from calls and chats you allow." : "Promises you've kept will be listed here."}</Empty>}</Loaded></div>
      {edit && <Edit memory={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </Page>
  );
}
function Edit({ memory, onClose }: { memory: Memory | null; onClose: () => void }) {
  const [content, setC] = useState(memory?.content ?? ""), [memory_type, setT] = useState<MemoryType>("COMMITMENT"), [follow, setF] = useState(memory?.follow_up_date ?? "");
  const save = useAct(() => { const b = { content: content.trim(), follow_up_date: follow || null }; return ok(memory ? api.PATCH("/api/v1/memories/{memory_id}", { ...at(memory.id), body: b }) : api.POST("/api/v1/memories", { body: { ...b, memory_type, person_ids: [] } })); }, { refresh: [["memories"], ["briefing"]], onDone: onClose });
  return <Dialog open onClose={onClose} title={memory ? "Correct this memory" : "Add a memory"}><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}><Field label="What should April remember?">{(p) => <Textarea {...p} value={content} onChange={(e) => setC(e.target.value)} maxLength={1000} placeholder="I promised to send Paati the wedding photos" />}</Field>{!memory && <Field label="Kind">{(p) => <Select {...p} value={memory_type} onChange={(e) => setT(e.target.value as MemoryType)}>{TYPES.map((x) => <option key={x} value={x}>{sentence(x)}</option>)}</Select>}</Field>}<Field label="Follow up on">{(p) => <Input {...p} type="date" value={follow} onChange={(e) => setF(e.target.value)} />}</Field><Button type="submit" busy={save.isPending} disabled={!content.trim()}>Save</Button></form></Dialog>;
}
