"use client";
import { useView } from "@/lib/nav";
import type { Call, components } from "@elora/shared-types";
import { useInfiniteQuery } from "@tanstack/react-query";
import { FileText, PhoneIncoming, PhoneMissed, PhoneOutgoing, Video } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CallSheet } from "@/components/call";
import { Avatar, Button, Empty, IconButton, Loaded, Page, Tabs } from "@/components/ui";
import { Phone } from "lucide-react";
import { api, ok, useMe } from "@/lib/data";
import { ago, duration } from "@/lib/format";
type CallPage = components["schemas"]["CallPage"];
export default function CallsPage() {
  const me = useMe().data!, tab = useView(), [again, setAgain] = useState<Call | null>(null);
  const q = useInfiniteQuery({ queryKey: ["calls", tab], initialPageParam: "", getNextPageParam: (p: CallPage) => p.next_cursor ?? undefined, queryFn: ({ pageParam }): Promise<CallPage> => ok(api.GET("/api/v1/calls", { params: { query: { missed: tab === "missed", kind: tab === "audio" ? "AUDIO" : tab === "video" ? "VIDEO" : undefined, cursor: pageParam || undefined } } })) });
  const other = again?.participants.length === 2 ? again.participants.find((p) => p.user.id !== me.id)?.user : undefined;
  return (
    <Page title="Calls">
      <div><Loaded query={{ ...q, data: q.data?.pages.flatMap((p) => p.items) }}>{(list) => list.length ? <ul className="grid gap-0.5">{list.map((c) => { const mine = c.initiated_by === me.id, missed = !c.answered_at, Icon = missed ? PhoneMissed : mine ? PhoneOutgoing : PhoneIncoming, o = c.participants.find((p) => p.user.id !== me.id)?.user; return <li key={c.id} className="flex items-center gap-1 rounded-control hover:bg-sunken"><Link href={`/calls/${c.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-2.5"><Avatar id={o?.id ?? c.id} name={o?.name ?? c.title} url={o?.avatar_url} size={48} /><span className="min-w-0"><span className="block truncate font-semibold">{c.title}</span><span className="flex items-center gap-1.5 text-muted"><Icon className={`size-4 ${missed && !mine ? "text-error" : ""}`} aria-hidden />{missed ? (mine ? "No answer" : "Missed") : c.duration_seconds != null ? duration(c.duration_seconds) : "In progress"} · {ago(c.started_at)}{c.kind === "VIDEO" && <Video className="size-4" aria-label="Video call" />}{c.has_transcript && <FileText className="size-4" aria-label="Has a transcript" />}</span></span></Link><IconButton label={`Call ${c.title}`} icon={Phone} onClick={() => setAgain(c)} /></li>; })}</ul> : <Empty title={tab === "missed" ? "No missed calls" : tab === "audio" ? "No voice calls yet" : tab === "video" ? "No video calls yet" : "No calls yet"} action={tab !== "missed" && <Link href="/tree" className="font-semibold text-primary">Find someone to call</Link>}>{tab === "missed" ? "You've picked up every time." : "Open anyone's profile or chat and press Call."}</Empty>}</Loaded>
        {q.hasNextPage && <Button tone="soft" className="mx-auto mt-4 flex" busy={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>Show earlier calls</Button>}</div>
      {again && <CallSheet open onClose={() => setAgain(null)} conversationId={again.conversation_id} title={again.title} user={other ? { id: other.id, name: other.name, person_id: other.person_id } : undefined} />}
    </Page>
  );
}
