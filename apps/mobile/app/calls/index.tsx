import { ago, duration } from "@elora/core";
import type { Call, components } from "@elora/shared-types";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { FileText, Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { CallSheet, go } from "@/components/parts";
import { Avatar, Button, Chips, Empty, IconBtn, Loaded, Row, Screen, T, useC } from "@/components/ui";
import { api, ok, useMe } from "@/lib/data";
type Page = components["schemas"]["CallPage"];
export default function Calls() {
  const me = useMe().data, c = useC(), router = useRouter(), [tab, setTab] = useState<"all" | "missed">("all"), [again, setAgain] = useState<Call | null>(null), other = again?.participants.length === 2 ? again.participants.find((p) => p.user.id !== me?.id)?.user : undefined;
  const q = useInfiniteQuery({ queryKey: ["calls", tab], initialPageParam: "", getNextPageParam: (p: Page) => p.next_cursor ?? undefined, queryFn: ({ pageParam }): Promise<Page> => ok(api.GET("/api/v1/calls", { params: { query: { missed: tab === "missed", cursor: pageParam || undefined } } })) });
  return <Screen back title="Calls" onRefresh={q.refetch}><Chips label="Which calls" value={tab} onChange={setTab} options={[["all", "All"], ["missed", "Missed"]]} /><Loaded query={{ ...q, data: q.data?.pages.flatMap((p) => p.items) }}>{(l) => l.length ? <View>{l.map((x) => { const mine = x.initiated_by === me?.id, missed = !x.answered_at, Icon = missed ? PhoneMissed : mine ? PhoneOutgoing : PhoneIncoming, o = x.participants.find((p) => p.user.id !== me?.id)?.user; return <Row key={x.id}><Pressable accessibilityRole="link" onPress={() => router.push(go(`/calls/${x.id}`))} style={{ flex: 1, flexDirection: "row", gap: 13, alignItems: "center", minHeight: 68 }}><Avatar id={o?.id ?? x.id} name={o?.name ?? x.title} url={o?.avatar_url} size={48} /><View style={{ flex: 1 }}><T weight={600} lines={1}>{x.title}</T><Row gap={6}><Icon size={16} color={missed && !mine ? c.error : c.muted} /><T size={15} color="muted" lines={1}>{missed ? (mine ? "No answer" : "Missed") : x.duration_seconds != null ? duration(x.duration_seconds) : "In progress"} · {ago(x.started_at)}</T>{x.has_transcript && <FileText size={15} color={c.muted} accessibilityLabel="Has a transcript" />}</Row></View></Pressable><IconBtn label={`Call ${x.title}`} icon={Phone} onPress={() => setAgain(x)} /></Row>; })}</View> : <Empty title={tab === "missed" ? "No missed calls" : "No calls yet"} action={tab === "all" && <Button title="Find someone to call" onPress={() => router.navigate("/roots")} />}>{tab === "missed" ? "You've picked up every time." : "Open anyone's profile or chat and press Call."}</Empty>}</Loaded>{q.hasNextPage && <Button tone="soft" title="Show earlier calls" busy={q.isFetchingNextPage} onPress={() => void q.fetchNextPage()} />}
    {again && <CallSheet open onClose={() => setAgain(null)} conversation={again.conversation_id} title={again.title} user={other} />}</Screen>;
}
