"use client";
import { StoryGrid } from "@/components/story-grid";
import { useView } from "@/lib/nav";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Lock, Mic, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar, buttonClass, Empty, Input, Loaded, Page, Select, Skeleton } from "@/components/ui";
import type { Story, StoryCategory } from "@elora/shared-types";
import { api, ok, useFamilies } from "@/lib/data";
import { duration, sentence } from "@/lib/format";
import { useT } from "@/lib/i18n";
const CATEGORIES: StoryCategory[] = ["CHILDHOOD", "FAMILY_HISTORY", "CULTURAL_TRADITION", "LIFE_LESSON", "HISTORICAL_EVENT", "PERSONAL_EXPERIENCE", "FAMILY_RECIPE", "FOLKLORE"];
export default function HeritagePage() {
  const t = useT(), families = useFamilies().data ?? [], [text, setText] = useState(""), [q, setQ] = useState(""), [category, setC] = useState<StoryCategory | "">(""), [family_id, setF] = useState(""), timeline = useView() === "timeline", order = timeline ? "timeline" as const : "recent" as const;
  useEffect(() => { const x = setTimeout(() => setQ(text.trim()), 250); return () => clearTimeout(x); }, [text]);
  const list = useQuery({ queryKey: ["stories", q, category, family_id, order], placeholderData: keepPreviousData, queryFn: () => ok(api.GET("/api/v1/stories", { params: { query: { q: q || undefined, category: category || undefined, family_id: family_id || undefined, order } } })) });
  return (
    <Page title={t(timeline ? "Timeline" : "Stories")} intro="Your family's heritage, in the words of the people who lived it. Record one, and it stays with the family." actions={<Link href="/heritage/new" className={buttonClass()}><Mic className="size-5" aria-hidden /><span className="max-sm:sr-only">Add a story</span></Link>}>
      <div className="mb-6 flex flex-wrap gap-2.5"><div className="relative min-w-52 flex-1 max-sm:w-full max-sm:flex-none"><Search className="absolute left-4 top-1/2 size-4.5 -translate-y-1/2 text-muted" aria-hidden /><Input type="search" aria-label="Search stories" placeholder="Search stories" value={text} onChange={(e) => setText(e.target.value)} className="pl-11" /></div>
        <Select aria-label="Kind of story" value={category} onChange={(e) => setC(e.target.value as StoryCategory | "")} className="w-auto max-sm:min-w-36 max-sm:flex-1"><option value="">Every kind</option>{CATEGORIES.map((c) => <option key={c} value={c}>{sentence(c)}</option>)}</Select>{families.length > 1 && <Select aria-label="Family" value={family_id} onChange={(e) => setF(e.target.value)} className="w-auto max-sm:min-w-36 max-sm:flex-1"><option value="">{t("All families")}</option>{families.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select>}</div>
      <Loaded query={list} loading={<div className="grid gap-5 sm:grid-cols-2"><Skeleton className="h-64 rounded-card" /><Skeleton className="h-64 rounded-card" /></div>}>{(l) => !l.length ? (q || category ? <Empty title="No stories match">Try another word or kind.</Empty> : <Empty title="Every family has one story everyone knows" action={<Link href="/heritage/new" className={buttonClass()}>Record the first one</Link>}>Start with that. Ask an elder one question and press record.</Empty>) : timeline ? <Timeline stories={l} /> : <StoryGrid stories={l} />}</Loaded>
    </Page>
  );
}
/** Stories by the decade they happened in, not the day someone wrote them down. */
function Timeline({ stories }: { stories: Story[] }) {
  const decades = new Map<string, Story[]>();
  for (const s of stories) { const k = s.era_year ? `${Math.floor(s.era_year / 10) * 10}s` : "No year yet"; decades.set(k, [...(decades.get(k) ?? []), s]); }
  return <ol className="grid gap-9">{[...decades].map(([k, l]) => <li key={k} className="grid gap-4 sm:grid-cols-[7rem_minmax(0,1fr)]"><h2 className="text-[1.5rem] sm:text-right">{k}</h2><ul className="grid content-start gap-3 border-l-2 border-line pl-5">{l.map((s) => <li key={s.id}><Link href={`/heritage/${s.id}`} className="block rounded-control p-3 hover:bg-sunken"><span className="text-[0.95rem] text-muted">{s.era_year ? `Around ${s.era_year}` : sentence(s.category)}{s.narrator && `, told by ${s.narrator.name}`}</span><span className="display block text-[1.25rem]">{s.title}</span><span className="line-clamp-2 text-muted">{s.summary ?? s.text}</span></Link></li>)}</ul></li>)}</ol>;
}
