import { brand } from "@elora/design-tokens";
import { problem } from "@/lib/problem";
import { ago, clock, connection, dayLabel, duration, LINK, sentence } from "@elora/core";
import type { Emoji, Media, PersonCard, Proposal, Relationship, Source } from "@elora/shared-types";
import { useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync } from "expo-audio";
import { Image } from "expo-image";
import { useRouter, type Href } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { AlarmClock, BadgeCheck, Check, ChevronDown, Drama, FileText, MessageCircle, Mic, Pause, Phone, Play, RotateCcw, Send, SmilePlus, Square } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Linking, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { api, ok, openDirect, saveReminder, toast, useAct, useBriefing, useMe, useTree, type Picked, useT, useInFamily } from "@/lib/data";
import { randomId } from "@/lib/id";
import { startCall } from "@/lib/call";
import Svg, { Path as Line } from "react-native-svg";
import { Flower } from "./garland";
import { Sparkle } from "./marks";
import { Avatar, Button, Card, DateField, Field, H, IconBtn, Input, Loaded, Row, Sheet, Skeleton, T, useC } from "./ui";
import { Video as VideoIcon } from "lucide-react-native";

/** Links from the API use the web paths. They match here except for the tree, which is the Roots tab. */
export const go = (link: string) => link.replace(/^\/tree(?=\?|$)/, "/roots").replace(/^\/families\?view=invitations$/, "/invitations") as Href;

