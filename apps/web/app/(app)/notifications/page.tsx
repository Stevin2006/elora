"use client";
import { useQuery } from "@tanstack/react-query";
import { AlarmClock, Check, Ellipsis, X } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Sparkle } from "@/components/marks";
import { Badge, Empty, IconButton, Loaded, Menu, Page } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { api, ok, useAct, useNotifications } from "@/lib/data";
import { ago } from "@/lib/format";
export default function NotificationsPage() {
  const t = useT(), q = useNotifications(), reminders = useQuery({ queryKey: ["reminders"], queryFn: () => ok(api.GET("/api/v1/reminders")) });
  const read = useAct(() => ok(api.POST("/api/v1/notifications/read")), { refresh: [["notifications"]] });
  const dismiss = useAct((notification_id: string) => ok(api.POST("/api/v1/notifications/{notification_id}/dismiss", { params: { path: { notification_id } } })), { refresh: [["notifications"]] });
  const snooze = useAct((notification_id: string) => ok(api.POST("/api/v1/notifications/{notification_id}/snooze", { params: { path: { notification_id }, query: { hours: 24 } } })), { refresh: [["notifications"]], done: "We'll bring this back tomorrow" });
  const finish = useAct((v: { id: string; done: boolean }) => ok(api.PUT("/api/v1/reminders/{reminder_id}/status", { params: { path: { reminder_id: v.id }, query: { done: v.done } } })), { refresh: [["reminders"]] });
  const unread = q.data?.unread ?? 0, { mutate } = read;
  useEffect(() => { if (!unread) return; const timer = setTimeout(() => mutate(), 2500); return () => clearTimeout(timer); }, [unread, mutate]);
  const due = reminders.data?.filter((r) => ["SCHEDULED", "SENT"].includes(r.status)) ?? [];
  return (
    <Page title="Alerts">
      {due.length > 0 && <section aria-label="Reminders" className="mb-8"><h2 className="mb-2 text-[1.2rem]">Your reminders</h2><ul className="grid gap-2">{due.map((r) => <li key={r.id} className="card flex items-center gap-2 py-2 pl-5 pr-2"><AlarmClock className="size-5 shrink-0 text-primary" aria-hidden /><span className="min-w-0 flex-1 px-2"><span className="block font-semibold">{r.text}</span><span className="text-[0.95rem] text-muted">{new Date(r.due_at).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span></span><IconButton label="Mark done" icon={Check} onClick={() => finish.mutate({ id: r.id, done: true })} /><IconButton label="Cancel reminder" icon={X} onClick={() => finish.mutate({ id: r.id, done: false })} /></li>)}</ul><Link href="/april/reminders" className="mt-2 inline-block font-semibold text-primary">{t("Change reminders")}</Link></section>}
      <Loaded query={q}>{(d) => d.items.length ? <ul className="grid gap-1">{d.items.map((n) => <li key={n.id} className={cn("flex items-start gap-3 rounded-card p-3 pl-4", !n.read_at && "bg-tint/60")}>{n.is_nudge ? <Sparkle size={26} className="mt-1" /> : <span aria-hidden className={cn("mt-2.5 size-2.5 rounded-full", n.read_at ? "bg-line" : "bg-turmeric")} />}
        <Link href={n.link || "#"} className="min-w-0 flex-1"><span className="font-semibold">{n.title}</span>{n.is_nudge && <Badge className="ml-2">April suggests</Badge>}{n.body && <span className="block text-muted">{n.body}</span>}<span className="text-[0.95rem] text-muted">{ago(n.created_at)}</span></Link>
        <Menu trigger={<IconButton label="Options" icon={Ellipsis} />} items={[{ label: "Remind me tomorrow", icon: AlarmClock, onSelect: () => snooze.mutate(n.id) }, { label: "Dismiss", icon: X, onSelect: () => dismiss.mutate(n.id) }]} /></li>)}</ul> : <Empty title="You're all caught up">Birthdays, missed calls and family news will show up here.</Empty>}</Loaded>
    </Page>
  );
}
