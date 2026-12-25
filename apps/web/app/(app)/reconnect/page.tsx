"use client";
import { PracticeForm } from "@/components/practice-form";
import { useView } from "@/lib/nav";
import { useQuery } from "@tanstack/react-query";
import { HeartHandshake, Send, ShieldAlert, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AprilText } from "@/components/april-text";
import { April, Sparkle } from "@/components/marks";
import { Avatar, Badge, Button, Dialog, Field, IconButton, LoadFailed, Notice, Page, Select, Textarea } from "@/components/ui";
import { api, ok, useAct, useAprilStatus, useMe, useTree } from "@/lib/data";
import { ago } from "@/lib/format";
import { PersonActions } from "@/components/person-actions";
const KIND: Record<string, string> = { HURTFUL_WORDS: "Some words may have hurt", FRUSTRATION: "Someone sounded frustrated", MISUNDERSTANDING: "It may have been a misunderstanding" };
const STATUS: Record<string, string> = { INVITED: "Waiting for an answer", ACTIVE: "Open", ENDED: "Finished", DECLINED: "Declined" };
export default function ReconnectPage() {
  const me = useMe().data!, router = useRouter(), tree = useTree().data, status = useAprilStatus().data, ready = status?.mode === "sarvam";
  const [person, setPerson] = useState(""), [text, setText] = useState(""), [talk, setTalk] = useState<{ mine: boolean; text: string; safety?: boolean }[]>([]), [sid, setSid] = useState<string | null>(null), [rehearse, setR] = useState(false), [asking, setAsking] = useState(false);
  const privacy = useQuery({ queryKey: ["privacy"], queryFn: () => ok(api.GET("/api/v1/privacy")) }).data;
  const signals = useQuery({ queryKey: ["mediation", "signals"], queryFn: () => ok(api.GET("/api/v1/mediation/signals")) }), sessions = useQuery({ queryKey: ["mediation", "sessions"], queryFn: () => ok(api.GET("/api/v1/mediation/sessions")) });
  const scan = useAct(() => ok(api.POST("/api/v1/mediation/signals/scan")), { refresh: [["mediation", "signals"]] });
  const dismiss = useAct((signal_id: string) => ok(api.POST("/api/v1/mediation/signals/{signal_id}/dismiss", { params: { path: { signal_id } } })), { refresh: [["mediation", "signals"]] });
  const say = useAct((t: string) => ok(api.POST("/api/v1/mediation/check-in", { body: { text: t, session_id: sid, person_id: person || null } })), { onDone: (r) => { setSid(r.session_id); setR(r.can_rehearse); setTalk((l) => [...l, { mine: false, text: r.text, safety: r.safety }]); } });
  const send = () => { const t = text.trim(); if (!t) return; setTalk((l) => [...l, { mine: true, text: t }]); setText(""); say.mutate(t, { onError: () => { setTalk((l) => l.slice(0, -1)); setText(t); } }); };
  const view = useView(), waiting = sessions.data?.filter((s) => s.my_turn || (s.status === "INVITED" && s.partner.id === me.id)).length;
  const who = tree?.nodes.find((n) => n.id === person), unsafe = talk.some((l) => l.safety);
  return (
    <Page title="Reconnect" intro="A private place to think through a disagreement. April won't take sides, and you never have to make up with anyone.">
      {view === "rehearsal" ? <PracticeForm /> : view === "mediation" ? <div className="grid gap-5">
        <section aria-label="A shared conversation" className="flex flex-wrap items-center gap-4 rounded-card bg-tint p-6 text-on-tint"><HeartHandshake className="size-9 shrink-0" aria-hidden /><div className="min-w-56 flex-1"><h2 className="text-[1.25rem]">Invite them to talk with April's help</h2><p>You take turns, and April keeps it fair. They can say no without giving a reason.</p></div><Button icon={Users} disabled={!ready} onClick={() => setAsking(true)}>Invite someone</Button></section>
        {sessions.data?.map((s) => { const o = s.initiator.id === me.id ? s.partner : s.initiator; return <Link key={s.id} href={`/reconnect/${s.id}`} className="card flex items-center gap-4 p-4 hover:bg-sunken"><Avatar id={o.id} name={o.name} url={o.avatar_url} /><span className="min-w-0 flex-1"><span className="block font-semibold">{s.status === "INVITED" && s.partner.id === me.id ? `${o.name} would like to talk with you` : `Talking with ${o.name}`}</span><span className="block truncate text-muted">{s.topic}</span></span><Badge>{s.my_turn ? "Your turn" : s.status === "INVITED" && s.partner.id === me.id ? "Your choice" : s.status === "ACTIVE" ? "Their turn" : STATUS[s.status]}</Badge></Link>; })}
        {sessions.error && <LoadFailed error={sessions.error} retry={() => void sessions.refetch()} />}{sessions.data?.length === 0 && <p className="text-muted">Conversations you start or are invited to will be listed here.</p>}
        </div> : <div className="grid gap-9">
        {!!waiting && <Link href="/reconnect?view=mediation" className="rounded-card bg-tint p-4 font-semibold text-on-tint">{waiting === 1 ? "One shared conversation is" : `${waiting} shared conversations are`} waiting for you</Link>}
        <section aria-label="Talk it through"><h2 className="mb-1 text-[1.4rem]">Talk it through with April</h2><p className="mb-4 text-muted">Only you see this. It's never shown to the other person.</p>
          {!talk.length && <div className="mb-4 max-w-sm"><Field label="Who is it about?">{(p) => <Select {...p} value={person} onChange={(e) => setPerson(e.target.value)}><option value="">I'd rather not say</option>{tree?.nodes.filter((n) => n.id !== me.person_id && !n.is_deceased).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</Select>}</Field></div>}
          <div className="grid gap-4" role="log" aria-label="Private conversation">{talk.map((l, i) => l.mine ? <p key={i} className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-fill px-4 py-2.5 text-on-primary">{l.text}</p> : l.safety ? <div key={i} role="alert" className="rounded-card bg-error/10 p-5"><p className="mb-1 flex items-center gap-2 font-semibold text-error"><ShieldAlert className="size-5" aria-hidden />Your safety comes first</p><p className="whitespace-pre-wrap">{l.text}</p><p className="mt-3 flex flex-wrap gap-2">{[["Emergency", "112"], ["Women's helpline", "181"], ["Childline", "1098"], ["Tele-MANAS", "14416"]].map(([n, t]) => <a key={t} href={`tel:${t}`} className="inline-flex min-h-11 items-center rounded-control bg-surface px-4 font-semibold ring-1 ring-line">{n} {t}</a>)}</p></div> : <div key={i} className="flex gap-3"><Sparkle size={28} /><div className="min-w-0 flex-1"><AprilText text={l.text} /></div></div>)}{say.isPending && <div className="flex items-center gap-3 text-muted" role="status"><April size={28} state="thinking" />Reading what you wrote</div>}</div>
          {status && !ready && <div className="mt-3"><Notice>April can't have this conversation yet because this server has no Sarvam key. If something feels unsafe, you can still write it here for helplines, or call 112.</Notice></div>}
          <form className="mt-4 flex items-end gap-1 rounded-card bg-sunken p-1.5" onSubmit={(e) => { e.preventDefault(); send(); }}><Textarea rows={2} aria-label="What happened?" placeholder={talk.length ? "Write back" : "What happened, from your side?"} value={text} maxLength={3000} onChange={(e) => setText(e.target.value)} className="border-0 bg-transparent focus:ring-0" /><IconButton label="Send to April" icon={Send} type="submit" disabled={!text.trim() || say.isPending} className="bg-fill text-on-primary hover:bg-fill hover:text-on-primary" /></form>
          {talk.length > 1 && !unsafe && <div className="mt-4 grid gap-3">{rehearse && <Button tone="soft" className="w-fit" onClick={() => { sessionStorage.setItem("elora-practice", JSON.stringify({ scenario: talk.find((l) => l.mine)?.text ?? "", person_id: person })); router.push("/reconnect?view=rehearsal"); }}>Practise what you'd say</Button>}{who && rehearse && <PersonActions person={who} className="max-w-sm" />}</div>}</section>
        <section aria-label="Gentle check-ins"><h2 className="mb-1 text-[1.4rem]">Gentle check-ins</h2>{!privacy ? null : !privacy.conflict_checkins ? <p className="text-muted">Off. If you turn this on in <Link href="/settings?view=consent" className="font-semibold text-primary">Settings</Link>, April can look at direct chats you both let her read and ask if you're okay. She never treats silence as a sign of anything.</p> : <>
          {signals.data?.length ? <ul className="grid gap-3">{signals.data.map((s) => <li key={s.id} className="card p-4"><p><strong>{KIND[s.kind] ?? "Something felt tense"}</strong> between you and {s.person_name}, {ago(s.created_at)}.</p><p className="text-muted">{s.note}</p><div className="-ml-3 mt-1"><Button size="sm" tone="quiet" className="text-primary" onClick={() => { setPerson(s.person_id); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Talk it through</Button><Button size="sm" tone="quiet" onClick={() => dismiss.mutate(s.id)}>It's fine</Button></div></li>)}</ul> : <p className="text-muted">Nothing to check in about.</p>}<Button size="sm" tone="soft" className="mt-3" busy={scan.isPending} onClick={() => scan.mutate(undefined)}>Check now</Button></>}</section>
        </div>}
      {asking && <Invite onClose={() => setAsking(false)} initial={who?.user_id ?? ""} />}
    </Page>
  );
}
function Invite({ onClose, initial }: { onClose: () => void; initial: string }) {
  const router = useRouter(), me = useMe().data!, people = (useTree().data?.nodes ?? []).filter((n) => n.user_id && n.user_id !== me.id), [partner_id, setP] = useState(initial), [topic, setT] = useState("");
  const go = useAct(() => ok(api.POST("/api/v1/mediation/sessions", { body: { partner_id, topic: topic.trim() } })), { refresh: [["mediation"]], onDone: (s) => router.push(`/reconnect/${s.id}`) });
  return <Dialog open onClose={onClose} title="Invite them to talk" description="They'll see your name and the topic, nothing you wrote privately."><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); go.mutate(); }}><Field label="Who">{(p) => <Select {...p} required value={partner_id} onChange={(e) => setP(e.target.value)}><option value="">Choose a relative</option>{people.map((n) => <option key={n.id} value={n.user_id!}>{n.name}</option>)}</Select>}</Field><Field label="What would you like to talk about?" hint="Keep it neutral. They'll read this first.">{(p) => <Textarea {...p} value={topic} maxLength={300} onChange={(e) => setT(e.target.value)} placeholder="How we plan family trips" />}</Field><Button type="submit" busy={go.isPending} disabled={!partner_id || topic.trim().length < 3}>Send invitation</Button></form></Dialog>;
}
