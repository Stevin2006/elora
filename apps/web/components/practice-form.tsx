"use client";
import type { ReactionStyle } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, Field, IconButton, Notice, Page, Select, Textarea, Toggle } from "@/components/ui";
import { cn } from "@/lib/cn";
import { api, ok, useAct, useAprilStatus, useMe, useTree } from "@/lib/data";
import { ago } from "@/lib/format";
const STYLES: [ReactionStyle, string, string][] = [["SUPPORTIVE", "Supportive", "Warm, on your side"], ["QUESTIONING", "Questioning", "Curious, asks why"], ["CONCERNED", "Worried", "Cares, and frets"], ["CHALLENGING", "Challenging", "Pushes back, never cruel"]];
/** Sets up a rehearsal. Used by Simulations and, for a disagreement, by Reconnect. */
export function PracticeForm() {
  const router = useRouter(), me = useMe().data!, tree = useTree().data, ready = useAprilStatus().data?.mode === "sarvam", status = useAprilStatus().data;
  const [scenario, setS] = useState(""), [person, setP] = useState(""), [style, setStyle] = useState<ReactionStyle>("QUESTIONING"), [personal, setPersonal] = useState(false), [voice, setVoice] = useState(false);
  useEffect(() => { const raw = sessionStorage.getItem("elora-practice"); if (!raw) return; sessionStorage.removeItem("elora-practice"); const p = JSON.parse(raw); const t = setTimeout(() => { setS(p.scenario ?? ""); setP(p.person_id ?? ""); }, 0); return () => clearTimeout(t); }, []);
  const shared = useQuery({ queryKey: ["voices"], queryFn: () => ok(api.GET("/api/v1/voice-profiles/shared-with-me")) }).data;
  const who = tree?.nodes.find((n) => n.id === person), theirs = !!who?.user_id && !!shared?.some((v) => v.owner.id === who.user_id && v.purpose === "VOICE_SIMULATION");
  const start = useAct(() => ok(api.POST("/api/v1/simulations", { body: { scenario: scenario.trim(), person_id: person || null, reaction_style: style, personalize: personal && !!who?.user_id, mode: voice && theirs ? "VOICE_SIMULATION" : "TEXT_SIMULATION" } })), { refresh: [["practice"]], onDone: (s) => router.push(`/echo/practice/${s.id}`) });
  return <>
      {status && !ready && <div className="mb-6"><Notice title="Practice isn't available on this server">It needs a Sarvam key, which hasn't been added yet.</Notice></div>}
      <form className="grid gap-6" onSubmit={(e) => { e.preventDefault(); start.mutate(); }}>
        <Field label="What do you want to talk about?" hint="A sentence or two about the situation helps.">{(p) => <Textarea {...p} rows={4} value={scenario} maxLength={1500} onChange={(e) => setS(e.target.value)} placeholder="I want to tell Appa I'm changing jobs and moving to Pune" />}</Field>
        <Field label="Who is it with?">{(p) => <Select {...p} value={person} onChange={(e) => { setP(e.target.value); setPersonal(false); setVoice(false); }}><option value="">Someone in general</option>{tree?.nodes.filter((n) => n.id !== me.person_id && !n.is_deceased).map((n) => <option key={n.id} value={n.id}>{n.name}{n.relationship ? `, your ${n.relationship.label}` : ""}</option>)}</Select>}</Field>
        <fieldset><legend className="mb-2 font-semibold">How should they respond?</legend><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{STYLES.map(([v, n, d]) => <button key={v} type="button" aria-pressed={style === v} onClick={() => setStyle(v)} className={cn("rounded-card p-4 text-left ring-1", style === v ? "bg-tint text-on-tint ring-2 ring-turmeric" : "bg-surface ring-line hover:bg-sunken")}><span className="block font-semibold">{n}</span><span className="text-[0.95rem] opacity-80">{d}</span></button>)}</div></fieldset>
        {who?.user_id && <div><Toggle label={`Borrow how ${who.name.split(" ")[0]} writes`} hint="Only works if they've allowed it for you." checked={personal} onChange={setPersonal} />{theirs && <Toggle label={`Use ${who.name.split(" ")[0]}'s AI voice`} hint="They gave you permission for this. Always marked as computer-made." checked={voice} onChange={(v) => { setVoice(v); if (v) setPersonal(true); }} />}</div>}
        <Button type="submit" busy={start.isPending} disabled={!ready || scenario.trim().length < 10}>Start practising</Button>
        <p className="-mt-3 text-[0.95rem] text-muted">Your partner is simulated. It can't predict what anyone will really say, and nothing reaches your relative.</p>
      </form>
  </>;
}
