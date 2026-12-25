"use client";
import type { Source } from "@elora/shared-types";
import { BookOpen, CalendarDays, ChevronDown, MessageCircle, Newspaper, Phone, Sparkle } from "lucide-react";
import Link from "next/link";
import { ago, sentence } from "@/lib/format";
const ICON = { POST: Newspaper, COMMENT: Newspaper, MESSAGE: MessageCircle, STORY: BookOpen, EVENT: CalendarDays, TRANSCRIPT: Phone, MEMORY: Sparkle } as Record<string, typeof Newspaper>;
/** What April looked at. Every claim can be opened and checked. */
export function SourceList({ sources }: { sources: Source[] }) {
  if (!sources.length) return null;
  return (
    <details className="group/s mt-2"><summary className="flex min-h-9 w-fit cursor-pointer list-none items-center gap-1.5 text-[0.97rem] font-semibold">{sources.length === 1 ? "1 source" : `${sources.length} sources`}<ChevronDown className="size-4 transition-transform group-open/s:rotate-180" aria-hidden /></summary>
      <ul className="mt-1 grid gap-1.5">{sources.map((s) => { const Icon = ICON[s.type] ?? Newspaper; return <li key={s.ref}><Link href={s.link} className="flex gap-3 rounded-control bg-surface p-3 text-text ring-1 ring-line hover:ring-turmeric"><Icon className="mt-1 size-4.5 shrink-0 text-primary" aria-hidden /><span className="min-w-0"><span className="block font-semibold leading-snug">{s.author || s.title}<span className="font-normal text-muted"> · {sentence(s.type)}{s.when ? ` · ${ago(s.when)}` : ""}</span></span><span className="line-clamp-3 text-[0.98rem]">{s.excerpt}</span>{s.inferred && <span className="text-[0.92rem] text-muted">April worked this out from a call, so it may be wrong.</span>}</span></Link></li>; })}</ul>
    </details>
  );
}
