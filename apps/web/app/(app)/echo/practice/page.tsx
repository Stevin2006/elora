"use client";
import { useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import Link from "next/link";
import { PracticeForm } from "@/components/practice-form";
import { Avatar, buttonClass, Empty, IconButton, Loaded, Page } from "@/components/ui";
import { api, ok, useAct } from "@/lib/data";
import { ago } from "@/lib/format";
import { useView } from "@/lib/nav";
type Session = { id: string; scenario: string; mode: string; person_name: string | null; created_at: string; ended_at: string | null };
export default function PracticePage() {
  const view = useView(), list = useQuery({ queryKey: ["practice"], queryFn: () => ok(api.GET("/api/v1/simulations")) }), shared = useQuery({ queryKey: ["voices"], queryFn: () => ok(api.GET("/api/v1/voice-profiles/shared-with-me")) });
  const start = <Link href="/echo/practice" className={buttonClass()}>Start one</Link>, open = (mode: string) => ({ ...list, data: list.data?.filter((s) => !s.ended_at && (s.mode === "VOICE_SIMULATION") === (mode === "voice")) });
  return (
    <Page title="Simulations" intro="Say the hard thing here first, and hear how it might land.">
      {view === "history" ? <Loaded query={list}>{(l) => l.length ? <Sessions list={l} /> : <Empty title="No rehearsals yet" action={start}>Everything you practise is kept here, only for you, until you delete it.</Empty>}</Loaded>
        : view === "text" ? <Loaded query={open("text")}>{(l) => l.length ? <><h2 className="mb-2 text-[1.25rem]">Carry on in text</h2><Sessions list={l} /></> : <Empty title="No text rehearsals in progress" action={start}>You write, and a simulated partner writes back.</Empty>}</Loaded>
        : view === "voice" ? <div className="grid gap-9">
            <section aria-label="Voices you can practise with"><h2 className="mb-2 text-[1.25rem]">Voices you can practise with</h2><Loaded query={{ ...shared, data: shared.data?.filter((v) => v.purpose === "VOICE_SIMULATION") }}>{(l) => l.length ? <ul className="grid gap-1">{l.map((v) => <li key={v.owner.id} className="flex items-center gap-3 py-1.5"><Avatar id={v.owner.id} name={v.owner.name} url={v.owner.avatar_url} /><span className="font-semibold">{v.owner.name}</span></li>)}</ul>
              : <p className="text-muted">None yet. A relative has to allow it themselves, out loud, under Echo. Until then you can rehearse in text.</p>}</Loaded></section>
            <Loaded query={open("voice")}>{(l) => l.length ? <section><h2 className="mb-2 text-[1.25rem]">Carry on in voice</h2><Sessions list={l} /></section> : <></>}</Loaded></div>
        : <PracticeForm />}
    </Page>
  );
}
function Sessions({ list }: { list: Session[] }) {
  const remove = useAct((session_id: string) => ok(api.DELETE("/api/v1/simulations/{session_id}", { params: { path: { session_id } } })), { refresh: [["practice"]] });
  return <ul className="grid gap-0.5">{list.map((s) => <li key={s.id} className="flex items-center"><Link href={`/echo/practice/${s.id}`} className="min-w-0 flex-1 rounded-control p-2.5 hover:bg-sunken"><span className="block truncate font-semibold">{s.scenario}</span><span className="text-muted">{s.person_name ?? "Someone in general"} · {ago(s.created_at)}{s.mode === "VOICE_SIMULATION" && " · Voice"}{s.ended_at && " · Finished"}</span></Link><IconButton label="Delete this practice" icon={Trash2} onClick={() => remove.mutate(s.id)} /></li>)}</ul>;
}
