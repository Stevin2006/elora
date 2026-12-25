"use client";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, BookOpen, CalendarDays, Home, MessageCircle, Mic, Phone, Search, Settings, UserRound, UsersRound, Network, WifiOff, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useConversations, useMe, useNotifications } from "@/lib/data";
import { useT } from "@/lib/i18n";
import { startLive, useLive } from "@/lib/live";
import { accessToken, onSignedOut } from "@/lib/session";
import { CallLayer } from "./call";
import { Kolam, Wordmark } from "./kolam";
import { Avatar, Button, Notice } from "./ui";

const NAV: { href: string; label: string; icon?: LucideIcon }[] = [
  { href: "/", label: "Home", icon: Home }, { href: "/families", label: "Families", icon: UsersRound }, { href: "/tree", label: "Family tree", icon: Network },
  { href: "/messages", label: "Messages", icon: MessageCircle }, { href: "/calls", label: "Calls", icon: Phone }, { href: "/april", label: "April" },
  { href: "/heritage", label: "Heritage", icon: BookOpen }, { href: "/echo", label: "Echo", icon: Mic }, { href: "/events", label: "Events", icon: CalendarDays },
  { href: "/settings", label: "Settings", icon: Settings },
];
const isOn = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));

function Count({ n }: { n: number }) {
  return n > 0 ? <span className="ml-auto grid h-6 min-w-6 place-items-center rounded-full bg-primary px-1.5 text-[0.85rem] font-bold leading-none text-on-primary"><span aria-hidden>{n > 99 ? "99+" : n}</span><span className="sr-only">{n} unread</span></span> : null;
}

export function Shell({ children }: { children: ReactNode }) {
  const router = useRouter(), path = usePathname(), qc = useQueryClient(), t = useT();
  const me = useMe();
  const id = me.data?.id;
  useEffect(() => onSignedOut(() => { qc.clear(); router.replace("/welcome"); }), [qc, router]);
  useEffect(() => { void accessToken().catch(() => null); }, []);
  useEffect(() => { if (id) return startLive(qc, id, (to) => router.push(to)); }, [id, qc, router]);
  useEffect(() => { if (me.data && !me.data.onboarded) router.replace("/onboarding"); }, [me.data, router]);
  useEffect(() => { if (me.data) document.documentElement.lang = me.data.preferred_language; }, [me.data]);

  if (!me.data) return (
    <main className="grid min-h-dvh place-items-center p-6">
      {me.error && (me.error as { status?: number }).status !== 401
        ? <Notice tone="error"><p>{me.error.message}</p><Button size="sm" tone="danger" className="mt-3" onClick={() => me.refetch()}>Try again</Button></Notice>
        : <Kolam size={88} weight={3} state="thinking" label="Opening Elora" />}
    </main>
  );
  const chatOpen = /^\/messages\/.+/.test(path);
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[264px_minmax(0,1fr)]">
      <a href="#main" className="sr-only z-50 rounded-control bg-primary px-4 py-2 text-on-primary focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <Sidebar path={path} t={t} me={me.data} />
      <div className="flex min-h-dvh min-w-0 flex-col">
        {!chatOpen && <TopBar me={me.data} />}
        <Offline />
        <main id="main" tabIndex={-1} className={cn("min-w-0 flex-1 outline-none", !chatOpen && "max-lg:pb-24")}>{children}</main>
      </div>
      {!chatOpen && <BottomTabs path={path} t={t} />}
      <CallLayer me={me.data} />
    </div>
  );
}

