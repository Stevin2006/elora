import { clock, dayLabel, sentence, until } from "@elora/core";
import type { EventKind, FamilyEvent } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { MapPin, Plus, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { go } from "@/components/parts";
import { Avatar, Badge, Button, Card, Chips, DateField, Empty, Field, H, IconBtn, Input, Loaded, Pick, Row, Screen, Sheet, T, Toggle, useC } from "@/components/ui";
import { api, ok, useAct, useBirthdays, useFamilies } from "@/lib/data";
const KINDS: EventKind[] = ["GATHERING", "WEDDING", "FESTIVAL", "BIRTHDAY", "ANNIVERSARY", "TRIP", "OTHER"], REPLIES = [["YES", "Going"], ["MAYBE", "Maybe"], ["NO", "Can't go"]] as const;
export default function Events() {
  const router = useRouter(), [tab, setTab] = useState<"next" | "past">("next"), [adding, setAdding] = useState(false), birthdays = useBirthdays().data ?? [], q = useQuery({ queryKey: ["events", tab], queryFn: () => ok(api.GET("/api/v1/events", { params: { query: { past: tab === "past" } } })) });
  return <Screen back title="Events" onRefresh={q.refetch} actions={<IconBtn tone="soft" label="Add event" icon={Plus} onPress={() => setAdding(true)} />}><Chips label="Which events" value={tab} onChange={setTab} options={[["next", "Coming up"], ["past", "Past"]]} />
    <Loaded query={q}>{(l) => l.length ? <View style={{ gap: 14 }}>{l.map((e) => <EventCard key={e.id} e={e} past={tab === "past"} />)}</View> : <Empty title={tab === "next" ? "Nothing planned yet" : "No past events"}>Add a lunch, a trip or a festival and everyone in the family can reply.</Empty>}</Loaded>
    {tab === "next" && birthdays.length > 0 && <><H>Birthdays</H>{birthdays.map((b) => <Pressable key={b.person.id} accessibilityRole="link" onPress={() => router.push(go(`/people/${b.person.id}`))}><Row><Avatar id={b.person.id} name={b.person.name} url={b.person.avatar_url} /><View><T weight={600}>{b.person.name}</T><T size={15} color="muted">{b.days_away === 0 ? "Today" : b.days_away === 1 ? "Tomorrow" : `In ${b.days_away} days`}</T></View></Row></Pressable>)}</>}{adding && <AddEvent onClose={() => setAdding(false)} />}</Screen>;
}
function EventCard({ e, past }: { e: FamilyEvent; past: boolean }) {
  const c = useC(), at = { params: { path: { event_id: e.id } } }, refresh = [["events"]], rsvp = useAct((response: "YES" | "NO" | "MAYBE") => ok(api.PUT("/api/v1/events/{event_id}/rsvp", { ...at, body: { response } })), { refresh }), remove = useAct(() => ok(api.DELETE("/api/v1/events/{event_id}", at)), { refresh, done: "Event removed" });
  return <Card><Row style={{ alignItems: "flex-start" }}><View style={{ flex: 1, gap: 2 }}><T size={15.5} weight={600} color="primary">{past ? dayLabel(e.starts_at) : until(e.starts_at)}{e.all_day ? "" : ` at ${clock(e.starts_at)}`}</T><H>{e.title}</H><T size={16} color="muted">{e.family_name}</T></View>{!["GATHERING", "OTHER"].includes(e.kind) && <Badge>{sentence(e.kind)}</Badge>}{e.mine && <IconBtn label="Remove event" icon={Trash2} size={20} onPress={() => remove.mutate(undefined)} />}</Row>{!!e.location && <Row gap={6}><MapPin size={17} color={c.muted} /><T style={{ flex: 1 }}>{e.location}</T></Row>}{!!e.description && <T>{e.description}</T>}
    <Row gap={6} style={{ flexWrap: "wrap" }}>{!past && REPLIES.map(([v, n]) => <Button key={v} small tone={e.my_response === v ? "solid" : "soft"} title={n} onPress={() => rsvp.mutate(v)} />)}<T size={16} color="muted">{e.going} going</T></Row></Card>;
}
function AddEvent({ onClose }: { onClose: () => void }) {
  const families = useFamilies().data ?? [], [title, setTitle] = useState(""), [family, setF] = useState(""), [kind, setK] = useState<EventKind>("GATHERING"), [when, setWhen] = useState<Date>(() => { const d = new Date(Date.now() + 86_400_000); d.setHours(11, 0, 0, 0); return d; }), [all_day, setAll] = useState(false), [location, setL] = useState(""), [description, setD] = useState("");
  const add = useAct(() => { const d = new Date(when); if (all_day) d.setHours(9, 0, 0, 0); return ok(api.POST("/api/v1/events", { body: { title: title.trim(), family_id: family || families[0]!.id, kind, location, description, all_day, starts_at: d.toISOString() } })); }, { refresh: [["events"]], done: "Event added", onDone: onClose });
  return <Sheet open onClose={onClose} title="Add an event">{!families.length ? <T>Create or join a family first, then plan something together.</T> : <><Field label="What's happening?"><Input value={title} onChangeText={setTitle} maxLength={120} /></Field><Field label="Family"><Pick label="Family" value={family || families[0]!.id} onChange={setF} options={families.map((f) => [f.id, f.name] as const)} /></Field><Field label="Kind"><Pick label="Kind" value={kind} onChange={setK} options={KINDS.map((k) => [k, sentence(k)] as const)} /></Field><DateField label="When" value={when} onChange={setWhen} time={!all_day} /><Toggle label="All day" value={all_day} onChange={setAll} /><Field label="Where"><Input value={location} onChangeText={setL} maxLength={160} /></Field><Field label="Details"><Input multiline value={description} onChangeText={setD} maxLength={2000} /></Field><Button title="Add event" busy={add.isPending} disabled={!title.trim()} onPress={() => add.mutate(undefined)} /></>}</Sheet>;
}
