"use client";
import type { Source } from "@elora/shared-types";
import Link from "next/link";
import type { ReactNode } from "react";
/** April's replies: paragraphs, simple lists, bold, and [S1] marks that open the source. No raw HTML is ever rendered. */
export function AprilText({ text, sources = [] }: { text: string; sources?: Source[] }) {
  const inline = (line: string): ReactNode[] => line.split(/(\[S\d+(?:,\s*S\d+)*\]|\*\*[^*]+\*\*)/g).map((part, i) => {
    if (/^\*\*/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (/^\[S\d/.test(part)) return <span key={i}>{(part.match(/S\d+/g) ?? []).map((ref) => { const s = sources.find((x) => x.ref === ref); return s && <Link key={ref} href={s.link} aria-label={`Source ${ref.slice(1)}: ${s.author || s.title}`} className="mx-0.5 inline-grid h-5 min-w-5 -translate-y-0.5 place-items-center rounded-full bg-primary px-1 text-[0.75rem] font-bold leading-none text-on-primary">{ref.slice(1)}</Link>; })}</span>;
    return part;
  });
  return <div className="grid gap-2.5">{text.trim().split(/\n{2,}/).map((block, i) => { const lines = block.split("\n"), list = lines.every((l) => /^\s*[-•*]\s+/.test(l)); return list ? <ul key={i} className="grid list-disc gap-1.5 pl-5 marker:text-turmeric">{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*[-•*]\s+/, ""))}</li>)}</ul> : <p key={i} className="whitespace-pre-wrap break-words">{inline(block.replace(/^\s*[*•]\s+/gm, "- "))}</p>; })}</div>;
}