type T = (s: string) => string;
function Sidebar({ path, t, me }: { path: string; t: T; me: { id: string; display_name: string; avatar_url: string | null } }) {
  const unread = useConversations().data?.reduce((n, c) => n + (c.muted ? 0 : c.unread), 0) ?? 0;
  const news = useNotifications().data?.unread ?? 0;
  return (
    <aside className="sticky top-0 hidden h-dvh flex-col gap-1 overflow-y-auto border-r border-line px-4 py-6 lg:flex">
      <Link href="/" aria-label="Elora home" className="mb-5 w-fit rounded-control px-2"><Wordmark /></Link>
      <nav aria-label="Main" className="grid gap-0.5">
        {NAV.map(({ href, label, icon: Icon }) => {
          const on = isOn(path, href);
          return (
            <Link key={href} href={href} aria-current={on ? "page" : undefined} className={cn("flex min-h-11 items-center gap-3.5 rounded-control px-3 font-medium transition-colors", on ? "bg-tint font-semibold text-on-tint" : "text-muted hover:bg-sunken hover:text-text")}>
              {Icon ? <Icon className="size-[1.3rem]" aria-hidden /> : <Kolam size={22} weight={8} className={on ? "" : "text-current"} />}{t(label)}
              {href === "/messages" && <Count n={unread} />}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto grid gap-0.5 pt-6">
        <Link href="/search" className="flex min-h-11 items-center gap-3.5 rounded-control px-3 text-muted hover:bg-sunken hover:text-text"><Search className="size-[1.3rem]" aria-hidden />{t("Search")}</Link>
        <Link href="/notifications" className="flex min-h-11 items-center gap-3.5 rounded-control px-3 text-muted hover:bg-sunken hover:text-text"><Bell className="size-[1.3rem]" aria-hidden />{t("Notifications")}<Count n={news} /></Link>
        <Link href="/profile" className="mt-1 flex items-center gap-3 rounded-control p-2 hover:bg-sunken"><Avatar id={me.id} name={me.display_name} url={me.avatar_url} size={38} /><span className="min-w-0 truncate font-semibold">{me.display_name}</span></Link>
      </div>
    </aside>
  );
}
function TopBar({ me }: { me: { id: string; display_name: string; avatar_url: string | null } }) {
  const news = useNotifications().data?.unread ?? 0;
  const link = "relative grid size-11 place-items-center rounded-full text-muted hover:bg-sunken";
  return (
    <header className="sticky top-0 z-20 flex items-center gap-0.5 bg-bg/85 px-3 py-1.5 backdrop-blur-md lg:hidden">
      <Link href="/" aria-label="Elora home" className="mr-auto px-1"><Wordmark className="text-xl" /></Link>
      <Link href="/search" aria-label="Search" className={link}><Search aria-hidden className="size-[1.35rem]" /></Link>
      <Link href="/notifications" aria-label={news ? `Notifications, ${news} unread` : "Notifications"} className={link}><Bell aria-hidden className="size-[1.35rem]" />{news > 0 && <span className="absolute right-2.5 top-2.5 size-2.5 rounded-full bg-turmeric ring-2 ring-bg" />}</Link>
      <Link href="/profile" aria-label="Your profile" className="p-1"><Avatar id={me.id} name={me.display_name} url={me.avatar_url} size={34} /></Link>
    </header>
  );
}
function BottomTabs({ path, t }: { path: string; t: T }) {
  const unread = useConversations().data?.some((c) => c.unread && !c.muted);
  const tabs: [string, string, LucideIcon | null][] = [["/", "Home", Home], ["/tree", "Roots", Network], ["/april", "April", null], ["/messages", "Messages", MessageCircle], ["/profile", "Profile", UserRound]];
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden">
      {tabs.map(([href, label, Icon]) => {
        const on = isOn(path, href);
        return (
          <Link key={href} href={href} aria-current={on ? "page" : undefined} className={cn("relative grid min-h-16 content-center justify-items-center gap-0.5 text-[0.8rem] font-medium", on ? "text-primary" : "text-muted")}>
            {Icon ? <Icon className="size-6" strokeWidth={on ? 2.4 : 2} aria-hidden /> : <span className="-mt-7 grid size-14 place-items-center rounded-full bg-primary shadow-lift ring-4 ring-bg"><Kolam size={34} weight={6} className="text-on-primary" /></span>}
            <span className="max-w-full truncate">{t(label)}</span>
            {href === "/messages" && unread && <span className="absolute left-1/2 top-2.5 ml-2 size-2.5 rounded-full bg-turmeric"><span className="sr-only">Unread messages</span></span>}
          </Link>
        );
      })}
    </nav>
  );
}
function Offline() {
  const offline = useLive((s) => s.status === "offline");
  return offline ? <p role="status" className="flex items-center justify-center gap-2 bg-turmeric/20 px-4 py-1.5 text-[0.95rem] font-medium"><WifiOff className="size-4" aria-hidden />Reconnecting. New messages will appear when you're back online.</p> : null;
}
