"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { useSubs, type Sub } from "@/lib/nav";
function useInView(now?: string) {
  const row = useRef<HTMLElement>(null);
  // On a phone the row can be wider than the screen; bring the open one into it.
  useEffect(() => { const box = row.current, on = box?.querySelector<HTMLElement>('[aria-current="page"]'); if (box && on) box.scrollLeft = on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2; }, [now]);
  return row;
}
/** The sections of the place you're in. Nothing on pages inside them, such as one family or one call. */
export function SubNav({ className }: { className?: string }) {
  const { subs, now } = useSubs(), t = useT(), row = useInView(now);
  if (!now) return null;
  return (
    <nav ref={row} aria-label="Sections" className={cn("relative flex gap-6 overflow-x-auto border-b border-line [scrollbar-width:none]", className)}>
      {subs.map(([label, href]) => <Link key={href} href={href} scroll={false} aria-current={href === now ? "page" : undefined} className={cn("-mb-px flex min-h-11 shrink-0 items-center border-b-[3px] font-semibold transition-colors", href === now ? "border-fill text-text" : "border-transparent text-muted hover:text-text")}>{t(label)}</Link>)}
    </nav>
  );
}
export function ViewNav({ className }: { className?: string }) {
  const { views, viewNow } = useSubs(), t = useT(), row = useInView(viewNow);
  if (!viewNow) return null;
  return <nav ref={row} aria-label="Show" className={cn("relative flex gap-1.5 overflow-x-auto [scrollbar-width:none]", className)}>{views.map(([label, href]: Sub) => <Link key={href} href={href} scroll={false} aria-current={href === viewNow ? "page" : undefined} className={cn("flex min-h-10 shrink-0 items-center rounded-control px-3.5 font-semibold transition-colors", href === viewNow ? "bg-tint text-on-tint" : "text-muted hover:bg-sunken hover:text-text")}>{t(label)}</Link>)}</nav>;
}
