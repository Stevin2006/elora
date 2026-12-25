"use client";
import { Home, MessageCircle, Network, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { useConversations } from "@/lib/data";
import { useT } from "@/lib/i18n";
import { Sparkle } from "./marks";
import { Avatar } from "./ui";

const TABS: { href: string; label: string; icon?: LucideIcon }[] = [{ href: "/", label: "Home", icon: Home }, { href: "/tree", label: "Roots", icon: Network }, { href: "/april", label: "April" }, { href: "/messages", label: "Chats", icon: MessageCircle }, { href: "/profile", label: "Profile" }];
const isOn = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));
/** The five main places on a phone, floating over the page. Everything else opens from Profile. */
export function Dock({ path, me, className }: { path: string; me: { id: string; display_name: string; avatar_url: string | null }; className?: string }) {
  const t = useT(), unread = useConversations().data?.some((c) => c.unread && !c.muted);
  return (
    <nav aria-label="Main" className={cn("pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden", className)}>
      <div className="pointer-events-auto grid w-full max-w-md grid-cols-5 rounded-[1.35rem] border border-line bg-surface/90 px-1.5 shadow-dock backdrop-blur-xl">
        {TABS.map(({ href, label, icon: Icon }) => {
          const on = isOn(path, href);
          return (
            <Link key={href} href={href} aria-current={on ? "page" : undefined} className={cn("relative grid h-16 content-center justify-items-center gap-0.5 text-[0.78rem] font-medium transition-transform active:scale-110", on ? "text-primary" : "text-muted")}>
              {Icon ? <Icon className="size-6" strokeWidth={on ? 2.4 : 2} aria-hidden /> : href === "/april" ? <span className="-mt-7 grid size-13 place-items-center rounded-full bg-fill ring-4 ring-surface"><Sparkle size={28} className="text-on-primary" /></span> : <Avatar id={me.id} name={me.display_name} url={me.avatar_url} size={26} />}
              <span className="max-w-full truncate">{t(label)}</span>
              {href === "/messages" && unread && <span className="absolute left-1/2 top-2 ml-2 size-2.5 rounded-full bg-turmeric"><span className="sr-only">Unread messages</span></span>}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
