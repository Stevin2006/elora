"use client";
import type { components, ReactionStyle } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { Bot, Send, Volume2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AprilText } from "@/components/april-text";
import { Button, buttonClass, Dialog, IconButton, Loaded, Notice, Page, Select, Textarea } from "@/components/ui";
import { playBlob } from "@/lib/audio";
import { api, failed, ok, useAct } from "@/lib/data";
import { sentence } from "@/lib/format";
export default function PracticeSession() {
  const { id } = useParams<{ id: string }>(), at = { params: { path: { session_id: id } } }, refresh = [["practice", id]], end = useRef<HTMLDivElement>(null);
  const q = useQuery({ queryKey: ["practice", id], queryFn: () => ok(api.GET("/api/v1/simulations/{session_id}", at)) }), s = q.data;
  const [text, setText] = useState(""), [style, setStyle] = useState<ReactionStyle | "">(""), [ways, setWays] = useState<components["schemas"]["Reactions"] | null>(null), [sent, setSent] = useState<string | null>(null), [playing, setPlaying] = useState<string | null>(null);
  const line = () => ({ text: text.trim(), reaction_style: style || null });
  const say = useAct((body: ReturnType<typeof line>) => ok(api.POST("/api/v1/simulations/{session_id}/messages", { ...at, body })), { refresh });
  const four = useAct(() => ok(api.POST("/api/v1/simulations/{session_id}/reactions", { ...at, body: line() })), { onDone: setWays });
  const finish = useAct(() => ok(api.POST("/api/v1/simulations/{session_id}/finish", at)), { refresh });
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [s?.messages.length, sent]);
  const go = async () => { const b = line(); setSent(b.text); setText(""); try { await say.mutateAsync(b); await q.refetch(); } catch { setText(b.text); } finally { setSent(null); } };
  return (
    <Page title="Practice" back="/echo/practice" intro={s?.scenario} actions={s && !s.ended_at && <Button tone="soft" busy={finish.isPending} disabled={!s.messages.length} onClick={() => finish.mutate()}>Finish</Button>}>
      <Loaded query={q}>{(x) => <>
        <p className="sticky top-0 z-10 mb-5 flex items-center gap-2.5 rounded-control bg-turmeric/25 px-4 py-2.5 font-medium backdrop-blur-md"><Bot className="size-5 shrink-0" aria-hidden />{x.label}</p>
        <div className="grid gap-4" role="log" aria-label="Practice conversation">{!x.messages.length && !sent && <p className="text-muted">Start the way you would for real. {x.person_name ? `Your practice partner stands in for ${x.person_name.split(" ")[0]}.` : ""}</p>}
          {x.messages.map((m) => m.role === "USER" ? <p key={m.id} className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-[22px] rounded-br-md bg-primary px-4 py-2.5 text-on-primary">{m.body}</p> : <div key={m.id} className="max-w-[85%]"><p className="mb-0.5 px-3 text-[0.93rem] font-semibold text-muted">Simulated{x.person_name && `, not ${x.person_name.split(" ")[0]}`}</p><p className="w-fit whitespace-pre-wrap rounded-[22px] rounded-bl-md border-2 border-dashed border-turmeric/60 px-4 py-2.5">{m.body}</p>{x.voice_available && !x.ended_at && <Button size="sm" tone="quiet" icon={Volume2} busy={playing === m.id} onClick={async () => { setPlaying(m.id); try { await playBlob(await api.audio(`/api/v1/simulations/${id}/messages/${m.id}/audio`)); } catch (e) { failed(e); } finally { setPlaying(null); } }}>Hear it in an AI voice</Button>}</div>)}
          {sent && <><p className="ml-auto max-w-[85%] rounded-[22px] rounded-br-md bg-primary px-4 py-2.5 text-on-primary opacity-70">{sent}</p><p role="status" className="px-3 text-muted">Thinking of a reply</p></>}<div ref={end} /></div>
        {x.ended_at ? <div className="mt-8 grid gap-5">{x.guidance ? <section aria-label="April's feedback" className="rounded-card bg-tint p-6 text-on-tint"><h2 className="mb-3 text-[1.3rem]">What April noticed</h2><AprilText text={x.guidance} /></section> : <Notice>This practice has ended.</Notice>}<Link href="/echo/practice" className={buttonClass("soft") + " w-fit"}>Practise something else</Link></div>
          : <form className="sticky bottom-20 mt-6 rounded-[26px] bg-surface p-2.5 shadow-lift ring-1 ring-line lg:bottom-4" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void go(); }}><Textarea rows={1} aria-label="What you'd say" placeholder="What would you say?" value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} className="border-0 bg-transparent focus:ring-0" /><div className="flex items-center gap-2"><Select aria-label="How they respond" value={style || x.reaction_style} onChange={(e) => setStyle(e.target.value as ReactionStyle)} className="w-auto border-0 bg-sunken">{["SUPPORTIVE", "QUESTIONING", "CONCERNED", "CHALLENGING"].map((v) => <option key={v} value={v}>{v === "CONCERNED" ? "Worried" : sentence(v)}</option>)}</Select><Button size="sm" tone="quiet" busy={four.isPending} disabled={!text.trim() || say.isPending} onClick={() => four.mutate()}>Four ways it could go</Button><IconButton label="Say it" icon={Send} type="submit" disabled={!text.trim() || say.isPending} className="ml-auto bg-primary text-on-primary hover:bg-primary hover:text-on-primary" /></div></form>}</>}</Loaded>
      <Dialog open={!!ways} onClose={() => setWays(null)} title="Four ways it could go" description={ways?.label}><ul className="grid gap-3">{ways?.reactions.map((r) => <li key={r.style} className="rounded-[18px] bg-sunken p-4"><p className="font-semibold">{r.style === "CONCERNED" ? "Worried" : sentence(r.style)}</p><p>{r.text}</p></li>)}</ul></Dialog>
    </Page>
  );
}
