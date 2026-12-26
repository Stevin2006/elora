import { brand } from "@elora/design-tokens";
import { duration } from "@elora/core";
import type { Call, CallScope, Me } from "@elora/shared-types";
import { VideoTrack } from "@livekit/react-native";
import { useKeepAwake } from "expo-keep-awake";
import { StatusBar } from "expo-status-bar";
import { Track, type Participant } from "livekit-client";
import { Circle, Lightbulb, Mic, MicOff, Minimize2, Phone, PhoneOff, Square, Video, VideoOff, Volume1, Volume2, type LucideIcon } from "lucide-react-native";
import { useEffect, useState } from "react";
import { BackHandler, Pressable, Vibration, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { whoseSide, applyCall, declineCall, hangUp, joinCall, syncCall, toggleCamera, toggleMic, toggleSpeaker, useCall } from "@/lib/call";
import { api, failed, ok, useBriefing, useInFamily } from "@/lib/data";
import { useLive } from "@/lib/live";
import { BriefItems } from "./parts";
import { Avatar, Button, Card, H, Row, Sheet, T, Toggle } from "./ui";
const white = { color: "#fff" }, soft = { color: "#C9C7D0" };
export function CallLayer({ me }: { me: Me }) {
  const signal = useLive((s) => s.call), status = useLive((s) => s.status), { call, incoming, minimised } = useCall();
  useEffect(() => { if (signal) void syncCall(signal.id, me.id); }, [signal, me.id]);
  useEffect(() => { if (status !== "online") return; void ok(api.GET("/api/v1/calls", { params: { query: { limit: 3 } } })).then((p) => p.items.filter((c) => ["RINGING", "ACTIVE"].includes(c.status)).forEach((c) => void syncCall(c.id, me.id))).catch(() => null); }, [status, me.id]);
  return <>{incoming && !call && <Incoming call={incoming} />}{call && (minimised ? <Pill call={call} /> : <InCall call={call} me={me} />)}</>;
}
const full = { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: brand.night } as const;
function Incoming({ call }: { call: Call }) {
  const from = call.participants.find((p) => p.user.id === call.initiated_by)?.user, edge = useSafeAreaInsets(), [busy, setBusy] = useState(false);
  useKeepAwake();
  useEffect(() => { Vibration.vibrate([0, 700, 900], true); const b = BackHandler.addEventListener("hardwareBackPress", () => true); return () => { Vibration.cancel(); b.remove(); }; }, []);
  return <View accessibilityViewIsModal style={[full, { backgroundColor: brand.night, alignItems: "center", justifyContent: "space-between", paddingTop: edge.top + 90, paddingBottom: edge.bottom + 56 }]}><StatusBar style="light" /><View style={{ alignItems: "center", gap: 10 }}><Avatar id={from?.id ?? call.id} name={from?.name ?? call.title} url={from?.avatar_url} size={140} /><T heading live size={34} weight={700} style={[white, { marginTop: 18, textAlign: "center" }]}>{from?.name ?? call.title}</T><T size={18} style={soft}>{from?.relationship ? `Your ${from.relationship.label} · ` : ""}{call.kind === "VIDEO" ? "Video call" : "Voice call"}</T></View>
    <Row gap={86}><Round big label="Decline" icon={PhoneOff} bg={brand.hangUp} onPress={() => declineCall(call.id)} /><Round big label="Answer" icon={call.kind === "VIDEO" ? Video : Phone} bg={brand.answer} disabled={busy} onPress={() => { setBusy(true); void joinCall(call.id); }} /></Row></View>;
}
function Round({ label, text = label, icon: Icon, onPress, big, bg = "rgba(255,255,255,.14)", fg = "#fff", disabled }: { label: string; text?: string; icon: LucideIcon; onPress: () => unknown; big?: boolean; bg?: string; fg?: string; disabled?: boolean }) {
  const s = big ? 74 : 58;
  return <View style={{ alignItems: "center", gap: 7, width: big ? undefined : 76 }}><Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={() => void onPress()} style={({ pressed }) => ({ width: s, height: s, borderRadius: s / 2, backgroundColor: bg, alignItems: "center", justifyContent: "center", opacity: disabled ? 0.45 : pressed ? 0.75 : 1 })}><Icon size={big ? 32 : 25} color={fg} /></Pressable><T size={14.5} style={[soft, { textAlign: "center" }]}>{text}</T></View>;
}
function useStatus(call: Call) {
  const phase = useCall((s) => s.phase), [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return phase === "connecting" ? "Connecting…" : phase === "ringing" ? "Ringing…" : phase === "reconnecting" ? "Reconnecting…" : call.answered_at ? duration(Math.max(0, (now - Date.parse(call.answered_at)) / 1000)) : "";
}
function Pill({ call }: { call: Call }) { const s = useStatus(call), edge = useSafeAreaInsets(); return <Pressable accessibilityRole="button" accessibilityLabel={`Return to your call with ${call.title}`} onPress={() => useCall.setState({ minimised: false })} style={{ position: "absolute", top: edge.top + 4, alignSelf: "center", backgroundColor: brand.answer, borderRadius: 24, minHeight: 46, paddingHorizontal: 20, justifyContent: "center" }}><T weight={600} style={white}>{call.title} · {s}</T></Pressable>; }
function InCall({ call, me }: { call: Call; me: Me }) {
  const { room, mic, camera, speaker, phase } = useCall(), edge = useSafeAreaInsets(), status = useStatus(call), [asking, setAsking] = useState(false), [topics, setTopics] = useState(true);
  useCall((s) => s.tick); useKeepAwake();
  useEffect(() => { const b = BackHandler.addEventListener("hardwareBackPress", () => { useCall.setState({ minimised: true }); return true; }); return () => b.remove(); }, []);
  const others = call.participants.filter((p) => p.user.id !== me.id && ["JOINED", "RINGING"].includes(p.status)), direct = call.participants.length === 2 ? others[0]?.user : undefined, brief = useBriefing(useInFamily(direct?.person_id) ? direct?.person_id : null), rec = call.recording;
  return <View accessibilityViewIsModal style={[full, { paddingTop: edge.top, paddingBottom: edge.bottom + 14 }]}><StatusBar style="light" />
    <Row style={{ paddingHorizontal: 10 }}><Pressable accessibilityRole="button" accessibilityLabel="Minimise call" onPress={() => useCall.setState({ minimised: true })} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}><Minimize2 size={22} color="#fff" /></Pressable><View style={{ flex: 1 }}><T weight={600} lines={1} style={white}>{call.title}</T><T size={16} style={soft}>{status}</T></View>{rec.requested && <Row gap={7} style={{ backgroundColor: rec.active ? brand.hangUp : "rgba(255,255,255,.14)", borderRadius: 18, paddingHorizontal: 13, paddingVertical: 6 }}><Circle size={11} color="#fff" fill="#fff" /><T live size={15} weight={600} style={white}>{rec.active ? "Recording" : "Waiting for everyone"}</T></Row>}</Row>
    {!rec.active && !!whoseSide(call, me.id) && <Row style={{ marginHorizontal: 14, marginTop: 6, borderRadius: 10, backgroundColor: "rgba(255,255,255,.1)", paddingHorizontal: 14, minHeight: 44 }}><T live size={15.5} style={[white, { flex: 1 }]}>{whoseSide(call, me.id)}</T>{rec.by_choice.includes(me.id) && <Pressable accessibilityRole="button" hitSlop={8} onPress={() => ok(api.PUT("/api/v1/calls/{call_id}/consent", { params: { path: { call_id: call.id } }, body: { scopes: [] } })).then(applyCall, failed)}><T size={15.5} weight={600} style={white}>Not this call</T></Pressable>}</Row>}
    <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", padding: 10, gap: 10 }}>{others.map((p) => <Tile key={p.user.id} id={p.user.id} name={p.user.name} url={p.user.avatar_url} p={room?.remoteParticipants.get(p.user.id)} note={p.status === "RINGING" ? "Ringing" : undefined} half={others.length > 2} />)}{camera && room && <View style={{ position: "absolute", right: 20, bottom: 14, width: 104, height: 150 }}><Tile id={me.id} name="You" p={room.localParticipant} mirror half={false} /></View>}</View>
    {direct && topics && !!brief.data?.items.length && !camera && <Card style={{ marginHorizontal: 14 }}><Row><H size={18} style={{ flex: 1 }}>Things to ask about</H><Button small tone="quiet" title="Hide" onPress={() => setTopics(false)} /></Row><BriefItems person={direct.person_id} compact /></Card>}
    <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8, paddingTop: 16 }}><Round label={mic ? "Mute" : "Unmute"} icon={mic ? Mic : MicOff} bg={mic ? undefined : "#fff"} fg={mic ? undefined : brand.night} onPress={toggleMic} /><Round label="Speaker" icon={speaker ? Volume2 : Volume1} bg={speaker ? "#fff" : undefined} fg={speaker ? brand.night : undefined} onPress={toggleSpeaker} />{call.kind === "VIDEO" && <Round label={camera ? "Camera off" : "Camera on"} icon={camera ? Video : VideoOff} onPress={toggleCamera} />}{direct && !topics && <Round label="Topics" icon={Lightbulb} onPress={() => setTopics(true)} />}
      {rec.requested ? <Round label="Stop recording" text="Stop" icon={Square} onPress={() => ok(api.DELETE("/api/v1/calls/{call_id}/recording", { params: { path: { call_id: call.id } } })).then(applyCall, failed)} /> : <Round label="Record" icon={Circle} disabled={phase !== "live"} onPress={() => setAsking(true)} />}<Round label="End" icon={PhoneOff} bg={brand.hangUp} onPress={hangUp} /></View>
    <AskToRecord open={asking} onClose={() => setAsking(false)} call={call} /><Consent key={String(rec.requested)} call={call} open={rec.requested && rec.waiting_for.includes(me.id)} me={me.id} /></View>;
}
function Tile({ id, name, url, p, note, mirror, half }: { id: string; name: string; url?: string | null; p?: Participant; note?: string; mirror?: boolean; half: boolean }) {
  const pub = p?.getTrackPublication(Track.Source.Camera), on = p && pub?.track && !pub.isMuted;
  return <View style={{ flexGrow: 1, flexBasis: half ? "46%" : "100%", minHeight: half ? 170 : undefined, borderRadius: 18, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: on ? "#000" : undefined, borderWidth: 3, borderColor: p?.isSpeaking ? brand.turmeric : "transparent" }}>{on ? <VideoTrack trackRef={{ participant: p, publication: pub, source: Track.Source.Camera }} mirror={mirror} style={{ width: "100%", height: "100%" }} objectFit="cover" /> : <Avatar id={id} name={name} url={url} size={half ? 92 : mirror ? 60 : 156} />}{!mirror && <Row gap={5} style={{ position: "absolute", bottom: 10, left: 10, backgroundColor: "rgba(0,0,0,.45)", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 3 }}>{p && !p.isMicrophoneEnabled && <MicOff size={15} color="#fff" accessibilityLabel="Muted" />}<T size={15} style={white}>{name}{note ? ` · ${note}` : ""}</T></Row>}</View>;
}
function AskToRecord({ open, onClose, call }: { open: boolean; onClose: () => void; call: Call }) {
  const [busy, setBusy] = useState(false);
  return <Sheet open={open} onClose={onClose} title="Ask to record this call?" intro="Everyone in the call is asked first. Nothing is captured until each person agrees, and anyone can stop it."><T>You'll choose separately whether your words are turned into text and whether April may remember them. Only sound is recorded, never video.</T><Button title="Ask everyone" busy={busy} onPress={async () => { setBusy(true); try { applyCall(await ok(api.POST("/api/v1/calls/{call_id}/recording", { params: { path: { call_id: call.id } }, body: { purpose: "Keep a private transcript and follow-ups" } }))); onClose(); } catch (e) { failed(e); } finally { setBusy(false); } }} /></Sheet>;
}
const SCOPES: [CallScope, string, string][] = [["AUDIO_RECORDING", "Record my voice", "Only your own microphone, from your own phone."], ["TRANSCRIPTION", "Turn my words into text", "The transcript is visible to people who were in this call."], ["AI_MEMORY", "Let April remember what I said", "April may note follow-ups for you and the others in this call."], ["HEALTH_MEMORY", "Include anything about health", "Kept for 90 days, then deleted."]];
function Consent({ call, open, me }: { call: Call; open: boolean; me: string }) {
  const [n, setN] = useState(0), [busy, setBusy] = useState(false), [hidden, setHidden] = useState(false), who = call.participants.find((p) => p.user.id === call.recording.requested_by)?.user;
  return <Sheet open={open && !hidden} onClose={() => setHidden(true)} title={who?.id === me ? "What do you agree to?" : `${who?.name ?? "Someone"} would like to record this call`} intro="Choose what's all right for you. You can change your mind later, and that deletes what was kept."><View>{SCOPES.map(([k, label, hint], i) => <Toggle key={k} label={label} hint={hint} value={i < n} disabled={i > n} onChange={(v) => setN(v ? i + 1 : i)} />)}</View><Button title={n === 1 ? "Agree to this" : "Agree to these"} disabled={!n} busy={busy} onPress={async () => { setBusy(true); try { applyCall(await ok(api.PUT("/api/v1/calls/{call_id}/consent", { params: { path: { call_id: call.id } }, body: { scopes: SCOPES.slice(0, n).map((s) => s[0]) } }))); } catch (e) { failed(e); } finally { setBusy(false); } }} /><Button tone="soft" title="Don't record me" onPress={() => setHidden(true)} /></Sheet>;
}
