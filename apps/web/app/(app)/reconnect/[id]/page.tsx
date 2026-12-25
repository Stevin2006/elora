"use client";
import { useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AprilText } from "@/components/april-text";
import { Kolam } from "@/components/kolam";
import { Avatar, Button, Loaded, Notice, Page, Textarea } from "@/components/ui";
import { api, ok, useAct, useMe } from "@/lib/data";
export default function MediationPage() {
  const { id } = useParams<{ id: string }>(), me = useMe().data!, router = useRouter(), at = { params: { path: { session_id: id } } }, refresh = [["mediation"]], [text, setText] = useState(""), end = useRef<HTMLDivElement>(null);
  const q = useQuery({ queryKey: ["mediation", id], queryFn: () => ok(api.GET("/api/v1/mediation/sessions/{session_id}", at)) });
  const answer = useAct((a: "accept" | "decline") => ok(api.POST("/api/v1/mediation/sessions/{session_id}/respond", { params: { ...at.params, query: { answer: a } } })), { refresh, onDone: (_, a) => { if (a === "decline") router.replace("/reconnect"); } });
  const say = useAct(() => ok(api.POST("/api/v1/mediation/sessions/{session_id}/statements", { ...at, body: { text: text.trim() } })), { refresh, onDone: () => setText("") });
  const stop = useAct(() => ok(api.POST("/api/v1/mediation/sessions/{session_id}/end", at)), { refresh });
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [q.data?.messages.length]);
  return (
    <Page title="Talking together" back="/reconnect" actions={q.data && ["ACTIVE", "INVITED"].includes(q.data.status) && !(q.data.status === "INVITED" && q.data.partner.id === me.id) && <Button tone="soft" busy={stop.isPending} onClick={() => stop.mutate(undefined)}>{q.data.status === "INVITED" ? "Take it back" : "End here"}</Button>}>
      <Loaded query={q}>{(s) => { const mine = s.initiator.id === me.id, o = mine ? s.partner : s.initiator, first = o.name.split(" ")[0]; return <div className="grid gap-6">
        <div className="flex items-center gap-4 rounded-card bg-tint p-5 text-on-tint"><Avatar id={o.id} name={o.name} url={o.avatar_url} size={52} /><div><p className="font-semibold">You and {o.name}</p><p>{s.topic}</p></div></div>
        {s.status === "INVITED" && (mine ? <Notice>{first} hasn't answered yet. They can say no, and that's alright.</Notice> : <section className="grid gap-4"><h2 className="text-[1.4rem]">{first} would like to talk this through</h2><p>You'd take turns writing here, with April keeping it fair. You both see everything. You can stop at any moment, and you can say no without giving a reason.</p><div className="flex gap-3"><Button busy={answer.isPending} onClick={() => answer.mutate("accept")}>I'm willing to talk</Button><Button tone="soft" disabled={answer.isPending} onClick={() => answer.mutate("decline")}>Not now</Button></div></section>)}
        <div className="grid gap-5" role="log" aria-label="Shared conversation">{s.messages.map((m) => m.author ? <div key={m.id} className={`flex gap-3 ${m.author.id === me.id ? "flex-row-reverse" : ""}`}><Avatar id={m.author.id} name={m.author.name} url={m.author.avatar_url} size={38} /><p className={`max-w-[80%] whitespace-pre-wrap rounded-[22px] px-4 py-2.5 ${m.author.id === me.id ? "bg-primary text-on-primary" : "bg-sunken"}`}>{m.body}</p></div> : <section key={m.id} aria-label="April" className="rounded-card border-l-4 border-turmeric bg-surface p-5 ring-1 ring-line"><p className="mb-2 flex items-center gap-2 font-semibold"><Kolam size={24} weight={7} />April</p><AprilText text={m.body} /></section>)}<div ref={end} /></div>
        {s.status === "ACTIVE" && (s.my_turn ? <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); say.mutate(undefined); }}><label htmlFor="mine" className="font-semibold">Your turn. What was it like for you?</label><Textarea id="mine" rows={4} value={text} maxLength={3000} onChange={(e) => setText(e.target.value)} placeholder="Try starting with: I felt…" /><Button type="submit" busy={say.isPending} disabled={!text.trim()} className="w-fit">Share with {first}</Button></form> : <p role="status" className="text-center text-muted">It's {first}'s turn. We'll let you know when they've written.</p>)}
        {s.status === "ENDED" && (s.summary ? <section aria-label="What you agreed" className="rounded-card bg-tint p-6 text-on-tint"><h2 className="mb-2 text-[1.25rem]">What you both agreed</h2><AprilText text={s.summary} /></section> : <Notice>This conversation has ended.</Notice>)}
        {s.status === "DECLINED" && <Notice>{mine ? `${first} would rather not talk right now. Give it some time.` : "You said not now."}</Notice>}</div>; }}</Loaded>
    </Page>
  );
}
