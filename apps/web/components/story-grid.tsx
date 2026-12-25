"use client";
import type { Story } from "@elora/shared-types";
import { Lock, Mic } from "lucide-react";
import Link from "next/link";
import { duration, sentence } from "@/lib/format";
import { Marigold } from "./marks";
import { Avatar } from "./ui";
export function StoryGrid({ stories: l }: { stories: Story[] }) {
  return (
    <ul className="grid gap-x-7 gap-y-10 sm:grid-cols-2">{l.map((s, i) => <li key={s.id} className="rise" style={{ "--i": i } as React.CSSProperties}><Link href={`/heritage/${s.id}`} className="group flex h-full flex-col [&>:first-child]:overflow-hidden [&>:first-child]:rounded-card">{s.photos[0]?.url ? <img src={s.photos[0].thumb_url ?? s.photos[0].url} alt="" className="aspect-[2/1] w-full object-cover" /> : <Cover s={s} />}
        <span className="flex flex-1 flex-col pt-4"><span className="text-[0.95rem] text-muted">{sentence(s.category)}{s.era_year && `, around ${s.era_year}`}</span><span className="display mt-1 text-[1.35rem] group-hover:text-primary">{s.title}</span><span className="mt-2 line-clamp-3 text-muted">{s.summary ?? s.text}</span><span className="mt-auto flex items-center gap-2.5 pt-4 font-medium">{s.narrator && <><Avatar id={s.narrator.id} name={s.narrator.name} url={s.narrator.avatar_url} size={32} />{s.narrator.name}</>}<span className="ml-auto flex items-center gap-2 text-muted">{s.visibility === "PRIVATE" && <Lock className="size-4" aria-label="Only you" />}{s.recording && <><Mic className="size-4" aria-label="Recorded" />{s.recording.duration_ms ? duration(s.recording.duration_ms / 1000) : ""}</>}</span></span></span></Link></li>)}</ul>
  );
}
/** A story without a photo still has someone telling it. */
const Cover = ({ s }: { s: Story }) => (
  <span aria-hidden className="relative grid aspect-[2/1] w-full place-items-center bg-tint">
    <span className="absolute inset-x-0 top-0 flex justify-between px-3">{Array.from({ length: 9 }, (_, i) => <span key={i} className="grid justify-items-center" style={{ marginTop: -4 }}><span className="w-px bg-turmeric" style={{ height: 10 + 18 * Math.sin((i / 8) * Math.PI) }} /><Marigold size={i % 2 ? 11 : 15} /></span>)}</span>
    {s.narrator && <Avatar id={s.narrator.id} name={s.narrator.name} url={s.narrator.avatar_url} size={104} className="mt-6" />}
  </span>
);
