"use client";
import { CheckIns, useSignals } from "@/components/check-ins";
import { ProposalCard } from "@/components/proposal";
import { TalkAloud, useTalking } from "@/components/talk-aloud";
import { useQuery } from "@tanstack/react-query";
import { HeartHandshake, Send, ShieldAlert, Users } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import type { Proposal } from "@elora/shared-types";
import { AprilText } from "@/components/april-text";
import { April, Sparkle } from "@/components/marks";
import { Avatar, Badge, Button, Dialog, Field, IconButton, LoadFailed, Notice, Page, Select, Textarea, Toggle } from "@/components/ui";
import { api, failed, ok, rehearsePath, useAct, useAprilStatus, useMe, useTree } from "@/lib/data";
import { useVoice } from "@/lib/voice";
import { PersonActions } from "@/components/person-actions";
const STATUS: Record<string, string> = { INVITED: "Waiting for an answer", ACTIVE: "Open", ENDED: "Finished", DECLINED: "Declined" };
export default function ReconnectPage() { return <Suspense><Reconnect /></Suspense>; }
function Reconnect() {
  const me = useMe().data!, router = useRouter(), tree = useTree().data, status = useAprilStatus().data, ready = status?.mode === "sarvam";
  const signal = useSearchParams().get("signal"), signals = useSignals(), noticed = signals.data?.find((s) => s.id === signal), talking = useTalking(), spoken = useVoice((v) => v.turns);
  const [picked, setPerson] = useState<string | null>(null), person = picked ?? noticed?.person_id ?? "", [draft, setDraft] = useState<Proposal | null>(null), [text, setText] = useState(""), [talk, setTalk] = useState<{ mine: boolean; text: string; safety?: boolean }[]>([]), [sid, setSid] = useState<string | null>(null), [rehearse, setR] = useState(false), [asking, setAsking] = useState(false);
  const privacy = useQuery({ queryKey: ["privacy"], queryFn: () => ok(api.GET("/api/v1/privacy")) }).data;
  const sessions = useQuery({ queryKey: ["mediation", "sessions"], queryFn: () => ok(api.GET("/api/v1/mediation/sessions")) });
  const who = tree?.nodes.find((n) => n.id === person), unsafe = talk.some((l) => l.safety);
  const allow = useAct((conflict_checkins: boolean) => ok(api.PUT("/api/v1/privacy", { body: { ...privacy!, conflict_checkins } })), { refresh: [["privacy"], ["mediation", "signals"]] });
  const sorry = useAct(() => ok(api.POST("/api/v1/mediation/apology", { body: { session_id: sid!, person_id: person } })), { onDone: setDraft });
  const later = useAct(() => ok(api.POST("/api/v1/reminders", { body: { text: `How are things with ${who!.name.split(" ")[0]} now?`, due_at: new Date(Date.now() + 3 * 86_400_000).toISOString(), person_id: person } })), { refresh: [["reminders"]], done: "April will ask in three days" });
  /** A spoken talk is stored like a typed one, so it can be carried on in writing. */
  const heard = (session: string | null) => { const turns = useVoice.getState().turns; if (!session || !turns.length) return; setSid(session); const stop = turns.some((t) => t.april.includes("112")); setR(!stop); setTalk((l) => [...l, ...turns.flatMap((t) => [{ mine: true, text: t.me }, ...(t.april ? [{ mine: false, text: t.april, safety: t.april.includes("112") }] : [])])]); };
  const say = useAct((t: string) => ok(api.POST("/api/v1/mediation/check-in", { body: { text: t, session_id: sid, person_id: person || null } })), { onDone: (r) => { setSid(r.session_id); setR(r.can_rehearse); setTalk((l) => [...l, { mine: false, text: r.text, safety: r.safety }]); }, refresh: [["mediation", "signals"]] });
  const send = () => { const t = text.trim(); if (!t) return; setTalk((l) => [...l, { mine: true, text: t }]); setText(""); say.mutate(t, { onError: () => { setTalk((l) => l.slice(0, -1)); setText(t); } }); };
  const waiting = sessions.data?.filter((s) => s.my_turn || (s.status === "INVITED" && s.partner.id === me.id)).length;
  return (
    <Page title="Reconnect" intro="A private place to think through a disagreement. April won't take sides, and you never have to make up with anyone.">
      <div className="grid gap-9">
        {!!waiting && <Link href="#shared" className="rounded-card bg-tint p-4 font-semibold text-on-tint">{waiting === 1 ? "One shared conversation is" : `${waiting} shared conversations are`} waiting for you</Link>}
        <section aria-label="Talk it through"><h2 className="mb-1 text-[1.4rem]">Talk it through with April</h2><p className="mb-4 text-muted">Only you see this. It's never shown to the other person.</p>
          {noticed && !talk.length && <div className="mb-5 flex gap-3"><Sparkle size={28} /><p className="flex-1 text-[1.08rem]">Your chat with {noticed.person_name.split(" ")[0]} seemed to get a little tense. I may have read it wrong. How did it feel to you?</p></div>}
          {!talk.length && !noticed && !talking && <div className="mb-4 max-w-sm"><Field label="Who is it about?">{(p) => <Select {...p} value={person} onChange={(e) => setPerson(e.target.value)}><option value="">I'd rather not say</option>{tree?.nodes.filter((n) => n.id !== me.person_id && !n.is_deceased).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</Select>}</Field></div>}
          <div className="grid gap-4" role="log" aria-label="Private conversation">{talk.map((l, i) => l.mine ? <p key={i} className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-fill px-4 py-2.5 text-on-primary">{l.text}</p> : l.safety ? <div key={i} role="alert" className="rounded-card bg-error/10 p-5"><p className="mb-1 flex items-center gap-2 font-semibold text-error"><ShieldAlert className="size-5" aria-hidden />Your safety comes first</p><p className="whitespace-pre-wrap">{l.text}</p><p className="mt-3 flex flex-wrap gap-2">{[["Emergency", "112"], ["Women's helpline", "181"], ["Childline", "1098"], ["Tele-MANAS", "14416"]].map(([n, t]) => <a key={t} href={`tel:${t}`} className="inline-flex min-h-11 items-center rounded-control bg-surface px-4 font-semibold ring-1 ring-line">{n} {t}</a>)}</p></div> : <div key={i} className="flex gap-3"><Sparkle size={28} /><div className="min-w-0 flex-1"><AprilText text={l.text} /></div></div>)}{talking && spoken.map((t) => <div key={t.id} className="grid gap-4"><p className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-fill px-4 py-2.5 text-on-primary">{t.me}</p>{t.april && <div className="flex gap-3"><Sparkle size={28} /><div className="min-w-0 flex-1"><AprilText text={t.april} /></div></div>}</div>)}{say.isPending && <div className="flex items-center gap-3 text-muted" role="status"><April size={28} state="thinking" />Reading what you wrote</div>}</div>
          {status && !ready && <div className="mt-3"><Notice>April can't have this conversation yet because this server has no Sarvam key. If something feels unsafe, you can still write it here for helplines, or call 112.</Notice></div>}
          {!talking && <form className="mt-4 flex items-end gap-1 rounded-card bg-sunken p-1.5" onSubmit={(e) => { e.preventDefault(); send(); }}><Textarea rows={2} aria-label="What happened?" placeholder={talk.length ? "Write back" : "What happened, from your side?"} value={text} maxLength={3000} onChange={(e) => setText(e.target.value)} className="border-0 bg-transparent focus:ring-0" /><IconButton label="Send to April" icon={Send} type="submit" disabled={!text.trim() || say.isPending} className="bg-fill text-on-primary hover:bg-fill hover:text-on-primary" /></form>}
          {!unsafe && <div className="mt-3"><TalkAloud about={{ topic: "RECONNECT", person_id: person || null }} disabled={!!talk.length} onEnd={heard} /></div>}
          {talk.length > 1 && !unsafe && !talking && rehearse && <div className="mt-4 grid gap-4"><div className="flex flex-wrap gap-2"><Button tone="soft" onClick={() => void rehearsePath(who ?? (person ? { id: person } : undefined), talk.find((l) => l.mine)?.text ?? "").then((to) => router.push(to)).catch(failed)}>Rehearse what you'd say</Button>{who?.user_id && <Button tone="soft" busy={sorry.isPending} onClick={() => sorry.mutate(undefined)}>Help me write to them</Button>}{who && <Button tone="soft" busy={later.isPending} disabled={later.isSuccess} onClick={() => later.mutate(undefined)}>Ask me in three days</Button>}</div>{draft && <ProposalCard key={draft.text} p={draft} />}{who && <PersonActions person={who} className="max-w-sm" />}</div>}</section>
        <section aria-label="Check-ins" className="grid gap-3"><h2 className="text-[1.4rem]">When April checks in</h2>{privacy && <div className="rounded-card bg-sunken px-5 py-1"><Toggle label="Check in with me after a tense chat" hint="April looks at one-to-one chats once they go quiet, and only at messages whose authors let her read them. If something seemed tense she tells you alone. Silence never counts." checked={privacy.conflict_checkins} disabled={allow.isPending} onChange={(v) => allow.mutate(v)} /></div>}{!signal && <CheckIns />}</section>
        <div id="shared" className="grid scroll-mt-24 gap-5">
        <section aria-label="A shared conversation" className="flex flex-wrap items-center gap-4 rounded-card bg-tint p-6 text-on-tint"><HeartHandshake className="size-9 shrink-0" aria-hidden /><div className="min-w-56 flex-1"><h2 className="text-[1.25rem]">Invite them to talk with April's help</h2><p>You take turns, and April keeps it fair. They can say no without giving a reason.</p></div><Button icon={Users} disabled={!ready} onClick={() => setAsking(true)}>Invite someone</Button></section>
        {sessions.data?.map((s) => { const o = s.initiator.id === me.id ? s.partner : s.initiator; return <Link key={s.id} href={`/reconnect/${s.id}`} className="card flex items-center gap-4 p-4 hover:bg-sunken"><Avatar id={o.id} name={o.name} url={o.avatar_url} /><span className="min-w-0 flex-1"><span className="block font-semibold">{s.status === "INVITED" && s.partner.id === me.id ? `${o.name} would like to talk with you` : `Talking with ${o.name}`}</span><span className="block truncate text-muted">{s.topic}</span></span><Badge>{s.my_turn ? "Your turn" : s.status === "INVITED" && s.partner.id === me.id ? "Your choice" : s.status === "ACTIVE" ? "Their turn" : STATUS[s.status]}</Badge></Link>; })}
        {sessions.error && <LoadFailed error={sessions.error} retry={() => void sessions.refetch()} />}{sessions.data?.length === 0 && <p className="text-muted">Conversations you start or are invited to will be listed here.</p>}
        </div>
      </div>
      {asking && <Invite onClose={() => setAsking(false)} initial={who?.user_id ?? ""} />}
    </Page>
  );
}
function Invite({ onClose, initial }: { onClose: () => void; initial: string }) {
  const router = useRouter(), me = useMe().data!, people = (useTree().data?.nodes ?? []).filter((n) => n.user_id && n.user_id !== me.id), [partner_id, setP] = useState(initial), [topic, setT] = useState("");
  const go = useAct(() => ok(api.POST("/api/v1/mediation/sessions", { body: { partner_id, topic: topic.trim() } })), { refresh: [["mediation"]], onDone: (s) => router.push(`/reconnect/${s.id}`) });
  return <Dialog open onClose={onClose} title="Invite them to talk" description="They'll see your name and the topic, nothing you wrote privately."><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); go.mutate(); }}><Field label="Who">{(p) => <Select {...p} required value={partner_id} onChange={(e) => setP(e.target.value)}><option value="">Choose a relative</option>{people.map((n) => <option key={n.id} value={n.user_id!}>{n.name}</option>)}</Select>}</Field><Field label="What would you like to talk about?" hint="Keep it neutral. They'll read this first.">{(p) => <Textarea {...p} value={topic} maxLength={300} onChange={(e) => setT(e.target.value)} placeholder="How we plan family trips" />}</Field><Button type="submit" busy={go.isPending} disabled={!partner_id || topic.trim().length < 3}>Send invitation</Button></form></Dialog>;
}
