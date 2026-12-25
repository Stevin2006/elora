"use client";
import type { Media } from "@elora/shared-types";
import { ChevronLeft, ChevronRight, FileText, X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { IconButton } from "./ui";
export function Gallery({ media, className }: { media: Media[]; className?: string }) {
  const [at, setAt] = useState<number | null>(null);
  const seen = media.filter((m) => m.kind === "IMAGE" || m.kind === "VIDEO"), rest = media.filter((m) => !seen.includes(m));
  const one = seen.length === 1 ? seen[0]! : null, now = at === null ? null : seen[at];
  return (
    <div className={cn("grid gap-2", className)}>
      {seen.length > 0 && <div className={cn("grid gap-1 overflow-hidden rounded-[18px]", seen.length > 1 && "grid-cols-2")}>
        {seen.slice(0, 4).map((m, i) => m.url && m.status === "READY" ? (m.kind === "VIDEO" ? <video key={m.id} src={m.url} poster={m.thumb_url ?? undefined} controls preload="metadata" className="max-h-[70vh] w-full bg-black" />
          : <button key={m.id} type="button" onClick={() => setAt(i)} aria-label={m.description || "Open photo"} className={cn("relative block w-full overflow-hidden bg-sunken", !one && "aspect-square", seen.length === 3 && i === 0 && "col-span-2 aspect-[2/1]")} style={one?.width && one.height ? { aspectRatio: Math.max(0.8, Math.min(1.9, one.width / one.height)) } : undefined}>
              <img src={(one ? m.url : m.thumb_url ?? m.url)!} alt={m.description} loading="lazy" className="size-full object-cover" />
              {i === 3 && seen.length > 4 && <span className="absolute inset-0 grid place-items-center bg-black/50 text-2xl font-semibold text-white">+{seen.length - 4}</span>}</button>)
          : <div key={m.id} role="status" className="skeleton grid aspect-[4/3] place-items-center text-muted">{m.status === "REJECTED" ? "This file couldn't be shown" : "Preparing…"}</div>)}
      </div>}
      {rest.map((m) => m.kind === "AUDIO" ? (m.url && <audio key={m.id} src={m.url} controls preload="metadata" className="w-full min-w-60" />)
        : <a key={m.id} href={m.url ?? undefined} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-control bg-sunken px-4 py-3 font-medium"><FileText className="size-5 shrink-0" aria-hidden /><span className="truncate">{m.file_name || "Document"}</span></a>)}
      <D.Root open={!!now} onOpenChange={(o) => !o && setAt(null)}><D.Portal><D.Overlay className="fixed inset-0 z-50 bg-black/92" />
        <D.Content aria-describedby={undefined} className="fixed inset-0 z-50 grid place-items-center outline-none" onKeyDown={(e) => { if (at === null) return; if (e.key === "ArrowRight") setAt(Math.min(seen.length - 1, at + 1)); if (e.key === "ArrowLeft") setAt(Math.max(0, at - 1)); }}>
          <D.Title className="sr-only">{now?.description || "Photo"}</D.Title>
          {now && (now.kind === "VIDEO" ? <video src={now.url!} controls autoPlay className="max-h-dvh max-w-full" /> : <img src={now.url!} alt={now.description} className="max-h-dvh max-w-full object-contain" />)}
          <D.Close asChild><IconButton label="Close" icon={X} className="absolute right-3 top-3 bg-black/50 text-white hover:bg-black/70 hover:text-white" /></D.Close>
          {at !== null && at > 0 && <IconButton label="Previous" icon={ChevronLeft} onClick={() => setAt(at - 1)} className="absolute left-3 bg-black/50 text-white hover:bg-black/70 hover:text-white" />}
          {at !== null && at < seen.length - 1 && <IconButton label="Next" icon={ChevronRight} onClick={() => setAt(at + 1)} className="absolute right-3 bg-black/50 text-white hover:bg-black/70 hover:text-white" />}
        </D.Content></D.Portal></D.Root>
    </div>
  );
}
