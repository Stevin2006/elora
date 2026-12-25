"use client";
import type { Briefing } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { Volume2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api, failed, ok, useAprilStatus } from "@/lib/data";
import { ago, sentence } from "@/lib/format";
import { playBlob } from "@/lib/audio";
import { Kolam } from "./kolam";
import { Button, Loaded, Skeleton } from "./ui";

export const useBriefing = (person?: string | null) => useQuery({
  queryKey: ["briefing", person], enabled: !!person, staleTime: 60_000,
  queryFn: () => ok(api.GET("/api/v1/april/briefing/{person_id}", { params: { path: { person_id: person! } } })),
});
export function BriefingList({ b, compact }: { b: Briefing; compact?: boolean }) {
  if (!b.enabled) return <p className="text-muted">You turned briefings off for {b.person_name}.</p>;
  if (!b.items.length) return <p className="text-muted">Nothing in particular to follow up. Just say hello.</p>;
  return (
    <ul className="grid gap-1">
      {b.items.slice(0, compact ? 3 : 5).map((i, n) => (
        <li key={i.source_id + i.kind} className="rise" style={{ "--i": n } as React.CSSProperties}>
          <Link href={i.link} className="grid grid-cols-[auto_1fr] items-start gap-3 rounded-control px-2 py-2 hover:bg-sunken">
            <span aria-hidden className="mt-2 size-2 rounded-full bg-turmeric" />
            <span><span className="block leading-snug">{i.text}</span>
              {!compact && <span className="text-[0.92rem] text-muted">{i.kind === "EVENT" || i.kind === "BIRTHDAY" ? "Coming up" : `${sentence(i.kind)}${i.when ? ` · ${ago(i.when)}` : ""}`}{i.inferred && " · April noted this from a call"}</span>}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
/** What might be worth asking about. Private to the caller, and never in the way of calling. */
export function BriefingCard({ person }: { person: string }) {
  const q = useBriefing(person), voice = useAprilStatus().data?.voice;
  const [busy, setBusy] = useState(false);
  return (
    <section aria-label="Before you call" className="rounded-card bg-tint/55 p-4">
      <header className="mb-2 flex items-center gap-2.5 px-2"><Kolam size={24} weight={7} state={q.isLoading ? "thinking" : "idle"} />
        <h3 className="flex-1 text-[1.1rem]">Before you call</h3>
        {voice && q.data?.items.length ? <Button size="sm" tone="quiet" icon={Volume2} busy={busy} onClick={async () => { setBusy(true); try { await playBlob(await api.audio(`/api/v1/april/briefing/${person}/speak`)); } catch (e) { failed(e); } finally { setBusy(false); } }}>Listen</Button> : null}
      </header>
      <Loaded query={q} loading={<div className="grid gap-2 px-2"><Skeleton className="h-6" /><Skeleton className="h-6 w-3/4" /></div>}>{(b) => <BriefingList b={b} />}</Loaded>
      <p className="mt-2 px-2 text-[0.92rem] text-muted">Only you can see this.</p>
    </section>
  );
}
