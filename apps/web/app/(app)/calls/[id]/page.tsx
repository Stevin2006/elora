"use client";
import { useQuery } from "@tanstack/react-query";
import { MessageCircle, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Confirm } from "@/components/post";
import { Avatar, Button, buttonClass, Loaded, Notice, Page } from "@/components/ui";
import { api, ok, useAct, useMe } from "@/lib/data";
import { clock, dayLabel, duration, sentence } from "@/lib/format";
export default function CallPage() {
  const { id } = useParams<{ id: string }>(), me = useMe().data!, at = { params: { path: { call_id: id } } }, [asking, setAsking] = useState(false);
  const q = useQuery({ queryKey: ["call", id], queryFn: () => ok(api.GET("/api/v1/calls/{call_id}", at)) });
  const words = useQuery({ queryKey: ["call", id, "transcript"], enabled: !!q.data?.has_transcript, queryFn: () => ok(api.GET("/api/v1/calls/{call_id}/transcript", at)) });
  const wipe = useAct(() => ok(api.DELETE("/api/v1/calls/{call_id}/recording", at)), { refresh: [["call", id], ["calls"], ["memories"]], done: "Recording and transcript deleted", onDone: () => setAsking(false) });
  const other = q.data?.participants.find((p) => p.user.id !== me.id)?.user;
  return (
    <Page title={q.data ? q.data.title : "Call"} back="/calls" intro={q.data && `${q.data.kind === "VIDEO" ? "Video" : "Voice"} call, ${dayLabel(q.data.started_at)} at ${clock(q.data.started_at)}${q.data.duration_seconds != null ? `. ${duration(q.data.duration_seconds)} long` : ""}`} actions={q.data && <Link href={`/messages/${q.data.conversation_id}`} className={buttonClass("soft")}><MessageCircle className="size-5" aria-hidden /><span className="max-sm:sr-only">Chat</span></Link>}>
      <Loaded query={q}>{(c) => <div className="grid gap-8">
        <section aria-label="Who was there"><ul className="flex flex-wrap gap-x-6 gap-y-3">{c.participants.map((p) => <li key={p.user.id} className="flex items-center gap-3"><Avatar id={p.user.id} name={p.user.name} url={p.user.avatar_url} /><span><span className="block font-semibold">{p.user.id === me.id ? "You" : p.user.name}</span><span className="text-[0.95rem] text-muted">{p.status === "JOINED" || p.status === "LEFT" ? "Joined" : sentence(p.status)}</span></span></li>)}</ul></section>
        {c.has_transcript ? <section aria-label="Transcript"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-[1.3rem]">What was said</h2><Button tone="danger" size="sm" icon={Trash2} onClick={() => setAsking(true)}>Delete recording</Button></div>
          <Loaded query={words}>{(t) => <><Notice>{t.source === "DEMO_FIXTURE" ? "This is a fictional transcript that came with the demo data. No one was recorded." : "Everyone on this call agreed to this. It was written by a computer, so some words may be wrong."}</Notice><ol className="mt-4 grid gap-4">{t.segments.map((s, i) => <li key={i} className="grid grid-cols-[3.2rem_1fr] gap-2"><span className="pt-0.5 text-[0.92rem] tabular-nums text-muted">{duration(s.start_ms / 1000)}</span><p><span className="font-semibold">{s.speaker?.id === me.id ? "You" : s.speaker?.name ?? "Someone"}</span><br />{s.text}</p></li>)}</ol></>}</Loaded></section>
          : c.answered_at && <p className="text-muted">This call wasn't transcribed. That only happens when everyone on the call agrees.</p>}
        {other?.person_id && <Link href={`/people/${other.person_id}`} className="font-semibold text-primary">See {other.name.split(" ")[0]}'s profile</Link>}</div>}</Loaded>
      <Confirm open={asking} onClose={() => setAsking(false)} title="Delete this recording?" text="The audio, the transcript and anything April remembered from it are removed for everyone. This can't be undone." action="Delete recording" busy={wipe.isPending} onYes={() => wipe.mutate()} />
    </Page>
  );
}
