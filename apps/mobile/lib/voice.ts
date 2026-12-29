import type { Proposal, Source } from "@elora/shared-types";
import { AudioModule, requestRecordingPermissionsAsync, setAudioModeAsync, type AudioStream } from "expo-audio";
import { AudioContext, type AudioBufferSourceNode } from "react-native-audio-api";
import { create } from "zustand";
import { accessToken, API_URL } from "./session";
export type VoiceState = "OFF" | "IDLE" | "LISTENING" | "USER_SPEAKING" | "THINKING" | "ASSISTANT_SPEAKING" | "INTERRUPTED" | "RECONNECTING" | "ENDED";
export interface Turn { id: number; me: string; april: string; sources: Source[] }
interface S { state: VoiceState; partial: string; turns: Turn[]; proposal: Proposal | null; error: string | null; muted: boolean; level: number; session: string | null }
const start: S = { state: "OFF", partial: "", turns: [], proposal: null, error: null, muted: false, level: 0, session: null };
export const useVoice = create<S>(() => start);
const set = useVoice.setState, get = useVoice.getState, RATE = 16_000;

let ws: WebSocket | null = null, mic: AudioStream | null = null, ctx: AudioContext | null = null, timer: ReturnType<typeof setInterval> | undefined, cancelled = 0;
let play = { gen: 0, next: 0, began: 0, nodes: new Set<AudioBufferSourceNode>() };
function hush() { play.nodes.forEach((n) => { try { n.stop(); } catch { /* already ended */ } }); play.nodes.clear(); play.next = 0; }
function enqueue(gen: number, pcm: Int16Array) {
  if (!ctx || gen <= cancelled || !pcm.length) return;
  if (gen !== play.gen) { hush(); play = { gen, next: 0, began: 0, nodes: new Set() }; }
  const buf = ctx.createBuffer(1, pcm.length, 24_000);
  buf.copyToChannel(Float32Array.from(pcm, (v) => v / 0x8000), 0);
  const node = ctx.createBufferSource(), at = Math.max(ctx.currentTime + 0.05, play.next); node.buffer = buf; node.connect(ctx.destination);
  if (!play.began) play.began = at;
  node.start(at); play.next = at + buf.duration; play.nodes.add(node); node.onended = () => { play.nodes.delete(node); };
}
const speaking = () => !!ctx && ctx.currentTime < play.next + 0.5;
/** Some phones ignore the rate we ask for, so convert if needed. */
function at16k(data: ArrayBuffer, rate: number) {
  const from = new Int16Array(data);
  if (rate === RATE) return from;
  const step = rate / RATE, to = new Int16Array(Math.floor(from.length / step));
  for (let i = 0; i < to.length; i++) { const p = i * step, a = Math.floor(p), b = Math.min(a + 1, from.length - 1); to[i] = from[a]! + (from[b]! - from[a]!) * (p - a); }
  return to;
}
/** Someone who goes on before April answers gets one question, not the same words twice. */
const soFar = (turns: Turn[], text: string) => { const l = turns.at(-1); return l && !l.april && text.startsWith(l.me) ? turns.slice(0, -1) : turns; };
const send = (m: unknown) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
/** What the talk is about: April by default, a disagreement, or a rehearsal with a simulated partner. */
export type About = { topic?: "RECONNECT" | "REHEARSAL"; person_id?: string | null; session_id?: string };
export async function openVoice(language: string, about: About = {}) {
  closeVoice(); set({ ...start, state: "IDLE" });
  const allowed = await requestRecordingPermissionsAsync();
  if (!allowed.granted) return set({ state: "OFF", error: "April can't hear you without your microphone. Allow it in your phone's settings and try again." });
  let token: string | null;
  try { await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }); token = await accessToken(); } catch { return set({ state: "OFF", error: "April can't be reached right now. Check your connection and try again." }); }
  if (get().state !== "IDLE") return; // closed while we were asking
  ctx = new AudioContext();
  const sock = (ws = new WebSocket(API_URL.replace(/^http/, "ws") + "/ws/april-voice")), stream = (mic = new AudioModule.AudioStream({ sampleRate: RATE, channels: 1, encoding: "int16" }));
  sock.binaryType = "arraybuffer";
  sock.onopen = () => { sock.send(JSON.stringify({ token, language, ...about })); stream.start().catch(() => { set({ error: "The microphone couldn't start. Close any app that is using it and try again." }); sock.close(); }); };
  // Speakers feed back into the microphone on many phones, so April isn't listened to while she speaks. Silence keeps the stream's timing.
  stream.addListener("audioStreamBuffer", (b) => {
    const pcm = at16k(b.data, b.sampleRate), quiet = get().muted || speaking() || get().state === "ASSISTANT_SPEAKING";
    set({ level: quiet ? 0 : Math.min(1, pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0) / 16_000) });
    if (sock.readyState === WebSocket.OPEN && !get().muted && !["IDLE", "ENDED"].includes(get().state)) sock.send((quiet ? new Int16Array(pcm.length) : pcm).slice().buffer);
  });
  sock.onmessage = (e) => {
    if (typeof e.data !== "string") return enqueue(new DataView(e.data).getUint32(0, true), new Int16Array(e.data.slice(4)));
    const m = JSON.parse(e.data), last = () => get().turns.at(-1);
    if (m.type === "state") set({ state: m.state });
    else if (m.type === "ready") set({ session: m.session_id });
    else if (m.type === "partial") set({ partial: m.text });
    else if (m.type === "final") set((s) => ({ partial: "", proposal: null, error: null, turns: [...soFar(s.turns, m.text), { id: (s.turns.at(-1)?.id ?? 0) + 1, me: m.text, april: "", sources: [] }] }));
    else if (m.type === "reply") set((s) => ({ turns: s.turns.map((t) => (t === last() ? { ...t, april: t.april + m.delta } : t)) }));
    else if (m.type === "reply_done") set((s) => ({ turns: s.turns.map((t) => (t === last() ? { ...t, sources: m.sources } : t)) }));
    else if (m.type === "proposal") set({ proposal: m.proposal });
    else if (m.type === "stop_audio") { cancelled = m.generation; hush(); }
    else if (m.type === "error") set({ error: m.message });
  };
  sock.onclose = () => { if (ws === sock) { ws = null; set((s) => ({ state: "ENDED", error: s.error ?? (s.state === "ENDED" ? null : "The connection dropped. Start again when you're ready.") })); release(); } };
  timer = setInterval(() => { if (ctx && play.began && ctx.currentTime > play.began) send({ type: "played", generation: play.gen, ms: Math.round((Math.min(ctx.currentTime, play.next) - play.began) * 1000) }); }, 150);
}
export const interruptVoice = () => { cancelled = play.gen; hush(); send({ type: "interrupt" }); };
export const muteVoice = () => set((s) => ({ muted: !s.muted }));
function release() {
  clearInterval(timer); hush();
  try { mic?.stop(); mic?.release(); } catch { /* it never started */ }
  mic = null; void ctx?.close().catch(() => null); ctx = null; play = { gen: 0, next: 0, began: 0, nodes: new Set() }; cancelled = 0;
  void setAudioModeAsync({ allowsRecording: false }).catch(() => null);
}
export function closeVoice() { const s = ws; ws = null; if (s?.readyState === WebSocket.OPEN) s.send(JSON.stringify({ type: "end" })); s?.close(); if (s || mic || ctx) release(); set({ state: "OFF", level: 0, partial: "" }); }
