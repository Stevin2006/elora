"use client";
import { ApiFailure } from "@elora/api-client";
import type { Call, JoinInfo } from "@elora/shared-types";
import { Room, RoomEvent, Track } from "livekit-client";
import { toast } from "sonner";
import { problem } from "./problem";
import { create } from "zustand";
import { api, ok, say } from "./data";

export type Phase = "connecting" | "ringing" | "live" | "reconnecting";
interface CallState {
  call: Call | null; phase: Phase; room: Room | null; incoming: Call | null; minimised: boolean;
  mic: boolean; camera: boolean; tick: number;
}
const idle = { call: null, phase: "connecting" as Phase, room: null, minimised: false, mic: true, camera: false };
export const useCall = create<CallState>(() => ({ ...idle, incoming: null, tick: 0 }));
const set = useCall.setState, get = useCall.getState;
const bump = () => set((s) => ({ tick: s.tick + 1 }));
const path = (call_id: string) => ({ params: { path: { call_id } } });

// ---- recording: this device captures only its owner's microphone, and only while everyone has agreed or its owner switched it on in this chat
let recorder: { stop: () => Promise<void> } | null = null;
function record(call: Call) {
  const track = get().room?.localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack;
  if (recorder || !track || typeof MediaRecorder === "undefined") return;
  const type = ["audio/webm;codecs=opus", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
  if (!type) return;
  const rec = new MediaRecorder(new MediaStream([track]), { mimeType: type, audioBitsPerSecond: 48_000 });
  const parts: Blob[] = [];
  const offset_ms = Math.max(0, Date.now() - Date.parse(call.answered_at ?? new Date().toISOString()));
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  const finished = new Promise<void>((done) => { rec.onstop = () => done(); });
  rec.start(1000);
  recorder = {
    async stop() {
      recorder = null;
      if (rec.state !== "inactive") rec.stop();
      await finished;
      const data = new Blob(parts, { type: type.split(";")[0] });
      if (data.size < 4000) return;
      try {
        const media = await api.upload({ data, type: data.type, name: "call-audio" });
        await ok(api.POST("/api/v1/calls/{call_id}/tracks", { ...path(call.id), body: { media_id: media.id, offset_ms } }));
      } catch (e) {
        problem(say(e), { title: "Your side of the recording couldn't be saved" });
      }
    },
  };
}
const stopRecording = () => recorder?.stop();

// ---- joining and leaving
async function connect(info: JoinInfo) {
  const room = new Room({ adaptiveStream: true, dynacast: true });
  set({ ...idle, call: info.call, room, incoming: null, phase: info.call.status === "ACTIVE" ? "live" : "connecting", camera: info.call.kind === "VIDEO" });
  for (const e of [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.ActiveSpeakersChanged,
    RoomEvent.LocalTrackPublished, RoomEvent.TrackUnsubscribed] as const) room.on(e, bump);
  room.on(RoomEvent.TrackSubscribed, (t) => { if (t.kind === Track.Kind.Audio) { const el = t.attach(); el.dataset.eloraCall = "1"; document.body.append(el); } bump(); });
  room.on(RoomEvent.TrackUnsubscribed, (t) => t.detach().forEach((el) => { if (el.dataset.eloraCall) el.remove(); }));
  room.on(RoomEvent.Reconnecting, () => set({ phase: "reconnecting" }));
  room.on(RoomEvent.Reconnected, () => set({ phase: "live" }));
  room.on(RoomEvent.Disconnected, () => { if (get().room === room) void hangUp(); });
  try {
    await room.connect(info.url, info.token);
    if (get().room !== room) return void room.disconnect();
    set({ phase: get().call?.status === "ACTIVE" ? "live" : "ringing" });
  } catch {
    if (get().room !== room) return; // declined or ended while connecting: nothing went wrong
    problem("The call couldn't connect. Check your connection and try again.");
    return hangUp();
  }
  try {
    await room.localParticipant.setMicrophoneEnabled(true);
  } catch {
    if (get().room !== room) return;
    set({ mic: false }); problem("Elora can't use your microphone. Allow it in your browser's site settings, then turn the microphone on.");
  }
  if (get().room !== room) return;
  if (info.call.kind === "VIDEO") await room.localParticipant.setCameraEnabled(true).catch(() => { if (get().room === room) set({ camera: false }); }); // it can fail late, when another call is on
  bump();
}
export async function startCall(conversation_id: string, kind: "AUDIO" | "VIDEO") {
  if (get().call) return void toast("You're already in a call");
  try {
    await connect(await ok(api.POST("/api/v1/calls", { body: { conversation_id, kind } })));
  } catch (e) {
    if (e instanceof ApiFailure && e.code === "call_in_progress") return joinCall(String(e.details.call_id));
    problem(say(e));
  }
}
export async function joinCall(id: string) {
  try {
    await connect(await ok(api.POST("/api/v1/calls/{call_id}/join", path(id))));
  } catch (e) { set({ incoming: null }); problem(say(e)); }
}
export async function declineCall(id: string) {
  set({ incoming: null });
  await ok(api.POST("/api/v1/calls/{call_id}/decline", path(id))).catch(() => null);
}
export async function hangUp() {
  const { call, room } = get();
  if (!call) return;
  const saving = stopRecording(); // stop before the microphone track goes away
  set(idle);
  void ok(api.POST("/api/v1/calls/{call_id}/leave", path(call.id))).catch(() => null);
  await saving;
  await room?.disconnect();
}
export async function toggleMic() {
  const { room, mic } = get();
  try { await room?.localParticipant.setMicrophoneEnabled(!mic); set({ mic: !mic }); } catch { problem("Elora still can't use your microphone. Check your browser's site settings."); }
}
export async function toggleCamera() {
  const { room, camera } = get();
  try { await room?.localParticipant.setCameraEnabled(!camera); set({ camera: !camera }); } catch { problem("Elora can't use your camera. Check your browser's site settings."); }
}

/** The server decides who is in the call and whether recording may run. This applies its latest answer. */
export async function syncCall(id: string, me: string) {
  const c = await ok(api.GET("/api/v1/calls/{call_id}", path(id))).catch(() => null);
  if (!c) return;
  const s = get();
  const mine = c.participants.find((p) => p.user.id === me);
  if (s.call?.id === id) {
    if (!["RINGING", "ACTIVE"].includes(c.status) || mine?.status !== "JOINED") {
      if (c.status === "DECLINED") toast(`${c.title} can't talk right now`);
      else if (c.status === "MISSED") toast(`${c.title} didn't answer`);
      return hangUp();
    }
    set({ call: c, phase: s.phase === "ringing" && c.status === "ACTIVE" ? "live" : s.phase });
    if (c.recording.mine) record(c); else void stopRecording();
  } else if (["RINGING", "ACTIVE"].includes(c.status) && mine?.status === "RINGING") {
    if (!s.call) set({ incoming: c });
  } else if (s.incoming?.id === id) set({ incoming: null });
}
export const applyCall = (call: Call) => { if (get().call?.id === call.id) { set({ call }); if (call.recording.mine) record(call); else void stopRecording(); } };
/** Said to everyone in the call, not only to the person who switched it on. */
export const whoseSide = (call: Call, me: string) => {
  const names = call.recording.by_choice.filter((u) => u !== me).map((u) => call.participants.find((p) => p.user.id === u)?.user.name.split(" ")[0] ?? "Someone"), mine = call.recording.by_choice.includes(me);
  return !names.length && !mine ? "" : `April is writing down ${mine ? (names.length ? `your side and ${names.join(" and ")}'s` : "your side") : `${names.join(" and ")}'s side`}`;
};
