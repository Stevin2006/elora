"use client";
import type { Call, CallScope, Me } from "@elora/shared-types";
import { Track, type Participant } from "livekit-client";
import { Circle, Lightbulb, Mic, MicOff, Minimize2, Phone, PhoneOff, Square, Video, VideoOff, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { whoseSide, applyCall, declineCall, hangUp, joinCall, startCall, syncCall, toggleCamera, toggleMic, useCall } from "@/lib/call";
import { api, failed, ok, openDirect, useInFamily } from "@/lib/data";
import { duration } from "@/lib/format";
import { useLive } from "@/lib/live";
import { BriefingCard, BriefingList, useBriefing } from "./briefing";
import { Avatar, Button, Dialog, Toggle } from "./ui";

export function CallLayer({ me }: { me: Me }) {
  const signal = useLive((s) => s.callSignal), status = useLive((s) => s.status);
  const { call, incoming, minimised } = useCall();
  useEffect(() => { if (signal) void syncCall(signal.id, me.id); }, [signal, me.id]);
  useEffect(() => { // catches a call that started ringing before this page opened
    if (status !== "online") return;
    ok(api.GET("/api/v1/calls", { params: { query: { limit: 3 } } })).then((p) => p.items.filter((c) => ["RINGING", "ACTIVE"].includes(c.status)).forEach((c) => syncCall(c.id, me.id))).catch(() => null);
  }, [status, me.id]);
  useEffect(() => {
    if (!call) return;
    const leave = () => { void hangUp(); };
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [call]);
  return <>{incoming && !call && <Incoming call={incoming} />}{call && (minimised ? <Pill call={call} /> : <InCall call={call} me={me} />)}</>;
}

/** Two soft notes, repeated. Browsers may block it until the page has been clicked; the screen still shows. */
function useRing() {
  useEffect(() => {
    const ctx = new AudioContext();
    const ring = () => [523, 659].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), at = ctx.currentTime + i * 0.28;
      o.frequency.value = f; o.connect(g).connect(ctx.destination);
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.12, at + 0.04); g.gain.exponentialRampToValueAtTime(0.001, at + 0.6);
      o.start(at); o.stop(at + 0.65);
    });
    ring();
    const t = setInterval(ring, 2200);
    return () => { clearInterval(t); void ctx.close(); };
  }, []);
}
function Incoming({ call }: { call: Call }) {
  useRing();
  const from = call.participants.find((p) => p.user.id === call.initiated_by)?.user;
  const [busy, setBusy] = useState(false);
  return (
    <div role="alertdialog" aria-label={`${from?.name ?? call.title} is calling`} className="fixed inset-0 z-[60] grid place-content-center justify-items-center gap-3 bg-night p-6 text-center text-white">
      <Rings><Avatar id={from?.id ?? call.id} name={from?.name ?? call.title} url={from?.avatar_url} size={148} /></Rings>
      <h2 className="mt-8 text-[2.2rem]">{from?.name ?? call.title}</h2>
      <p className="text-lg text-white/75">{from?.relationship ? `Your ${from.relationship.label} · ` : ""}{call.kind === "VIDEO" ? "Video call" : "Voice call"}</p>
      <div className="mt-12 flex gap-16">
        <Round label="Decline" icon={PhoneOff} className="bg-[#d92d20]" onClick={() => declineCall(call.id)} big />
        <Round label="Answer" icon={call.kind === "VIDEO" ? Video : Phone} className="bg-[#1e7b4a]" disabled={busy} onClick={() => { setBusy(true); void joinCall(call.id); }} big autoFocus />
      </div>
    </div>
  );
}
const Rings = ({ children }: { children: React.ReactNode }) => (
  <div className="relative grid place-items-center">{[0, 1].map((i) => <span key={i} aria-hidden className="absolute size-full rounded-full bg-turmeric/30 animate-ping" style={{ animationDuration: "2.6s", animationDelay: `${i * 0.9}s` }} />)}<div className="relative">{children}</div></div>
);
function Round({ label, icon: Icon, big, className, ...p }: React.ComponentProps<"button"> & { label: string; icon: LucideIcon; big?: boolean }) {
  return (
    <span className="grid justify-items-center gap-2 text-[0.95rem]">
      <button type="button" aria-label={label} {...p} className={cn("grid place-items-center rounded-full bg-white/14 text-white transition-[background,transform] hover:bg-white/24 active:scale-95 disabled:opacity-50", big ? "size-18" : "size-14", className)}><Icon className={big ? "size-8" : "size-6"} aria-hidden /></button>
      <span aria-hidden className="text-white/75">{label}</span>
    </span>
  );
}
function useElapsed(from: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return from ? duration(Math.max(0, (now - Date.parse(from)) / 1000)) : "";
}
const useStatus = (call: Call) => {
  const phase = useCall((s) => s.phase), elapsed = useElapsed(call.answered_at);
  return phase === "connecting" ? "Connecting…" : phase === "ringing" ? "Ringing…" : phase === "reconnecting" ? "Reconnecting…" : elapsed;
};
function Pill({ call }: { call: Call }) {
  const status = useStatus(call);
  return (
    <div className="fixed right-4 top-16 z-[55] flex items-center gap-1 rounded-full bg-night p-1.5 text-white shadow-lift lg:top-4">
      <button type="button" className="flex min-h-11 items-center gap-2 rounded-full px-4 font-semibold hover:bg-white/10" onClick={() => useCall.setState({ minimised: false })}>{call.title} <span className="tabular-nums text-white/70">{status}</span><span className="sr-only">Return to call</span></button>
      <button type="button" aria-label="End call" onClick={hangUp} className="grid size-11 place-items-center rounded-full bg-[#d92d20]"><PhoneOff className="size-5" aria-hidden /></button>
    </div>
  );
}

