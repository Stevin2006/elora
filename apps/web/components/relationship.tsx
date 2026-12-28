"use client";
import { connection, LINK } from "@elora/core";
import type { Relationship } from "@elora/shared-types";
import { BadgeCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { Marigold } from "./marks";
import { Avatar } from "./ui";
/** How two people connect, drawn as the small piece of family tree between them, so the label can be checked rather than trusted. */
export function RelationshipPath({ r }: { r: Relationship }) {
  const t = useT(), box = useRef<HTMLDivElement>(null), [room, setRoom] = useState(0), tree = connection(r.path, room || undefined);
  useEffect(() => { const seen = new ResizeObserver(([e]) => setRoom(Math.floor(e!.contentRect.width))); if (box.current) seen.observe(box.current); return () => seen.disconnect(); }, []);
  return (
    <div ref={box} className="min-w-0"><p className="text-[1.15rem] leading-snug [overflow-wrap:anywhere]">{r.explanation}{r.native_label && <span className="text-muted"> · {r.native_label}</span>}</p>
      <div className="mt-4 overflow-x-auto pb-1"><ol className="relative" style={{ width: tree.width, height: tree.height }}>
        <li aria-hidden className="absolute inset-0"><svg width={tree.width} height={tree.height} fill="none">{tree.lines.map((l, i) => <path key={i} d={l.d} strokeWidth={l.couple ? 3 : 2.5} strokeLinejoin="round" className={l.couple ? "stroke-turmeric" : "stroke-fill"} />)}</svg>
          {tree.lines.map((l, i) => l.couple && <span key={i} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: l.couple.x, top: l.couple.y }}><Marigold size={16} /></span>)}</li>
        {r.path.map((s, i) => { const at = tree.at[i]!; return <li key={s.person.id} className="absolute" style={{ left: at.x - tree.column / 2, top: at.y - LINK.face / 2, width: tree.column }}>
          <Link href={i ? `/people/${s.person.id}` : "/profile"} className="grid justify-items-center gap-1 rounded-control text-center"><span className="rounded-full bg-surface ring-3 ring-surface"><Avatar id={s.person.id} name={s.person.name} url={s.person.avatar_url} size={LINK.face} faded={s.person.is_deceased} /></span><span className="w-full truncate px-1 text-[0.95rem] font-medium leading-tight">{i === 0 ? t("You") : s.person.name.split(" ")[0]}</span>{s.step && <span className="text-[0.88rem] leading-none text-muted">{s.step}</span>}</Link></li>; })}
      </ol></div>
      {r.verified && <p className="mt-1 flex items-center gap-1.5 text-[0.95rem] text-muted"><BadgeCheck className="size-4 text-success" aria-hidden />Every step confirmed by family</p>}</div>
  );
}
