"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Lock, Mic, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar, buttonClass, Empty, Input, Loaded, Page, Select, Skeleton } from "@/components/ui";
import type { StoryCategory } from "@elora/shared-types";
import { api, ok, useFamilies } from "@/lib/data";
import { duration, sentence } from "@/lib/format";
import { useT } from "@/lib/i18n";
const CATEGORIES: StoryCategory[] = ["CHILDHOOD", "FAMILY_HISTORY", "CULTURAL_TRADITION", "LIFE_LESSON", "HISTORICAL_EVENT", "PERSONAL_EXPERIENCE", "FAMILY_RECIPE", "FOLKLORE"];
export default function HeritagePage() {
  const t = useT(), families = useFamilies().data ?? [], [text, setText] = useState(""), [q, setQ] = useState(""), [category, setC] = useState<StoryCategory | "">(""), [family_id, setF] = useState(""), [order, setO] = useState<"recent" | "timeline">("recent");
  useEffect(() => { const x = setTimeout(() => setQ(text.trim()), 250); return () => clearTimeout(x); }, [text]);
  const list = useQuery({ queryKey: ["stories", q, category, family_id, order], placeholderData: keepPreviousData, queryFn: () => ok(api.GET("/api/v1/stories", { params: { query: { q: q || undefined, category: category || undefined, family_id: family_id || undefined, order } } })) });
  return (
    <Page title={t("Heritage")} wide intro="Stories in the words of the people who lived them. Record one, and it stays with the family." actions={<Link href="/heritage/new" className={buttonClass()}><Mic className="size-5" aria-hidden /><span className="max-sm:sr-only">Add a story</span></Link>}>
      <div className="mb-6 flex flex-wrap gap-2.5"><div className="relative min-w-52 flex-1 max-sm:w-full max-sm:flex-none"><Search className="absolute left-4 top-1/2 size-4.5 -translate-y-1/2 text-muted" aria-hidden /><Input type="search" aria-label="Search stories" placeholder="Search stories" value={text} onChange={(e) => setText(e.target.value)} className="pl-11" /></div>
        <Select aria-label="Kind of story" value={category} onChange={(e) => setC(e.target.value as StoryCategory | "")} className="w-auto max-sm:min-w-0 max-sm:flex-1"><option value="">Every kind</option>{CATEGORIES.map((c) => <option key={c} value={c}>{sentence(c)}</option>)}</Select>{families.length > 1 && <Select aria-label="Family" value={family_id} onChange={(e) => setF(e.target.value)} className="w-auto max-sm:min-w-0 max-sm:flex-1"><option value="">{t("All families")}</option>{families.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select>}
        <Select aria-label="Order" value={order} onChange={(e) => setO(e.target.value as "recent" | "timeline")} className="w-auto max-sm:min-w-0 max-sm:flex-1"><option value="recent">Newest first</option><option value="timeline">Oldest times first</option></Select></div>
      <Loaded query={list} loading={<div className="grid gap-5 sm:grid-cols-2"><Skeleton className="h-64 rounded-card" /><Skeleton className="h-64 rounded-card" /></div>}>{(l) => l.length ? <ul className="grid gap-5 sm:grid-cols-2">{l.map((s, i) => <li key={s.id} className="rise" style={{ "--i": i } as React.CSSProperties}><Link href={`/heritage/${s.id}`} className="card group flex h-full flex-col overflow-hidden transition-shadow hover:shadow-lift">{s.photos[0]?.url && <img src={s.photos[0].thumb_url ?? s.photos[0].url} alt="" className="aspect-[2/1] w-full object-cover" />}
        <span className="flex flex-1 flex-col p-5"><span className="text-[0.95rem] text-muted">{sentence(s.category)}{s.era_year && `, around ${s.era_year}`}</span><span className="display mt-1 text-[1.35rem] group-hover:text-primary">{s.title}</span><span className="mt-2 line-clamp-3 text-muted">{s.summary ?? s.text}</span><span className="mt-auto flex items-center gap-2.5 pt-4 font-medium">{s.narrator && <><Avatar id={s.narrator.id} name={s.narrator.name} url={s.narrator.avatar_url} size={32} />{s.narrator.name}</>}<span className="ml-auto flex items-center gap-2 text-muted">{s.visibility === "PRIVATE" && <Lock className="size-4" aria-label="Only you" />}{s.recording && <><Mic className="size-4" aria-label="Recorded" />{s.recording.duration_ms ? duration(s.recording.duration_ms / 1000) : ""}</>}</span></span></span></Link></li>)}</ul>
        : q || category ? <Empty title="No stories match">Try another word or kind.</Empty> : <Empty title="Every family has one story everyone knows" action={<Link href="/heritage/new" className={buttonClass()}>Record the first one</Link>}>Start with that. Ask an elder one question and press record.</Empty>}</Loaded>
    </Page>
  );
}