function InCall({ call, me }: { call: Call; me: Me }) {
  const { room, mic, camera, phase } = useCall();
  useCall((s) => s.tick);
  const status = useStatus(call);
  const [asking, setAsking] = useState(false), [topics, setTopics] = useState(true);
  const others = call.participants.filter((p) => p.user.id !== me.id && ["JOINED", "RINGING"].includes(p.status));
  const direct = call.participants.length === 2 ? others[0]?.user : undefined;
  const brief = useBriefing(useInFamily(direct?.person_id) ? direct?.person_id : null);
  const rec = call.recording;
  const needsMe = rec.requested && rec.waiting_for.includes(me.id);
  const participant = (id: string): Participant | undefined => id === me.id ? room?.localParticipant : room?.remoteParticipants.get(id);
  return (
    <div role="dialog" aria-label={`Call with ${call.title}`} className="fixed inset-0 z-[55] flex flex-col bg-night text-white">
      <header className="flex items-center gap-3 px-4 py-3">
        <button type="button" aria-label="Minimise call" onClick={() => useCall.setState({ minimised: true })} className="grid size-11 place-items-center rounded-full hover:bg-white/10"><Minimize2 className="size-5" aria-hidden /></button>
        <div className="min-w-0 flex-1"><p className="truncate font-semibold">{call.title}</p><p role="status" className="tabular-nums text-white/70">{status}</p></div>
        {rec.requested && <span role="status" className={cn("flex items-center gap-2 rounded-full px-3 py-1.5 text-[0.95rem] font-medium", rec.active ? "bg-[#d92d20]" : "bg-white/14")}><Circle className="size-3" fill="currentColor" aria-hidden />{rec.active ? "Recording" : "Waiting for everyone to agree"}</span>}
      </header>
      {!rec.active && !!whoseSide(call, me.id) && <p role="status" className="mx-4 flex flex-wrap items-center gap-x-3 rounded-control bg-white/10 px-4 py-2 text-[0.95rem]">{whoseSide(call, me.id)}{rec.by_choice.includes(me.id) && <button type="button" className="min-h-9 font-semibold underline underline-offset-4" onClick={() => ok(api.PUT("/api/v1/calls/{call_id}/consent", { params: { path: { call_id: call.id } }, body: { scopes: [] } })).then(applyCall, failed)}>Not this call</button>}</p>}
      <div className={cn("grid min-h-0 flex-1 gap-3 p-3", others.length + (camera ? 1 : 0) > 1 ? "sm:grid-cols-2" : "")}>
        {others.map((p) => <Tile key={p.user.id} name={p.user.name} id={p.user.id} url={p.user.avatar_url} participant={participant(p.user.id)} note={p.status === "RINGING" ? "Ringing" : undefined} solo={others.length === 1 && !camera} />)}
        {camera && <Tile name="You" id={me.id} url={me.avatar_url} participant={participant(me.id)} mirror />}
      </div>
      {direct && topics && !!brief.data?.items.length && (
        <aside aria-label="Things to ask about" className="mx-auto w-[min(34rem,calc(100%-1.5rem))] rounded-card bg-surface p-3 text-text">
          <div className="flex items-center justify-between pl-2"><p className="font-semibold">Things to ask about</p><Button size="sm" tone="quiet" onClick={() => setTopics(false)}>Hide</Button></div><BriefingList b={brief.data} compact />
        </aside>
      )}
      <footer className="flex flex-wrap items-start justify-center gap-4 px-4 pb-8 pt-4 sm:gap-6">
        <Round label={mic ? "Mute" : "Unmute"} aria-pressed={!mic} icon={mic ? Mic : MicOff} onClick={toggleMic} className={mic ? "" : "bg-white text-night hover:bg-white/90"} />
        {call.kind === "VIDEO" && <Round label={camera ? "Camera off" : "Camera on"} icon={camera ? Video : VideoOff} onClick={toggleCamera} className={camera ? "" : "bg-white text-night hover:bg-white/90"} />}
        {direct && !topics && <Round label="Topics" icon={Lightbulb} onClick={() => setTopics(true)} />}
        {rec.requested ? <Round label="Stop recording" icon={Square} onClick={() => ok(api.DELETE("/api/v1/calls/{call_id}/recording", { params: { path: { call_id: call.id } } })).then(applyCall, failed)} />
          : <Round label="Record" icon={Circle} disabled={phase !== "live"} onClick={() => setAsking(true)} />}
        <Round label="End" icon={PhoneOff} onClick={hangUp} className="bg-[#d92d20] hover:bg-[#b42318]" />
      </footer>
      <AskToRecord open={asking} onClose={() => setAsking(false)} call={call} />
      <ConsentDialog key={String(rec.requested)} call={call} open={needsMe} me={me.id} />
    </div>
  );
}
function Tile({ name, id, url, participant, note, mirror, solo }: { name: string; id: string; url?: string | null; participant?: Participant; note?: string; mirror?: boolean; solo?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const pub = participant?.getTrackPublication(Track.Source.Camera);
  const track = pub && !pub.isMuted ? pub.videoTrack : undefined;
  useEffect(() => { const el = ref.current; if (!track || !el) return; track.attach(el); return () => { track.detach(el); }; }, [track]);
  const muted = participant && !participant.isMicrophoneEnabled;
  return (
    <figure className={cn("relative grid min-h-0 place-items-center overflow-hidden rounded-card", !solo && "bg-white/6", participant?.isSpeaking && "ring-3 ring-turmeric")}>
      {track ? <video ref={ref} autoPlay playsInline muted={mirror} className={cn("size-full object-cover", mirror && "-scale-x-100")} />
        : <div className={cn("rounded-full transition-shadow duration-300", participant?.isSpeaking && "shadow-[0_0_0_14px_rgb(223_160_19/.35)]")}><Avatar id={id} name={name} url={url} size={solo ? 168 : 104} /></div>}
      <figcaption className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-full bg-black/45 px-3 py-1 text-[0.95rem]">{muted && <MicOff className="size-4" aria-label="Muted" />}{name}{note && ` · ${note}`}</figcaption>
    </figure>
  );
}
function AskToRecord({ open, onClose, call }: { open: boolean; onClose: () => void; call: Call }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onClose={onClose} title="Ask to record this call?" description="Everyone in the call is asked first. Nothing is captured until each person agrees, and anyone can stop it.">
      <div className="grid gap-4"><p>You'll choose separately whether your words are turned into text and whether April may remember them. Only sound is recorded, never video.</p>
        <Button busy={busy} onClick={async () => { setBusy(true); try { applyCall(await ok(api.POST("/api/v1/calls/{call_id}/recording", { params: { path: { call_id: call.id } }, body: { purpose: "Keep a private transcript and follow-ups" } }))); onClose(); } catch (e) { failed(e); } finally { setBusy(false); } }}>Ask everyone</Button></div>
    </Dialog>
  );
}
const SCOPES: [CallScope, string, string][] = [
  ["AUDIO_RECORDING", "Record my voice", "Only your own microphone, from your own device."],
  ["TRANSCRIPTION", "Turn my words into text", "The transcript is visible to people who were in this call."],
  ["AI_MEMORY", "Let April remember what I said", "April may note follow-ups for you and the others in this call."],
  ["HEALTH_MEMORY", "Include anything about health", "Kept for 90 days, then deleted."],
];
function ConsentDialog({ call, open, me }: { call: Call; open: boolean; me: string }) {
  const [n, setN] = useState(0), [busy, setBusy] = useState(false), [hidden, setHidden] = useState(false);
  const who = call.participants.find((p) => p.user.id === call.recording.requested_by)?.user;
  const send = async (scopes: CallScope[]) => { setBusy(true); try { applyCall(await ok(api.PUT("/api/v1/calls/{call_id}/consent", { params: { path: { call_id: call.id } }, body: { scopes } }))); } catch (e) { failed(e); } finally { setBusy(false); } };
  return (
    <Dialog open={open && !hidden} onClose={() => setHidden(true)} title={who?.id === me ? "What do you agree to?" : `${who?.name ?? "Someone"} would like to record this call`} description="Choose what's all right for you. You can change your mind later in Settings, and that deletes what was kept.">
      <div className="divide-y divide-line">{SCOPES.map(([k, label, hint], i) => <Toggle key={k} label={label} hint={hint} checked={i < n} disabled={i > n} onChange={(v) => setN(v ? i + 1 : i)} />)}</div>
      <div className="mt-5 flex flex-wrap gap-3"><Button className="flex-1" disabled={!n} busy={busy} onClick={() => send(SCOPES.slice(0, n).map((s) => s[0]))}>Agree to {n === 1 ? "this" : "these"}</Button><Button className="flex-1" tone="soft" onClick={() => setHidden(true)}>Don't record me</Button></div>
    </Dialog>
  );
}

/** Opens the private briefing first; calling is always one tap away. */
export function CallSheet({ open, onClose, user, conversationId, title }: { open: boolean; onClose: () => void; user?: { id: string; name: string; person_id?: string | null }; conversationId?: string; title?: string }) {
  const family = useInFamily(user?.person_id);
  const [busy, setBusy] = useState(false);
  const go = async (kind: "AUDIO" | "VIDEO") => {
    setBusy(true);
    try { const id = conversationId ?? (await openDirect(user!.id)).id; onClose(); void startCall(id, kind); /* not awaited: a call declined early can leave its camera waiting, and these buttons with it */ } catch (e) { failed(e); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} title={`Call ${user?.name ?? title}`}>
      <div className="grid gap-5">{family && user?.person_id && <BriefingCard person={user.person_id} />}
        <div className="flex gap-3"><Button icon={Phone} className="flex-1" busy={busy} onClick={() => go("AUDIO")}>Voice call</Button><Button icon={Video} tone="soft" className="flex-1" disabled={busy} onClick={() => go("VIDEO")}>Video call</Button></div></div>
    </Dialog>
  );
}
