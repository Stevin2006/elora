"use client";
import type { Conversation } from "@elora/shared-types";
import { BellOff, PenSquare, Phone, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { NewChat } from "@/components/new-chat";
import { Avatar, Button, Empty, IconButton, Loaded, Tabs } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useConversations, useMe } from "@/lib/data";
import { ago } from "@/lib/format";
import { useT } from "@/lib/i18n";
function ChatFace({ c, me, size = 48 }: { c: Conversation; me: string; size?: number }) {
  const other = c.type === "DIRECT" ? c.members.find((m) => m.user.id !== me) : null;
  if (other) return <Avatar id={other.user.id} name={other.user.name} url={other.user.avatar_url} online={other.online} size={size} />;
  return <span aria-hidden className="grid shrink-0 place-items-center rounded-full bg-tint text-on-tint" style={{ width: size, height: size }}><Users style={{ width: size * 0.46 }} /></span>;
}
const KINDS = { ALL: ["All", "", ""], DIRECT: ["Direct", "No private chats yet", "Start one with the pencil at the top."], FAMILY: ["Families", "No family chats yet", "Each family you create or join gets its own chat."], GROUP: ["Groups", "No groups yet", "Make one with the pencil at the top, for a trip or a wedding."] } as const;
export default function MessagesLayout({ children }: { children: ReactNode }) {
  const path = usePathname(), t = useT(), me = useMe().data!, q = useConversations(), [adding, setAdding] = useState(false), index = path === "/messages", [kind, setKind] = useState<keyof typeof KINDS>("ALL");
  return (
    <div className="lg:grid lg:h-[calc(100dvh-var(--top)-var(--dock))] lg:grid-cols-[22.5rem_minmax(0,1fr)]">
      <section aria-label={t("Messages")} className={cn("flex min-h-0 min-w-0 flex-col border-line lg:border-r", !index && "max-lg:hidden")}>
        <header className="flex items-center px-5 pb-3 pt-3 lg:pl-6 lg:pr-3 lg:pt-7"><h1 className="mr-auto text-[2rem]">{t("Chats")}</h1><Link href="/calls" className="flex min-h-11 items-center gap-2 rounded-control px-3 font-semibold text-primary hover:bg-tint"><Phone className="size-[1.1rem]" aria-hidden />{t("Calls")}</Link><IconButton label="New message" icon={PenSquare} onClick={() => setAdding(true)} /></header>
        <div className="px-3.5 pb-2 lg:pl-6"><Tabs label="Which chats" value={kind} onChange={setKind} options={Object.entries(KINDS).map(([k, v]) => [k as keyof typeof KINDS, v[0]] as const)} /></div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-4">
          <Loaded query={{ ...q, data: q.data?.filter((c) => kind === "ALL" || c.type === kind) }}>{(list) => list.length ? <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5">{list.map((c) => { const on = path === `/messages/${c.id}`; return <li key={c.id}><Link href={`/messages/${c.id}`} aria-current={on ? "page" : undefined} className={cn("flex items-center gap-3 rounded-card p-2.5 transition-colors", on ? "bg-tint" : "hover:bg-sunken")}>
            <ChatFace c={c} me={me.id} /><span className="min-w-0 flex-1"><span className="flex items-baseline gap-2"><span className="min-w-0 flex-1 truncate font-semibold">{c.title}</span>{c.last_message_at && <time dateTime={c.last_message_at} className="text-[0.88rem] text-muted">{ago(c.last_message_at)}</time>}</span>
              <span className="flex items-center gap-2"><span className={cn("min-w-0 flex-1 truncate text-[0.98rem]", c.unread && !c.muted ? "font-medium text-text" : "text-muted")}>{c.last_message ?? "No messages yet"}</span>{c.muted && <BellOff className="size-4 text-muted" aria-label="Muted" />}{c.unread > 0 && <span className={cn("grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-[0.85rem] font-bold tabular-nums", c.muted ? "bg-line text-muted" : "bg-fill text-on-primary")}>{c.unread > 99 ? "99+" : c.unread}<span className="sr-only"> unread</span></span>}</span></span></Link></li>; })}</ul>
            : kind !== "ALL" && q.data?.length ? <Empty title={KINDS[kind][1]}>{KINDS[kind][2]}</Empty>
            : <Empty title="Say hello to someone" action={<Button onClick={() => setAdding(true)}>New message</Button>}>Your family chats and private messages will live here.</Empty>}</Loaded>
        </div>
      </section>
      <div className={cn("min-w-0", index && "max-lg:hidden")}>{children}</div>
      <NewChat open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