/** April's replies: paragraphs, lists, bold, and [S1] marks that open the source. */
export function AprilText({ text, sources = [] }: { text: string; sources?: Source[] }) {
  const router = useRouter();
  const inline = (line: string): ReactNode[] => line.split(/(\[S\d+(?:,\s*S\d+)*\]|\*\*[^*]+\*\*)/g).filter(Boolean).map((part, i) => {
    if (part.startsWith("**")) return <T key={i} weight={700}>{part.slice(2, -2)}</T>;
    if (/^\[S\d/.test(part)) return (part.match(/S\d+/g) ?? []).map((ref) => { const s = sources.find((x) => x.ref === ref); return s ? <T key={i + ref} size={14.5} weight={600} color="primary" onPress={() => router.push(go(s.link))}>{` ${ref.slice(1)}`}</T> : null; });
    return <T key={i}>{part}</T>;
  });
  return <View style={{ gap: 9 }}>{text.trim().split(/\n+/).map((l, i) => /^\s*[-•*]\s+/.test(l) ? <Row key={i} gap={9} style={{ alignItems: "flex-start" }}><T color="muted">•</T><T style={{ flex: 1 }}>{inline(l.replace(/^\s*[-•*]\s+/, ""))}</T></Row> : <T key={i}>{inline(l)}</T>)}</View>;
}
/** What April looked at. Every claim can be opened and checked. */
export function Sources({ sources }: { sources: Source[] }) {
  const [open, setOpen] = useState(false), router = useRouter(), c = useC();
  if (!sources.length) return null;
  return <View style={{ gap: 7 }}><Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-start" }}><T size={16} weight={600}>{sources.length === 1 ? "1 source" : `${sources.length} sources`}</T><ChevronDown size={18} color={c.text} style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }} /></Pressable>
    {open && sources.map((s) => <Card key={s.ref} onPress={() => router.push(go(s.link))} style={{ padding: 13, gap: 3 }}><T weight={600}>{s.author || s.title}</T><T size={15} color="muted">{sentence(s.type)}{s.when ? ` · ${ago(s.when)}` : ""}</T><T size={16} lines={3}>{s.excerpt}</T>{s.inferred && <T size={15} color="muted">April worked this out from a call, so it may be wrong.</T>}</Card>)}</View>;
}

export const EMOJI: [Emoji, string][] = [["❤️", "Love"], ["😂", "Laugh"], ["😮", "Wow"], ["😢", "Sad"], ["🙏", "Thanks"], ["🎉", "Celebrate"], ["👍", "Good"]];
export const EmojiRow = ({ mine, onPick }: { mine: string | null; onPick: (e: Emoji | null) => void }) => { const c = useC(); return <Row gap={2} style={{ justifyContent: "space-between" }}>{EMOJI.map(([e, n]) => <Pressable key={e} accessibilityRole="button" accessibilityLabel={n} accessibilityState={{ selected: mine === e }} onPress={() => onPick(mine === e ? null : e)} style={{ width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", backgroundColor: mine === e ? c.tint : "transparent" }}><T size={25}>{e}</T></Pressable>)}</Row>; };
export function React_({ mine, onPick }: { mine: string | null; onPick: (e: Emoji | null) => void }) {
  const [open, setOpen] = useState(false);
  return <>{mine ? <Pressable accessibilityRole="button" accessibilityLabel={`Your reaction: ${mine}. Change it`} onPress={() => setOpen(true)} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}><T size={23}>{mine}</T></Pressable> : <IconBtn label="React" icon={SmilePlus} onPress={() => setOpen(true)} />}<Sheet open={open} onClose={() => setOpen(false)} title="React"><EmojiRow mine={mine} onPick={(e) => { setOpen(false); onPick(e); }} /></Sheet></>;
}

export function Clip({ url, ms, onDark }: { url: string; ms?: number | null; onDark?: boolean }) {
  const p = useAudioPlayer(url), s = useAudioPlayerStatus(p), c = useC(), total = s.duration || (ms ?? 0) / 1000, fg = onDark ? c.onPrimary : c.primary;
  const press = async () => { if (s.playing) return p.pause(); await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }); if (s.didJustFinish || (total && s.currentTime >= total - 0.05)) await p.seekTo(0); p.play(); };
  return <Row gap={10} style={{ minWidth: 190 }}><Pressable accessibilityRole="button" accessibilityLabel={s.playing ? "Pause" : "Play"} onPress={press} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: onDark ? "rgba(255,255,255,.2)" : c.tint, alignItems: "center", justifyContent: "center" }}>{s.playing ? <Pause size={21} color={fg} /> : <Play size={21} color={fg} />}</Pressable>
    <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: onDark ? "rgba(255,255,255,.3)" : c.line }}><View style={{ height: 4, borderRadius: 2, width: `${total ? Math.min(100, (s.currentTime / total) * 100) : 0}%`, backgroundColor: fg }} /></View><T size={15} color={onDark ? "onPrimary" : "muted"}>{duration(s.playing || s.currentTime ? s.currentTime : total)}</T></Row>;
}
function Movie({ url, height }: { url: string; height: number }) { const p = useVideoPlayer(url); return <VideoView player={p} style={{ width: "100%", height, borderRadius: 10, backgroundColor: "#000" }} nativeControls contentFit="contain" />; }
export function Gallery({ media, onDark, wide }: { media: Media[]; onDark?: boolean; wide?: number }) {
  const [open, setOpen] = useState<number | null>(null), win = useWindowDimensions(), c = useC(), w = wide ?? win.width - 40;
  const photos = media.filter((m) => m.kind === "IMAGE"), one = photos.length === 1;
  return <View style={{ gap: 8 }}>
    {photos.length > 0 && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>{photos.map((m, i) => { const pw = one ? w : (w - 5) / 2, h = one ? Math.min(w * 1.15, w * ((m.height ?? 3) / (m.width ?? 4))) : pw; return <Pressable key={m.id} accessibilityRole="imagebutton" accessibilityLabel={m.description || "Photo. Open full size"} onPress={() => setOpen(i)}>{m.url ? <Image source={{ uri: one ? m.url : (m.thumb_url ?? m.url), cacheKey: `${m.id}${one}` }} style={{ width: pw, height: h, borderRadius: 10, backgroundColor: c.sunken }} contentFit="cover" transition={200} /> : <Skeleton height={h} style={{ width: pw }} />}</Pressable>; })}</View>}
    {media.map((m) => m.kind === "IMAGE" ? null : !m.url ? <T key={m.id} size={15} color={onDark ? "onPrimary" : "muted"}>{m.status === "FAILED" ? "This file couldn't be opened" : "Getting this ready"}</T> : m.kind === "VIDEO" ? <Movie key={m.id} url={m.url} height={w * 0.6} /> : m.kind === "AUDIO" ? <Clip key={m.id} url={m.url} ms={m.duration_ms} onDark={onDark} /> : <Pressable key={m.id} accessibilityRole="link" onPress={() => Linking.openURL(m.url!)}><Row gap={9} style={{ minHeight: 44 }}><FileText size={22} color={onDark ? c.onPrimary : c.primary} /><T weight={600} color={onDark ? "onPrimary" : "text"} style={{ flexShrink: 1 }}>{m.file_name || "Document"}</T></Row></Pressable>)}
    <Modal visible={open !== null} transparent animationType="fade" onRequestClose={() => setOpen(null)} statusBarTranslucent><View style={{ flex: 1, backgroundColor: "#000" }}><ScrollView horizontal pagingEnabled contentOffset={{ x: (open ?? 0) * win.width, y: 0 }}>{photos.map((m) => <Pressable key={m.id} accessibilityLabel={`${m.description || "Photo"}. Tap to close`} onPress={() => setOpen(null)} style={{ width: win.width, justifyContent: "center" }}><Image source={{ uri: m.url ?? undefined }} style={{ width: win.width, height: win.height }} contentFit="contain" /></Pressable>)}</ScrollView></View></Modal></View>;
}

