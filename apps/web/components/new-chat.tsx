"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ok, openDirect, useAct, useFamilies, useMe, useTree, useFriends } from "@/lib/data";
import { Avatar, Button, Dialog, Field, Input, Select, Tabs } from "./ui";
import { cn } from "@/lib/cn";
export function NewChat({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter(), me = useMe().data, families = useFamilies().data ?? [], [mode, setMode] = useState<"one" | "group">("one");
  const [find, setFind] = useState(""), [title, setTitle] = useState(""), [fam, setFam] = useState(""), [ids, setIds] = useState<string[]>([]), family = fam || families[0]?.id;
  const tree = useTree(mode === "group" ? family : undefined).data;
  const friends = useFriends().data?.friends ?? [], nodes = tree?.nodes ?? [];
  // Friends outside the family can be written to one by one; groups belong to a family.
  const people = [...nodes, ...(mode === "one" ? friends.filter((f) => !nodes.some((n) => n.user_id === f.user.id)).map((f) => ({ id: f.user.person_id!, user_id: f.user.id, name: f.user.name, avatar_url: f.user.avatar_url, relationship: f.user.relationship ?? { label: "Your friend" } })) : [])].filter((n) => n.user_id && n.user_id !== me?.id && `${n.name} ${n.relationship?.label ?? ""}`.toLowerCase().includes(find.toLowerCase()));
  const go = (id: string) => { onClose(); setIds([]); setTitle(""); router.push(`/messages/${id}`); };
  const direct = useAct((u: string) => openDirect(u), { refresh: [["conversations"]], onDone: (c) => go(c.id) });
  const group = useAct(() => ok(api.POST("/api/v1/conversations/groups", { body: { family_id: family!, title: title.trim(), member_ids: ids } })), { refresh: [["conversations"]], onDone: (c) => go(c.id) });
  return (
    <Dialog open={open} onClose={onClose} title="New message">
      <div className="grid gap-4"><Tabs label="Kind of chat" value={mode} onChange={setMode} options={[["one", "One person"], ["group", "Group"]]} />
        {mode === "group" && <div className="grid gap-4 sm:grid-cols-2"><Field label="Group name">{(p) => <Input {...p} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="Onam planning" />}</Field><Field label="Family">{(p) => <Select {...p} value={family} onChange={(e) => { setFam(e.target.value); setIds([]); }}>{families.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select>}</Field></div>}
        <Input type="search" aria-label="Find someone" placeholder="Find someone" value={find} onChange={(e) => setFind(e.target.value)} />
        <ul className="grid max-h-[22rem] gap-0.5 overflow-y-auto">{people.map((n) => { const on = ids.includes(n.user_id!); return <li key={n.id}><button type="button" aria-pressed={mode === "group" ? on : undefined} disabled={direct.isPending} onClick={() => mode === "one" ? direct.mutate(n.user_id!) : setIds(on ? ids.filter((i) => i !== n.user_id) : [...ids, n.user_id!])} className={cn("flex w-full items-center gap-3 rounded-control p-2 text-left hover:bg-sunken", on && "bg-tint")}><Avatar id={n.id} name={n.name} url={n.avatar_url} /><span><span className="block font-semibold">{n.name}</span><span className="text-muted">{n.relationship?.label ?? "In your family"}</span></span></button></li>; })}{!people.length && <li className="p-3 text-muted">No one on Elora matches yet. Invite them from your family's page.</li>}</ul>
        {mode === "group" && <Button busy={group.isPending} disabled={!title.trim() || !ids.length} onClick={() => group.mutate()}>Create group{ids.length ? ` with ${ids.length + 1}` : ""}</Button>}
      </div>
    </Dialog>
  );
}
