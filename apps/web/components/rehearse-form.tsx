"use client";
import type { ReactionStyle } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, Field, IconButton, Notice, Select, Textarea, Toggle } from "@/components/ui";
import { cn } from "@/lib/cn";
import { api, ok, useAct, useAprilStatus, useMe, useTree } from "@/lib/data";
import { ago, fullDate } from "@/lib/format";
const STYLES: [ReactionStyle, string, string][] = [["SUPPORTIVE", "Supportive", "Warm, on your side"], ["QUESTIONING", "Questioning", "Curious, asks why"], ["CONCERNED", "Worried", "Cares, and frets"], ["CHALLENGING", "Challenging", "Pushes back, never cruel"]];
/** Sets up a rehearsal. Inside a one-to-one chat the person is already known. */
export function RehearseForm({ person: fixed, name, onStart }: { person?: string | null; name?: string; onStart: (id: string) => void }) {
  const me = useMe().data!, tree = useTree().data, ready = useAprilStatus().data?.mode === "sarvam", status = useAprilStatus().data;
  const [scenario, setS] = useState(""), [person, setP] = useState(fixed ?? ""), [style, setStyle] = useState<ReactionStyle>("QUESTIONING"), [personal, setPersonal] = useState(false), [voice, setVoice] = useState(false);
  useEffect(() => { const raw = sessionStorage.getItem("elora-practice"); if (!raw) return; sessionStorage.removeItem("elora-practice"); const p = JSON.parse(raw); const t = setTimeout(() => { setS(p.scenario ?? ""); if (!fixed) setP(p.person_id ?? ""); }, 0); return () => clearTimeout(t); }, [fixed]);
  const shared = useQuery({ queryKey: ["voices"], queryFn: () => ok(api.GET("/api/v1/voice-profiles/shared-with-me")) }).data;
  const who = tree?.nodes.find((n) => n.id === person), theirs = !!who?.user_id && !!shared?.some((v) => v.owner.id === who.user_id && v.purpose === "VOICE_SIMULATION");
  const asked = useQuery({ queryKey: ["rehearsal-voice", person], enabled: !!person, queryFn: () => ok(api.GET("/api/v1/rehearsal-voice/{person_id}", { params: { path: { person_id: person } } })) }).data, first = (who?.name ?? name)?.split(" ")[0] ?? "them", agreed = !!person && asked?.state === "READY";
  const [own, setOwn] = useState(true), ask = useAct(() => ok(api.POST("/api/v1/rehearsal-voice/{person_id}", { params: { path: { person_id: person } } })), { refresh: [["rehearsal-voice"], ["conversations"], ["messages"]], done: "Asked in your chat" });
  const start = useAct(() => ok(api.POST("/api/v1/simulations", { body: { scenario: scenario.trim(), person_id: person || null, reaction_style: style, personalize: personal && !!asked?.style, mode: (agreed && own) || (voice && theirs) ? "VOICE_SIMULATION" : "TEXT_SIMULATION" } })), { refresh: [["practice"]], onDone: (s) => onStart(s.id) });
  return <>
      {status && !ready && <div className="mb-6"><Notice title="Rehearsing isn't available on this server">It needs a Sarvam key, which hasn't been added yet.</Notice></div>}
      <form className="grid gap-6" onSubmit={(e) => { e.preventDefault(); start.mutate(); }}>
        <Field label="What do you want to talk about?" hint="A sentence or two about the situation helps.">{(p) => <Textarea {...p} rows={4} value={scenario} maxLength={1500} onChange={(e) => setS(e.target.value)} placeholder="I want to tell Appa I'm changing jobs and moving to Pune" />}</Field>
        {!fixed && <Field label="Who is it with?">{(p) => <Select {...p} value={person} onChange={(e) => { setP(e.target.value); setPersonal(false); setVoice(false); }}><option value="">Someone in general</option>{tree?.nodes.filter((n) => n.id !== me.person_id && !n.is_deceased).map((n) => <option key={n.id} value={n.id}>{n.name}{n.relationship ? `, your ${n.relationship.label}` : ""}</option>)}</Select>}</Field>}
        <fieldset><legend className="mb-2 font-semibold">How should they respond?</legend><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{STYLES.map(([v, n, d]) => <button key={v} type="button" aria-pressed={style === v} onClick={() => setStyle(v)} className={cn("rounded-card p-4 text-left ring-1", style === v ? "bg-tint text-on-tint ring-2 ring-fill" : "bg-surface ring-line hover:bg-sunken")}><span className="block font-semibold">{n}</span><span className="text-[0.95rem] opacity-80">{d}</span></button>)}</div></fieldset>
        {who?.user_id && asked && asked.style !== null && <div>{asked.style ? <Toggle label={`Borrow how ${first} writes`} hint={`${first} allowed this. The partner uses their tone and phrases, not their opinions.`} checked={personal} onChange={setPersonal} /> : <div className="py-2"><p className="font-semibold">Borrow how {first} writes</p><p className="text-muted">{`Not possible yet. In the details of your chat, ${first} can let April use their messages and switch on "Let ${me?.display_name.split(" ")[0] ?? "me"} practise with how I write".`}</p></div>}{theirs && !agreed && <Toggle label={`Use ${who.name.split(" ")[0]}'s AI voice`} hint="They gave you permission for this. Always marked as computer-made." checked={voice} onChange={(v) => { setVoice(v); if (v) setPersonal(true); }} />}</div>}
        {person && asked && asked.state !== "UNAVAILABLE" && <section aria-label="Their voice" className="grid gap-3 rounded-card border border-line bg-surface p-4">
          {agreed ? <Toggle label={`Hear it in ${first}'s voice`} hint={`An AI copy, agreed until ${fullDate(asked.expires_at!)}. ${first} can stop it at any time.`} checked={own} onChange={setOwn} />
            : <><div><p className="font-semibold">{asked.state === "ASKED" ? `Waiting for ${first}'s answer` : asked.state === "DECLINED" ? `${first} said not now` : `Hear it in ${first}'s voice`}</p><p className="text-muted">{asked.state === "ASKED" ? "Until then you can rehearse with a stand-in voice." : asked.state === "DECLINED" ? "You can still rehearse with a stand-in voice." : `${first} gets a request in your chat and has to agree before any copy is made. They won't see what you rehearse.`}</p></div>{asked.state === "NONE" && <Button tone="soft" className="w-fit" busy={ask.isPending} disabled={!ready} onClick={() => ask.mutate()}>Ask for their voice</Button>}</>}</section>}
        <Button type="submit" busy={start.isPending} disabled={!ready || scenario.trim().length < 10}>Start rehearsing</Button>
        <p className="-mt-3 text-[0.95rem] text-muted">Your partner is simulated. It can't predict what anyone will really say, and nothing you say here is sent to them.</p>
      </form>
  </>;
}

type Session = { id: string; scenario: string; mode: string; person_id: string | null; person_name: string | null; created_at: string; ended_at: string | null };
/** Earlier rehearsals: with one person inside their chat, or all of them. */
export function Rehearsals({ person, href }: { person?: string | null; href: (id: string) => string }) {
  const q = useQuery({ queryKey: ["practice"], queryFn: () => ok(api.GET("/api/v1/simulations")) }), list = (q.data as Session[] | undefined)?.filter((s) => !person || s.person_id === person);
  const remove = useAct((session_id: string) => ok(api.DELETE("/api/v1/simulations/{session_id}", { params: { path: { session_id } } })), { refresh: [["practice"]] });
  if (!list?.length) return null;
  return <section aria-label="Earlier rehearsals"><h2 className="mb-2 text-[1.25rem]">Earlier rehearsals</h2><ul className="grid gap-0.5">{list.map((s) => <li key={s.id} className="flex items-center"><Link href={href(s.id)} className="min-w-0 flex-1 rounded-control py-2.5 hover:bg-sunken"><span className="block truncate font-semibold">{s.scenario}</span><span className="text-muted">{person ? "" : `${s.person_name ?? "Someone in general"} · `}{ago(s.created_at)}{s.ended_at ? " · Finished" : ""}</span></Link><IconButton label="Delete this rehearsal" icon={Trash2} onClick={() => remove.mutate(s.id)} /></li>)}</ul></section>;
}