/** Record, listen back, redo. Nothing leaves the phone until the screen around it saves. */
export function useMic(max = 1800) {
  const rec = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY!, isMeteringEnabled: true }), s = useAudioRecorderState(rec, 200);
  const start = async () => {
    if (!(await requestRecordingPermissionsAsync()).granted) return problem("Elora can't use your microphone. Allow it in your phone's settings.");
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }); await rec.prepareToRecordAsync(); rec.record({ forDuration: max });
  };
  const stop = async (): Promise<Picked | null> => { const long = s.durationMillis > 700; if (s.isRecording) await rec.stop(); await setAudioModeAsync({ allowsRecording: false }); return long && rec.uri ? { uri: rec.uri, type: "audio/mp4", name: "Voice message.m4a" } : null; };
  return { start, stop, recording: s.isRecording, seconds: s.durationMillis / 1000, level: Math.max(0, Math.min(1, ((s.metering ?? -60) + 60) / 60)) };
}
export function Recorder({ value, onChange, max }: { value: Picked | null; onChange: (p: Picked | null) => void; max?: number }) {
  const m = useMic(max), c = useC();
  if (value) return <Card tone="sunken"><Clip url={value.uri} /><Button small tone="soft" icon={RotateCcw} title="Redo" onPress={() => onChange(null)} style={{ alignSelf: "flex-start" }} /></Card>;
  return m.recording ? <Row style={{ backgroundColor: c.sunken, borderRadius: 18, padding: 12 }}><View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: c.error, transform: [{ scale: 1 + m.level * 0.8 }], marginLeft: 8 }} /><T style={{ flex: 1 }}>{duration(m.seconds)}</T><Button small icon={Square} title="Stop" onPress={async () => onChange(await m.stop())} /></Row> : <Button tone="soft" icon={Mic} title="Record" onPress={m.start} />;
}

/** How two people connect, drawn as the small piece of family tree between them, so the label can be checked rather than trusted. */
export function Path({ r }: { r: Relationship }) {
  const c = useC(), t = useT(), router = useRouter(), [room, setRoom] = useState(0), tree = connection(r.path, room || undefined);
  return <View style={{ gap: 11 }} onLayout={(e) => setRoom(e.nativeEvent.layout.width)}><T>{r.explanation}{r.native_label ? ` · ${r.native_label}` : ""}</T><ScrollView horizontal persistentScrollbar><View style={{ width: tree.width, height: tree.height + 14 }}>
    <Svg width={tree.width} height={tree.height} style={{ position: "absolute" }} pointerEvents="none">{tree.lines.map((l, i) => <Line key={i} d={l.d} fill="none" stroke={l.couple ? brand.turmeric : c.fill} strokeWidth={l.couple ? 3 : 2.5} strokeLinejoin="round" />)}{tree.lines.map((l, i) => l.couple && <Flower key={`f${i}`} x={l.couple.x} y={l.couple.y} size={16} />)}</Svg>
    {r.path.map((s, i) => { const at = tree.at[i]!; return <Pressable key={s.person.id} accessibilityRole="link" onPress={() => router.push(go(i ? `/people/${s.person.id}` : "/profile"))} style={{ position: "absolute", left: at.x - tree.column / 2, top: at.y - LINK.face / 2 - 3, width: tree.column, alignItems: "center" }}><View style={{ borderRadius: 40, borderWidth: 3, borderColor: c.surface, backgroundColor: c.surface }}><Avatar id={s.person.id} name={s.person.name} url={s.person.avatar_url} size={LINK.face} faded={s.person.is_deceased} /></View><T size={15} weight={600} lines={1}>{i === 0 ? t("You") : s.person.name.split(" ")[0]}</T>{!!s.step && <T size={14.5} color="muted">{s.step}</T>}</Pressable>; })}</View></ScrollView>
    {r.verified && <Row gap={6}><BadgeCheck size={18} color={c.success} /><T size={15} color="muted">Every step confirmed by family</T></Row>}</View>;
}

