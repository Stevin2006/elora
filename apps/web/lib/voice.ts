import type { Proposal, Source } from "@elora/shared-types";
import { create } from "zustand";
import { accessToken, API_URL } from "./session";
export type VoiceState = "OFF" | "IDLE" | "LISTENING" | "USER_SPEAKING" | "THINKING" | "ASSISTANT_SPEAKING" | "INTERRUPTED" | "RECONNECTING" | "ENDED";
export interface Turn { id: number; me: string; april: string; sources: Source[] }
interface S { state: VoiceState; partial: string; turns: Turn[]; proposal: Proposal | null; error: string | null; muted: boolean; level: number; session: string | null }
const start: S = { state: "OFF", partial: "", turns: [], proposal: null, error: null, muted: false, level: 0, session: null };
export const useVoice = create<S>(() => start);
const set = useVoice.setState, get = useVoice.getState;

/** Someone who goes on before April answers gets one question, not the same words twice. */
const soFar = (turns: Turn[], text: string) => { const l = turns.at(-1); return l && !l.april && text.startsWith(l.me) ? turns.slice(0, -1) : turns; };
let ws: WebSocket | null = null, mic: MediaStream | null = null, ctx: AudioContext | null = null, timer: ReturnType<typeof setInterval> | undefined;
/** Everything scheduled for one reply. Stopping it is immediate because audio is played in short pieces. */
let play = { gen: 0, next: 0, began: 0, nodes: new Set<AudioBufferSourceNode>() };
let cancelled = 0;
function hush() { play.nodes.forEach((n) => { try { n.stop(); } catch { /* already ended */ } }); play.nodes.clear(); play.next = 0; }
function enqueue(gen: number, pcm: Int16Array) {
  if (!ctx || gen <= cancelled) return; // late audio from a reply the user already interrupted
  if (gen !== play.gen) { hush(); play = { gen, next: 0, began: 0, nodes: new Set() }; }
  const buf = ctx.createBuffer(1, pcm.length, 24_000), ch = buf.getChannelData(0);
  for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i]! / 0x8000;
  const node = ctx.createBufferSource(); node.buffer = buf; node.connect(ctx.destination);
  const at = Math.max(ctx.currentTime + 0.03, play.next);
  if (!play.began) play.began = at;
  node.start(at); play.next = at + buf.duration; play.nodes.add(node); node.onended = () => play.nodes.delete(node);
}
const send = (m: unknown) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
/** What the talk is about: April by default, a disagreement, or a rehearsal with a simulated partner. */
export type About = { topic?: "RECONNECT" | "REHEARSAL"; person_id?: string | null; session_id?: string };
export async function openVoice(language: string, about: About = {}) {
  closeVoice(); set({ ...start, state: "IDLE" });
  try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch { return set({ state: "OFF", error: "April can't hear you without your microphone. Allow it in your browser's site settings and try again." }); }
  ctx = new AudioContext(); await ctx.audioWorklet.addModule("/pcm-worklet.js"); await ctx.resume();
  const node = new AudioWorkletNode(ctx, "pcm-capture"), meter = ctx.createAnalyser(), bytes = new Uint8Array(256), src = ctx.createMediaStreamSource(mic);
  src.connect(node); src.connect(meter);
  const token = await accessToken(), sock = (ws = new WebSocket(API_URL.replace(/^http/, "ws") + "/ws/april-voice"));
  sock.binaryType = "arraybuffer";
  sock.onopen = () => sock.send(JSON.stringify({ token, language, ...about }));
  node.port.onmessage = (e: MessageEvent<ArrayBuffer>) => { if (sock.readyState === WebSocket.OPEN && !get().muted && !["IDLE", "ENDED"].includes(get().state)) sock.send(e.data); };
  sock.onmessage = (e) => {
    if (typeof e.data !== "string") return enqueue(new DataView(e.data).getUint32(0, true), new Int16Array(e.data, 4));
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
  sock.onclose = () => { if (ws === sock) { set((s) => ({ state: "ENDED", error: s.error ?? (s.state === "ENDED" ? null : "The connection dropped. Start again when you're ready.") })); release(); } };
  timer = setInterval(() => {
    meter.getByteTimeDomainData(bytes); set({ level: Math.min(1, bytes.reduce((m, v) => Math.max(m, Math.abs(v - 128)), 0) / 70) });
    if (ctx && play.began && ctx.currentTime > play.began) send({ type: "played", generation: play.gen, ms: Math.round((Math.min(ctx.currentTime, play.next) - play.began) * 1000) });
  }, 150);
}
export const interruptVoice = () => { cancelled = play.gen; hush(); send({ type: "interrupt" }); };
export const muteVoice = () => set((s) => ({ muted: !s.muted }));
function release() { clearInterval(timer); mic?.getTracks().forEach((t) => t.stop()); mic = null; void ctx?.close().catch(() => null); ctx = null; play = { gen: 0, next: 0, began: 0, nodes: new Set() }; cancelled = 0; }
export function closeVoice() { const s = ws; ws = null; if (s?.readyState === WebSocket.OPEN) s.send(JSON.stringify({ type: "end" })); s?.close(); release(); set({ state: "OFF", level: 0, partial: "" }); }
