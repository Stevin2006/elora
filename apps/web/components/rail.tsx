"use client";
import { Bell, Search, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useConversations, useNotifications } from "@/lib/data";
import { useT } from "@/lib/i18n";
import { placeOf, PLACES } from "@/lib/nav";
import { Heart, Marigold, Sparkle } from "./marks";
import { ThemeButton } from "./theme-button";
import { Avatar } from "./ui";

type Me = { id: string; display_name: string; avatar_url: string | null };
export const useUnread = () => useConversations().data?.reduce((n, c) => n + (c.muted ? 0 : c.unread), 0) ?? 0;
const Mark = ({ on }: { on: boolean }) => <span className={cn("grid size-10 place-items-center rounded-full transition-colors", on ? "bg-fill text-on-primary" : "bg-tint text-primary")}><Sparkle size={23} className="text-current" /></span>;
const Count = ({ n }: { n: number }) => (n > 0 ? <span aria-hidden className="absolute -right-2.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-fill px-1 text-[0.75rem] font-bold leading-none text-on-primary ring-2 ring-bg">{n > 99 ? "99+" : n}</span> : null);

/** Elora's five places on a thread down the left of a computer screen, with a marigold where you are. */
export function Rail({ path, me }: { path: string; me: Me }) {
  const t = useT(), here = placeOf(path)?.href, unread = useUnread(), news = useNotifications().data?.unread ?? 0;
  const item = (href: string, label: string, on: boolean, mark: ReactNode, spoken?: string) => (
    <Link key={href} href={href} aria-label={spoken} aria-current={on ? "page" : undefined} className={cn("relative grid w-full justify-items-center gap-1 py-2 text-center text-[0.86rem] font-semibold leading-tight transition-colors", on ? "text-primary" : "text-muted hover:text-text")}>
      <span className="relative grid h-10 place-items-center">{mark}</span><span className="w-full px-1 [overflow-wrap:anywhere]">{label}</span>
      {on && <Marigold size={17} className="absolute -right-[9px] top-5" />}
    </Link>
  );
  const plain = (Icon: LucideIcon, on: boolean, n = 0) => <span className="relative"><Icon className="size-6.5" strokeWidth={on ? 2.4 : 1.9} aria-hidden /><Count n={n} /></span>;
  return (
    <aside className="sticky top-0 z-20 hidden h-dvh flex-col items-center border-r border-line bg-bg lg:flex">
      <Link href="/" aria-label="Elora home" className="grid h-20 shrink-0 place-items-center"><Heart size={36} /></Link>
      <nav aria-label="Main" className="grid w-full gap-1.5 short:gap-0">{PLACES.map((p) => { const on = here === p.href, n = p.href === "/messages" ? unread : 0; return item(p.href, t(p.label), on, p.icon ? plain(p.icon, on, n) : <Mark on={on} />, n ? `${t(p.label)}, ${n} unread` : undefined); })}</nav>
      <div className="mt-auto grid w-full gap-0.5 pb-3">
        <ThemeButton label size="size-6.5" className="grid w-full justify-items-center gap-1.5 py-2 text-center text-[0.86rem] font-semibold leading-tight text-muted transition-colors hover:text-text" />
        {item("/search", t("Search"), path === "/search", plain(Search, path === "/search"))}
        {item("/notifications", t("Alerts"), path === "/notifications", plain(Bell, path === "/notifications", news), news ? `${t("Alerts")}, ${news} unread` : undefined)}
        {item("/profile", t("You"), path === "/profile" || here === "/settings", <Avatar id={me.id} name={me.display_name} url={me.avatar_url} size={34} />)}
      </div>
    </aside>
  );
}
/** The same five places along the bottom of a phone. */
export function Tabbar({ path, className }: { path: string; className?: string }) {
  const t = useT(), here = placeOf(path)?.href, unread = useUnread();
  return (
    <nav aria-label="Main" className={cn("fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] lg:hidden", className)}>
      <div className="mx-auto grid h-[4.25rem] max-w-lg grid-cols-5">
        {PLACES.map(({ href, label, icon: Icon }) => { const on = here === href; return (
          <Link key={href} href={href} aria-current={on ? "page" : undefined} className={cn("relative grid content-center justify-items-center gap-0.5 text-[0.8rem] font-semibold", on ? "text-primary" : "text-muted")}>
            {on && <Marigold size={15} className="absolute -top-2" />}
            <span className="relative grid h-8 place-items-center">{Icon ? <Icon className="size-6" strokeWidth={on ? 2.4 : 1.9} aria-hidden /> : <span className={cn("grid size-9 place-items-center rounded-full", on ? "bg-fill text-on-primary" : "bg-tint text-primary")}><Sparkle size={21} className="text-current" /></span>}{href === "/messages" && <Count n={unread} />}</span>
            <span className={cn("max-w-full truncate", t(label).length > 8 && "text-[0.7rem] tracking-tight")}>{t(label)}</span>{href === "/messages" && unread > 0 && <span className="sr-only">Unread messages</span>}
          </Link>); })}
      </div>
    </nav>
  );
}
