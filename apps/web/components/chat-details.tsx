"use client";
import type { components, Conversation } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { ListChecks, LogOut, Pin, UserPlus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ok, useAct, useMe, useTree } from "@/lib/data";
import { ago } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { AprilText } from "./april-text";
import { Avatar, Badge, Button, Dialog, IconButton, Input, Toggle } from "./ui";
export function ChatDetails({ c, open, onClose, onJump }: { c: Conversation; open: boolean; onClose: () => void; onJump: (seq: number) => void }) {
  const me = useMe().data!, router = useRouter(), at = { params: { path: { conversation_id: c.id } } }, group = c.type !== "DIRECT", admin = c.my_role === "ADMIN";
  const [q, setQ] = useState(""), [adding, setAdding] = useState(false), refresh = [["conversations"], ["conversation", c.id]], t = useT();
  const set = useAct((body: { ai_consent?: boolean; style_shared?: boolean; call_consent?: boolean; muted?: boolean; april_enabled?: boolean; auto_translate_text?: boolean; auto_translate_voice?: boolean }) => ok(api.PATCH("/api/v1/conversations/{conversation_id}/settings", { ...at, body })), { refresh: [...refresh, ["messages", c.id], ["consents"]] });
  const words = useQuery({ queryKey: ["languages"], enabled: open, queryFn: () => ok(api.GET("/api/v1/users/me/languages")) }).data, mayTranslate = useAct((allow: boolean) => ok(api.PUT("/api/v1/users/me/translate-messages", { body: { allow } })), { refresh: [["languages"], ["conversations"], ["messages"], ["consents"]] });
  const privacy = useQuery({ queryKey: ["privacy"], enabled: open && !group, queryFn: () => ok(api.GET("/api/v1/privacy")) }).data;
  const allow = useAct((body: components["schemas"]["PrivacyView"]) => ok(api.PUT("/api/v1/privacy", { body })), { refresh: [["privacy"]] });
  const sum = useAct(() => ok(api.POST("/api/v1/april/catch-up/{conversation_id}", at)));
  const leave = useAct((user_id: string) => ok(api.DELETE("/api/v1/conversations/{conversation_id}/members/{user_id}", { params: { path: { conversation_id: c.id, user_id } } })), { refresh, onDone: (_, u) => { if (u === me.id) router.push("/messages"); } });
  const add = useAct((u: string) => ok(api.POST("/api/v1/conversations/{conversation_id}/members", { ...at, body: { user_ids: [u] } })), { refresh });
  const found = useQuery({ queryKey: ["messages", c.id, "search", q], enabled: open && q.trim().length > 1, queryFn: () => ok(api.GET("/api/v1/conversations/{conversation_id}/search", { params: { path: { conversation_id: c.id }, query: { q: q.trim() } } })) });
  const pinned = useQuery({ queryKey: ["messages", c.id, "pinned"], enabled: open, queryFn: () => ok(api.GET("/api/v1/conversations/{conversation_id}/pinned", at)) });
  const tree = useTree(c.family_id ?? undefined).data, inside = new Set(c.members.map((m) => m.user.id));
  const rows = q.trim().length > 1 ? found.data : pinned.data;
  return (
    <Dialog open={open} onClose={onClose} title={c.title}>
      <div className="grid gap-6">
        <section aria-label="Search and pinned" className="grid gap-2"><Input type="search" aria-label="Search this chat" placeholder="Search this chat" value={q} onChange={(e) => setQ(e.target.value)} />
          {rows?.map((m) => <button key={m.id} type="button" onClick={() => { onJump(m.seq); onClose(); }} className="flex gap-3 rounded-control p-2 text-left hover:bg-sunken">{m.pinned && <Pin className="mt-1 size-4 shrink-0 text-primary" aria-label="Pinned" />}<span className="min-w-0"><span className="line-clamp-2">{m.body || "Attachment"}</span><span className="text-[0.93rem] text-muted">{m.sender?.name ?? "April"} · {ago(m.created_at)}</span></span></button>)}
          {q.trim().length > 1 && found.data?.length === 0 && <p className="text-muted">No messages with "{q}".</p>}</section>
        <section aria-label="Catch up" className="grid gap-2">{sum.data ? <div className="rounded-card bg-tint p-5 text-on-tint"><AprilText text={sum.data.text} /><p className="mt-2 text-[0.95rem]">From {sum.data.messages} messages April may read. Some people may not share theirs.</p></div> : <Button tone="soft" icon={ListChecks} className="w-fit" busy={sum.isPending} onClick={() => sum.mutate(undefined)}>Catch me up with April</Button>}</section>
        <section aria-label="April and this chat" className="divide-y divide-line rounded-card bg-sunken px-5 py-1">
          <Toggle label="Let April use my messages here" hint={group ? "April can then answer from what you wrote, for people in this chat. Only your own messages: everyone decides for themselves." : `April can then help you both recall what you wrote. ${c.title.split(" ")[0]} decides about their own messages. She also notes plans and promises, privately for you.`} checked={c.my_ai_consent} disabled={set.isPending} onChange={(ai_consent) => set.mutate({ ai_consent })} />
          <Toggle label="Write down my calls here for April" hint="Your side of each call becomes text, and April remembers plans and promises from it. Only your own voice: everyone decides for themselves. The people in the call can read that text, and see during the call that it is on." checked={c.my_call_consent} disabled={set.isPending} onChange={(call_consent) => set.mutate({ call_consent })} />
          {group && <Toggle label="April can be asked in this chat" hint={admin ? "Anyone can write @April. She answers only from what this chat and family share." : "Only an admin can change this."} checked={c.april_enabled} disabled={!admin || set.isPending} onChange={(april_enabled) => set.mutate({ april_enabled })} />}
          {!group && c.my_style_shared !== null && <Toggle label={`Let ${c.title.split(" ")[0]} practise with how I write`} hint={c.my_ai_consent ? `When ${c.title.split(" ")[0]} rehearses a talk with you, the simulated partner can borrow your tone and phrases from messages you sent here. ${c.title.split(" ")[0]} sees nothing new. It ends after 180 days, or when you switch it off.` : "Switch on \"Let April use my messages here\" first. Your way of writing is learnt from those messages."} checked={c.my_style_shared} disabled={set.isPending || (!c.my_ai_consent && !c.my_style_shared)} onChange={(style_shared) => set.mutate({ style_shared })} />}
          {!group && privacy && <Toggle label="Check in with me after a tense chat" hint="Covers every one-to-one chat April may read. Only you are told." checked={privacy.conflict_checkins} disabled={allow.isPending} onChange={(conflict_checkins) => allow.mutate({ ...privacy, conflict_checkins })} />}
          <Toggle label="Mute notifications" checked={c.muted} disabled={set.isPending} onChange={(muted) => set.mutate({ muted })} /></section>
        <section aria-label="Translation in this chat" className="divide-y divide-line rounded-card bg-sunken px-5 py-1">
          <Toggle label={t("Translate chat messages automatically")} hint="Only in this chat, for people who let their messages be translated. When this is off, choose Translate from a message's menu." checked={c.my_auto_translate_text} disabled={set.isPending} onChange={(auto_translate_text) => set.mutate({ auto_translate_text })} />
          <Toggle label={t("Translate voice messages automatically")} hint="Only in this chat. When this is off, you hear the original until you choose Translate." checked={c.my_auto_translate_voice} disabled={set.isPending} onChange={(auto_translate_voice) => set.mutate({ auto_translate_voice })} />
          {words?.available && <Toggle label={t("Translate what I write and say")} hint="In all your chats, for people who use another language. Sarvam AI processes your words to do this. It doesn't let April read them. Switching it off also stops translations in your voice." checked={words.translate_messages} disabled={mayTranslate.isPending} onChange={(v) => mayTranslate.mutate(v)} />}</section>
        <section aria-label="People"><div className="mb-1 flex items-center justify-between"><h3 className="text-[1.1rem]">{c.members.length} people</h3>{c.type === "GROUP" && admin && <Button size="sm" tone="soft" icon={UserPlus} onClick={() => setAdding(!adding)}>Add</Button>}</div>
          {adding && <ul className="mb-3 rounded-control bg-sunken p-1.5">{tree?.nodes.filter((n) => n.user_id && !inside.has(n.user_id)).map((n) => <li key={n.id}><button type="button" onClick={() => add.mutate(n.user_id!)} className="flex w-full items-center gap-3 rounded-xl p-1.5 text-left hover:bg-tint"><Avatar id={n.id} name={n.name} url={n.avatar_url} size={34} />{n.name}</button></li>)}</ul>}
          <ul>{c.members.map((m) => <li key={m.user.id} className="flex items-center gap-3 py-1.5"><Avatar id={m.user.id} name={m.user.name} url={m.user.avatar_url} online={m.online} size={40} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{m.user.id === me.id ? "You" : m.user.name}</span>{(m.ai_consent || m.call_consent) && <span className="text-[0.93rem] text-muted">Shares {[m.ai_consent && "messages", m.call_consent && "calls"].filter(Boolean).join(" and ")} with April</span>}</span>{m.role === "ADMIN" && c.type === "GROUP" && <Badge>Admin</Badge>}{c.type === "GROUP" && admin && m.user.id !== me.id && <IconButton label={`Remove ${m.user.name}`} icon={X} onClick={() => leave.mutate(m.user.id)} />}</li>)}</ul></section>
        {c.type === "GROUP" && <Button tone="danger" icon={LogOut} busy={leave.isPending} onClick={() => leave.mutate(me.id)}>Leave group</Button>}
      </div>
    </Dialog>
  );
}
