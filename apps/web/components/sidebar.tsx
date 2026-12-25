"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { useConversations } from "@/lib/data";
import { useT } from "@/lib/i18n";
import { placeOf, SECTIONS, SETTINGS, type Place } from "@/lib/nav";
import { Heart, Sparkle } from "./marks";
import { Avatar } from "./ui";

/** Every row shares three columns, so marks, names and counts each sit on one line from top to bottom. */
const ROW = "grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-control px-2 transition-colors", SLOT = "grid w-7 place-items-center";
type Me = { id: string; display_name: string; avatar_url: string | null };
/** The whole of Elora down the left side of a computer screen. Phones have the dock instead. */
export function Sidebar({ path, me }: { path: string; me: Me }) {
  const t = useT(), here = placeOf(path)?.href, list = useRef<HTMLElement>(null);
  const unread = useConversations().data?.reduce((n, c) => n + (c.muted ? 0 : c.unread), 0) ?? 0;
  useEffect(() => { list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" }); }, [here]);
  const face = (on: boolean) => (on ? "bg-tint font-semibold text-on-tint" : "text-muted hover:bg-sunken hover:text-text");
  const row = (p: Place, className?: string) => {
    const on = here === p.href, Icon = p.icon!, n = p.href === "/messages" ? unread : 0;
    return (
      <Link key={p.href} href={p.href} title={p.hint} aria-label={n ? `${t(p.label)}, ${n} unread` : undefined} aria-current={on ? "page" : undefined} className={cn(ROW, "min-h-10 font-medium short:min-h-8", face(on), className)}>
        <span className={SLOT}><Icon className="size-5" aria-hidden /></span><span className="min-w-0 truncate">{t(p.label)}</span>
        {n > 0 && <span aria-hidden className="grid h-6 min-w-6 place-items-center rounded-full bg-fill px-1.5 text-[0.85rem] font-bold leading-none text-on-primary">{n > 99 ? "99+" : n}</span>}
      </Link>
    );
  };
  const april = (p: Place) => {
    const on = here === p.href;
    return (
      <Link key={p.href} href={p.href} title={p.hint} aria-current={on ? "page" : undefined} className={cn(ROW, "min-h-11 text-[1.1rem] font-bold", on ? "bg-fill text-on-primary" : "bg-sunken text-text hover:bg-tint hover:text-on-tint")}>
        <span className={cn(SLOT, "h-7 rounded-full", on ? "bg-white/20" : "bg-fill")}><Sparkle size={18} className="text-on-primary" /></span><span className="truncate">{t(p.label)}</span></Link>
    );
  };
  return (
    <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-surface lg:flex">
      <Link href="/" aria-label="Elora home" className="mx-3 grid h-[var(--top)] shrink-0 grid-cols-[1.75rem_minmax(0,1fr)] items-center gap-3 px-2"><span className={SLOT}><Heart size={30} className="max-w-none" /></span><span className="display text-[1.45rem]">Elora</span></Link>
      <nav ref={list} aria-label="Main" className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-3 [scrollbar-width:none]">
        {SECTIONS.map((s) => {
          const id = `nav-${s.title.replace(" ", "-")}`;
          return (
            <section key={s.title} aria-labelledby={id} className="pt-4 first:pt-1 short:pt-1.5">
              <h2 id={id} className="px-3 pb-1 text-[0.85rem] font-semibold text-muted">{s.title}</h2>
              <div className="grid gap-0.5 short:gap-0">{s.places.map((p) => (p.icon ? row(p) : april(p)))}</div>
            </section>
          );
        })}
      </nav>
      <div className="grid shrink-0 gap-0.5 border-t border-line p-3 short:grid-cols-[minmax(0,1fr)_2.5rem] short:py-1.5">
        {row(SETTINGS, "short:order-last short:min-h-11 short:grid-cols-1 short:justify-items-center short:px-0 short:[&>span:last-child]:sr-only")}
        <Link href="/profile" aria-current={path === "/profile" ? "page" : undefined} className={cn(ROW, "min-h-12 short:min-h-11", face(path === "/profile"))}><span className={SLOT}><Avatar id={me.id} name={me.display_name} url={me.avatar_url} size={28} /></span><span className="min-w-0 leading-tight"><span className="block truncate font-semibold text-text">{me.display_name}</span><span className="block text-[0.9rem]">My profile</span></span></Link>
      </div>
    </aside>
  );
}
