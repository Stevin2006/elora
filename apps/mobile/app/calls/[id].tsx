import { clock, dayLabel, duration, sentence } from "@elora/core";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { MessageCircle, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { go } from "@/components/parts";
import { Avatar, Button, Card, Confirm, H, IconBtn, Loaded, Notice, Row, Screen, T } from "@/components/ui";
import { api, ok, useAct, useMe } from "@/lib/data";
export default function CallPage() {
  const { id } = useLocalSearchParams<{ id: string }>(), me = useMe().data, router = useRouter(), at = { params: { path: { call_id: id } } }, [asking, setAsking] = useState(false);
  const q = useQuery({ queryKey: ["call", id], queryFn: () => ok(api.GET("/api/v1/calls/{call_id}", at)) }), words = useQuery({ queryKey: ["call", id, "transcript"], enabled: !!q.data?.has_transcript, queryFn: () => ok(api.GET("/api/v1/calls/{call_id}/transcript", at)) }), wipe = useAct(() => ok(api.DELETE("/api/v1/calls/{call_id}/recording", at)), { refresh: [["call", id], ["calls"], ["memories"]], done: "Recording and transcript deleted", onDone: () => setAsking(false) });
  return <Screen back title={q.data?.title ?? "Call"} actions={q.data && <IconBtn label="Open the chat" icon={MessageCircle} onPress={() => router.push(go(`/messages/${q.data.conversation_id}`))} />}><Loaded query={q}>{(x) => <><T color="muted">{x.kind === "VIDEO" ? "Video" : "Voice"} call, {dayLabel(x.started_at)} at {clock(x.started_at)}{x.duration_seconds != null ? `. ${duration(x.duration_seconds)} long` : ""}</T>
    <Card>{x.participants.map((p) => <Row key={p.user.id}><Avatar id={p.user.id} name={p.user.name} url={p.user.avatar_url} /><View><T weight={600}>{p.user.id === me?.id ? "You" : p.user.name}</T><T size={15} color="muted">{["JOINED", "LEFT"].includes(p.status) ? "Joined" : sentence(p.status)}</T></View></Row>)}</Card>
    {x.has_transcript ? <><H>What was said</H><Loaded query={words}>{(t) => <><Notice>{t.source === "DEMO_FIXTURE" ? "This is a fictional transcript that came with the demo data. No one was recorded." : "Everyone on this call agreed to this. It was written by a computer, so some words may be wrong."}</Notice>{t.segments.map((s, i) => <View key={i}><T size={15} weight={600} color="muted">{s.speaker?.id === me?.id ? "You" : s.speaker?.name ?? "Someone"} · {duration(s.start_ms / 1000)}</T><T>{s.text}</T></View>)}</>}</Loaded><Button tone="danger" icon={Trash2} title="Delete recording" onPress={() => setAsking(true)} /></> : x.answered_at && <T color="muted">This call wasn't transcribed. That only happens when everyone on the call agrees.</T>}</>}</Loaded>
    <Confirm open={asking} onClose={() => setAsking(false)} title="Delete this recording?" text="The audio, the transcript and anything April remembered from it are removed for everyone. This can't be undone." action="Delete recording" busy={wipe.isPending} onYes={() => wipe.mutate(undefined)} /></Screen>;
}