export function BriefItems({ person, compact }: { person?: string | null; compact?: boolean }) {
  const q = useBriefing(person), c = useC(), router = useRouter();
  return <Loaded query={q} loading={<Skeleton height={60} />}>{(b) => !b.enabled ? <T color="muted">Briefings are off for {b.person_name}.</T> : !b.items.length ? <T color="muted">Nothing particular to bring up. Just say hello.</T> : <View style={{ gap: 9 }}>{b.items.slice(0, compact ? 3 : 5).map((i) => <Pressable key={i.source_id + i.kind} accessibilityRole="link" onPress={compact ? undefined : () => router.push(go(i.link))}><Row gap={10} style={{ alignItems: "flex-start" }}><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: brand.turmeric, marginTop: 9 }} /><View style={{ flex: 1 }}><T>{i.text}</T>{!compact && <T size={15} color="muted">{["EVENT", "BIRTHDAY"].includes(i.kind) ? "Coming up" : `${sentence(i.kind)}${i.when ? ` · ${ago(i.when)}` : ""}`}{i.inferred ? " · April noted this from a call" : ""}</T>}</View></Row></Pressable>)}</View>}</Loaded>;
}
/** Opens the private briefing first; calling is always one tap away. */
export function CallSheet({ open, onClose, user, conversation, title }: { open: boolean; onClose: () => void; user?: { id: string; name: string; person_id?: string | null }; conversation?: string; title?: string }) {
  const [busy, setBusy] = useState(false), family = useInFamily(user?.person_id);
  const call = async (kind: "AUDIO" | "VIDEO") => { setBusy(true); try { const id = conversation ?? (await openDirect(user!.id)).id; onClose(); void startCall(id, kind); } catch { problem("The call couldn't start. Try again."); } finally { setBusy(false); } };
  return <Sheet open={open} onClose={onClose} title={`Call ${user?.name ?? title}`}>{open && family && user?.person_id && <Card tone="tint"><Row gap={9}><Sparkle size={26} /><H size={18}>Before you call</H></Row><BriefItems person={user.person_id} /><T size={15} color="muted">Only you can see this.</T></Card>}<Button icon={Phone} title="Voice call" busy={busy} onPress={() => call("AUDIO")} /><Button icon={VideoIcon} tone="soft" title="Video call" disabled={busy} onPress={() => call("VIDEO")} /></Sheet>;
}
export function PersonActions({ person }: { person: PersonCard }) {
  const me = useMe().data, router = useRouter(), [calling, setCalling] = useState(false), chat = useAct(() => openDirect(person.user_id!), { refresh: [["conversations"]], onDone: (c) => router.push(go(`/messages/${c.id}`)) });
  if (!person.user_id || person.user_id === me?.id) return null;
  return <Row><Button icon={Phone} title="Call" style={{ flex: 1 }} onPress={() => setCalling(true)} /><Button icon={MessageCircle} tone="soft" title="Message" style={{ flex: 1 }} busy={chat.isPending} onPress={() => chat.mutate(undefined)} /><CallSheet open={calling} onClose={() => setCalling(false)} user={{ id: person.user_id, name: person.name, person_id: person.id }} /></Row>;
}

