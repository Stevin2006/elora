import { ago } from "@elora/core";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { AlarmClock, Check, Ellipsis, X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Kolam } from "@/components/kolam";
import { go } from "@/components/parts";
import { Actions, Card, Empty, H, IconBtn, Loaded, Row, Screen, T, useC } from "@/components/ui";
import { api, ok, useAct, useNotifications } from "@/lib/data";
export default function Notifications() {
  const q = useNotifications(), c = useC(), router = useRouter(), reminders = useQuery({ queryKey: ["reminders"], queryFn: () => ok(api.GET("/api/v1/reminders")) }), [menu, setMenu] = useState<string | null>(null), refresh = [["notifications"]];
  const { mutate } = useAct(() => ok(api.POST("/api/v1/notifications/read")), { refresh }), dismiss = useAct((notification_id: string) => ok(api.POST("/api/v1/notifications/{notification_id}/dismiss", { params: { path: { notification_id } } })), { refresh }), snooze = useAct((notification_id: string) => ok(api.POST("/api/v1/notifications/{notification_id}/snooze", { params: { path: { notification_id }, query: { hours: 24 } } })), { refresh, done: "We'll bring this back tomorrow" }), finish = useAct((v: { id: string; done: boolean }) => ok(api.PUT("/api/v1/reminders/{reminder_id}/status", { params: { path: { reminder_id: v.id }, query: { done: v.done } } })), { refresh: [["reminders"]] });
  const unread = q.data?.unread ?? 0, due = reminders.data?.filter((r) => ["SCHEDULED", "SENT"].includes(r.status)) ?? [];
  useEffect(() => { if (!unread) return; const t = setTimeout(() => mutate(undefined), 2500); return () => clearTimeout(t); }, [unread, mutate]);
  return <Screen back title="Notifications" onRefresh={() => Promise.all([q.refetch(), reminders.refetch()])}>{due.length > 0 && <Card tone="tint"><H size={19}>Your reminders</H>{due.map((r) => <Row key={r.id} gap={2}><View style={{ flex: 1 }}><T weight={600} color="onTint">{r.text}</T><T size={15} color="onTint">{new Date(r.due_at).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</T></View><IconBtn label="Mark done" icon={Check} onPress={() => finish.mutate({ id: r.id, done: true })} /><IconBtn label="Cancel reminder" icon={X} onPress={() => finish.mutate({ id: r.id, done: false })} /></Row>)}</Card>}
    <Loaded query={q}>{(d) => d.items.length ? <View>{d.items.map((n) => <Row key={n.id} gap={10} style={{ alignItems: "flex-start", paddingVertical: 10 }}><View style={{ width: 28, alignItems: "center", paddingTop: 2 }}>{n.is_nudge ? <Kolam size={26} weight={7} /> : <View style={{ width: 10, height: 10, borderRadius: 5, marginTop: 7, backgroundColor: n.read_at ? c.line : c.primary }} />}</View><Pressable accessibilityRole={n.link ? "link" : undefined} disabled={!n.link} onPress={() => router.push(go(n.link!))} style={{ flex: 1 }}><T weight={n.read_at ? 500 : 600}>{n.title}</T>{!!n.body && <T color="muted">{n.body}</T>}<T size={15} color="muted">{n.is_nudge ? "April suggests · " : ""}{ago(n.created_at)}</T></Pressable><IconBtn label="Options" icon={Ellipsis} onPress={() => setMenu(n.id)} /></Row>)}</View> : <Empty title="You're all caught up">Birthdays, missed calls and family news will show up here.</Empty>}</Loaded>
    <Actions open={!!menu} onClose={() => setMenu(null)} title="Options" items={menu ? [{ label: "Remind me tomorrow", icon: AlarmClock, onPress: () => snooze.mutate(menu) }, { label: "Dismiss", icon: X, onPress: () => dismiss.mutate(menu) }] : []} /></Screen>;
}
