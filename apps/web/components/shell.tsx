"use client";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, Search, WifiOff } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useMe, useNotifications } from "@/lib/data";
import { useT } from "@/lib/i18n";
import { startLive, useLive } from "@/lib/live";
import { accessToken, onSignedOut } from "@/lib/session";
import { CallLayer } from "./call";
import { Dock } from "./dock";
import { Heart, Wordmark } from "./marks";
import { Sidebar } from "./sidebar";
import { Avatar, LoadFailed } from "./ui";

export function Shell({ children }: { children: ReactNode }) {
  const router = useRouter(), path = usePathname(), qc = useQueryClient();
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
        ? <LoadFailed error={me.error} retry={() => void me.refetch()} />
        : <Heart size={76} busy label="Opening Elora" />}
    </main>
  );
  const chatOpen = /^\/messages\/.+/.test(path);
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <a href="#main" className="sr-only z-50 rounded-control bg-fill px-4 py-2 text-on-primary focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <Sidebar path={path} me={me.data} />
      <div className="flex min-h-dvh min-w-0 flex-col">
        {/* An open chat takes the whole screen on a phone. */}
        <TopBar me={me.data} path={path} className={chatOpen ? "max-lg:hidden" : undefined} />
        <Offline />
        <main id="main" tabIndex={-1} className={cn("min-w-0 flex-1 pb-[var(--dock)] outline-none", chatOpen && "max-lg:pb-0")}>{children}</main>
      </div>
      <Dock path={path} me={me.data} className={chatOpen ? "hidden" : undefined} />
      <CallLayer me={me.data} />
    </div>
  );
}

function TopBar({ me, path, className }: { path: string; me: { id: string; display_name: string; avatar_url: string | null }; className?: string }) {
  const news = useNotifications().data?.unread ?? 0, router = useRouter(), t = useT();
  useEffect(() => { const on = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); const box = document.getElementById("explore-search"); if (box) box.focus(); else router.push("/search"); } }; window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on); }, [router]);
  const link = "relative grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken hover:text-text";
  return (
    <header className={cn("sticky top-0 z-20 flex h-[var(--top)] items-center gap-1 bg-bg/90 px-3 backdrop-blur-md sm:px-6", className)}>
      <Link href="/" aria-label="Elora home" className="mr-auto rounded-control px-1 lg:hidden"><Wordmark /></Link>
      {/* Explore has the search box itself, so there is only ever one. */}
      {path === "/search" ? <span className="mr-auto max-lg:hidden" /> : <Link href="/search" aria-label={t("Search")} className="flex h-11 items-center gap-3 rounded-control text-muted max-md:w-11 max-md:justify-center md:mr-2 md:w-[min(24rem,40vw)] lg:mr-auto lg:w-[min(30rem,46vw)] md:border md:border-line md:bg-surface md:px-4 md:hover:border-primary">
        <Search aria-hidden className="size-[1.25rem] shrink-0" /><span className="min-w-0 flex-1 truncate max-md:hidden">Search Elora</span><kbd aria-hidden className="shrink-0 rounded-md bg-sunken px-2 py-0.5 font-sans text-[0.82rem] max-lg:hidden">Ctrl K</kbd></Link>}
      <Link href="/notifications" aria-label={news ? `Notifications, ${news} unread` : "Notifications"} className={link}><Bell aria-hidden className="size-[1.35rem]" />{news > 0 && <span className="absolute right-2.5 top-2.5 size-2.5 rounded-full bg-turmeric ring-2 ring-bg" />}</Link>
      <Link href="/profile" aria-label="Your profile" className="p-1"><Avatar id={me.id} name={me.display_name} url={me.avatar_url} size={36} /></Link>
    </header>
  );
}
function Offline() {
  const offline = useLive((s) => s.status === "offline");
  return offline ? <p role="status" className="flex items-center justify-center gap-2 bg-turmeric/20 px-4 py-1.5 text-[0.95rem] font-medium"><WifiOff className="size-4" aria-hidden />Reconnecting. New messages will appear when you're back online.</p> : null;
}
