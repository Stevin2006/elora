"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { useSubs } from "@/lib/nav";
/** The sub-sections of the place you're in. Nothing on pages inside them, such as one family or one call. */
export function SubNav({ className }: { className?: string }) {
  const { subs, now } = useSubs(), row = useRef<HTMLElement>(null);
  // On a phone the row can be wider than the screen; bring the open one into it.
  useEffect(() => { const box = row.current, on = box?.querySelector<HTMLElement>('[aria-current="page"]'); if (box && on) box.scrollLeft = on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2; }, [now]);
  if (!now) return null;
  return (
    <nav ref={row} aria-label="Sections" className={cn("relative flex gap-6 overflow-x-auto border-b border-line [scrollbar-width:none]", className)}>
      {subs.map(([label, href]) => <Link key={href} href={href} scroll={false} aria-current={href === now ? "page" : undefined} className={cn("-mb-px flex min-h-11 shrink-0 items-center border-b-[3px] font-semibold transition-colors", href === now ? "border-fill text-text" : "border-transparent text-muted hover:text-text")}>{label}</Link>)}
    </nav>
  );
}