/** April only ever suggests. Nothing is sent, scheduled or dialled until this card is confirmed. */
export function ProposalCard({ p }: { p: Proposal }) {
  const router = useRouter(), person = useTree().data?.nodes.find((n) => n.id === p.person_id || (p.user_id && n.user_id === p.user_id)), who = person?.name.split(" ")[0];
  const [text, setText] = useState(p.text ?? ""), [due, setDue] = useState(p.due_at ? new Date(p.due_at) : new Date(Date.now() + 86_400_000)), [done, setDone] = useState<string | null>(null), [calling, setCalling] = useState(false), c = useC();
  const act = useAct(async () => {
    if (p.action === "CREATE_REMINDER") { const at = due.toISOString(); await saveReminder({ text: text.trim(), due_at: at, person_id: p.person_id ?? null }, p.reminder_id); return `${p.reminder_id ? "Reminder changed to" : "Reminder set for"} ${dayLabel(at)} at ${clock(at)}`; }
    const chat = await openDirect(p.user_id!);
    await ok(api.POST("/api/v1/conversations/{conversation_id}/messages", { params: { path: { conversation_id: chat.id } }, body: { client_id: randomId(), body: text.trim(), media_ids: [], voice: false } })); return "Sent";
  }, { refresh: [["reminders"], ["conversations"], ["messages"]], onDone: setDone });
  if (done) return <Row gap={7}><Check size={20} color={c.success} /><T weight={600} live style={{ flexShrink: 1 }}>{done}</T>{p.action === "CREATE_REMINDER" && <Button small tone="quiet" title="See all" onPress={() => router.push(go("/april/reminders"))} />}</Row>;
  return <Card tone="tint"><H size={18}>{p.title}</H>
    {p.action === "CREATE_REMINDER" && <><Input accessibilityLabel="Reminder" value={text} onChangeText={setText} maxLength={300} /><DateField label="When" value={due} onChange={setDue} time /><Button icon={AlarmClock} title={p.reminder_id ? "Change reminder" : "Set reminder"} busy={act.isPending} disabled={!text.trim()} onPress={() => act.mutate(undefined)} /></>}
    {p.action === "SEND_MESSAGE" && (p.user_id ? <><Input accessibilityLabel="Message" multiline value={text} onChangeText={setText} maxLength={2000} /><Button icon={Send} title={who ? `Send to ${who}` : "Send"} busy={act.isPending} disabled={!text.trim()} onPress={() => act.mutate(undefined)} /></> : <T>They aren't on Elora yet, so there's no one to send this to.</T>)}
    {p.action === "START_CALL" && (p.user_id ? <><Button icon={Phone} title={`Call ${who ?? ""}`} onPress={() => setCalling(true)} /><CallSheet open={calling} onClose={() => setCalling(false)} user={{ id: p.user_id, name: person?.name ?? "them", person_id: p.person_id }} /></> : <T>They aren't on Elora yet, so you can't call them here.</T>)}
    {p.action === "START_REHEARSAL" && <Button icon={Drama} title="Rehearse" onPress={() => router.push({ pathname: "/rehearse", params: { scenario: text, person: p.person_id ?? "" } } as Href)} />}</Card>;
}
export interface Target { target_type: "USER" | "POST" | "COMMENT" | "MESSAGE" | "STORY"; target_id: string }
export function ReportSheet({ target, onClose }: { target: Target | null; onClose: () => void }) {
  const [reason, setReason] = useState(""), send = useAct(() => ok(api.POST("/api/v1/reports", { body: { ...target!, reason } })), { done: "Report sent", onDone: () => { setReason(""); onClose(); } });
  return <Sheet open={!!target} onClose={onClose} title="Report this" intro="Your report is private. The person isn't told."><Field label="What's wrong?"><Input multiline value={reason} onChangeText={setReason} maxLength={500} /></Field><Button title="Send report" busy={send.isPending} disabled={reason.trim().length < 3} onPress={() => send.mutate(undefined)} /></Sheet>;
}
export const hair = StyleSheet.hairlineWidth;
/** The other sections of a place, as on the web: the first is the one you're in. */
export function Sections({ here, others }: { here: string; others: readonly (readonly [string, string])[] }) {
  const c = useC(), t = useT(), router = useRouter();
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0, minHeight: 47, borderBottomWidth: 1, borderBottomColor: c.line }} contentContainerStyle={{ gap: 24, paddingHorizontal: 20 }}><View style={{ minHeight: 46, justifyContent: "center", borderBottomWidth: 3, borderBottomColor: c.fill }}><T weight={600}>{t(here)}</T></View>{others.map(([name, to]) => <Pressable key={to} accessibilityRole="link" onPress={() => router.push(go(to))} style={{ minHeight: 46, justifyContent: "center", borderBottomWidth: 3, borderBottomColor: "transparent" }}><T weight={600} color="muted">{t(name)}</T></Pressable>)}</ScrollView>;
}
