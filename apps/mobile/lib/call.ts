import { ApiFailure } from "@elora/api-client";
import type { Call, JoinInfo } from "@elora/shared-types";
import { AudioSession } from "@livekit/react-native";
import { AudioModule, RecordingPresets, requestRecordingPermissionsAsync, type AudioRecorder } from "expo-audio";
import { Room, RoomEvent } from "livekit-client";
import { create } from "zustand";
import { api, ok, say, toast, upload } from "./data";
import { keepLiveWhile } from "./live";

export type Phase = "connecting" | "ringing" | "live" | "reconnecting";
interface S { call: Call | null; phase: Phase; room: Room | null; incoming: Call | null; minimised: boolean; mic: boolean; camera: boolean; speaker: boolean; tick: number; problem: string | null }
const idle = { call: null, phase: "connecting" as Phase, room: null, minimised: false, mic: true, camera: false, speaker: false, problem: null };
export const useCall = create<S>(() => ({ ...idle, incoming: null, tick: 0 }));
const set = useCall.setState, get = useCall.getState, bump = () => set((s) => ({ tick: s.tick + 1 }));
const at = (call_id: string) => ({ params: { path: { call_id } } });
keepLiveWhile(() => !!get().call);

// Recording captures only this phone's own microphone, and only while everyone has agreed.
let recorder: { rec: AudioRecorder; offset_ms: number; call: string } | null = null, changing: Promise<void> = Promise.resolve();
const serially = (f: () => Promise<void>) => (changing = changing.then(f, f));
const record = (call: Call) => serially(async () => {
  if (recorder || !get().room) return;
  const rec = new AudioModule.AudioRecorder(RecordingPresets.HIGH_QUALITY!);
  try {
    await rec.prepareToRecordAsync();
    if (!get().call?.recording.active) return; // someone withdrew while this was starting
    const offset_ms = Math.max(0, Date.now() - Date.parse(call.answered_at ?? new Date().toISOString()));
    rec.record(); recorder = { rec, offset_ms, call: call.id };
  } catch { toast("Your side couldn't be recorded on this phone", true); }
});
const stopRecording = () => serially(async () => {
  if (!recorder) return;
  const { rec, offset_ms, call } = recorder; recorder = null;
  try {
    await rec.stop();
    if (!rec.uri) return;
    const media = await upload({ uri: rec.uri, type: "audio/mp4", name: "call-audio" });
    await ok(api.POST("/api/v1/calls/{call_id}/tracks", { ...at(call), body: { media_id: media.id, offset_ms } }));
  } catch (e) { toast(`Your side of the recording couldn't be saved. ${say(e)}`, true); }
});

async function connect(info: JoinInfo) {
  const room = new Room({ adaptiveStream: { pixelDensity: "screen" }, dynacast: true }), video = info.call.kind === "VIDEO";
  set({ ...idle, call: info.call, room, incoming: null, phase: info.call.status === "ACTIVE" ? "live" : "connecting", camera: video, speaker: video });
  for (const e of [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.ActiveSpeakersChanged, RoomEvent.LocalTrackPublished, RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed] as const) room.on(e, bump);
  room.on(RoomEvent.Reconnecting, () => set({ phase: "reconnecting" }));
  room.on(RoomEvent.Reconnected, () => set({ phase: "live" }));
  room.on(RoomEvent.Disconnected, () => { if (get().room === room) void hangUp(); });
  try {
    await AudioSession.startAudioSession();
    await AudioSession.selectAudioOutput(video ? "speaker" : "earpiece").catch(() => null);
    await room.connect(info.url, info.token);
    if (get().room !== room) return void room.disconnect();
    set({ phase: get().call?.status === "ACTIVE" ? "live" : "ringing" });
  } catch { toast("The call couldn't connect. Check your connection and try again.", true); return hangUp(); }
  if ((await requestRecordingPermissionsAsync()).granted) await room.localParticipant.setMicrophoneEnabled(true).catch(() => set({ mic: false }));
  else set({ mic: false, problem: "Elora can't use your microphone. Allow it in your phone's settings for Elora." });
  if (video) await room.localParticipant.setCameraEnabled(true).catch(() => set({ camera: false }));
  bump();
}
export async function startCall(conversation_id: string, kind: "AUDIO" | "VIDEO") {
  if (get().call) return toast("You're already in a call");
  try { await connect(await ok(api.POST("/api/v1/calls", { body: { conversation_id, kind } }))); }
  catch (e) { if (e instanceof ApiFailure && e.code === "call_in_progress") return joinCall(String(e.details.call_id)); toast(say(e), true); }
}
export async function joinCall(id: string) {
  if (get().call?.id === id) return;
  try { await connect(await ok(api.POST("/api/v1/calls/{call_id}/join", at(id)))); } catch (e) { set({ incoming: null }); toast(say(e), true); }
}
export async function declineCall(id: string) { set({ incoming: null }); await ok(api.POST("/api/v1/calls/{call_id}/decline", at(id))).catch(() => null); }
export async function hangUp() {
  const { call, room } = get();
  if (!call) return;
  set(idle);
  const saving = stopRecording();
  void ok(api.POST("/api/v1/calls/{call_id}/leave", at(call.id))).catch(() => null);
  await room?.disconnect(); await AudioSession.stopAudioSession(); await saving;
}
export async function toggleMic() { const { room, mic } = get(); try { await room?.localParticipant.setMicrophoneEnabled(!mic); set({ mic: !mic, problem: null }); } catch { set({ problem: "Elora can't use your microphone. Check your phone's settings." }); } }
export async function toggleCamera() { const { room, camera } = get(); try { await room?.localParticipant.setCameraEnabled(!camera); set({ camera: !camera }); } catch { toast("Elora can't use your camera. Check your phone's settings.", true); } }
export async function toggleSpeaker() { const speaker = !get().speaker; await AudioSession.selectAudioOutput(speaker ? "speaker" : "earpiece").catch(() => null); set({ speaker }); }
/** The server decides who is in the call and whether recording may run. This applies its latest answer. */
export const applyCall = (call: Call) => { if (get().call?.id !== call.id) return; set({ call }); void (call.recording.active ? record(call) : stopRecording()); };
export async function syncCall(id: string, me: string) {
  const c = await ok(api.GET("/api/v1/calls/{call_id}", at(id))).catch(() => null), s = get();
  if (!c) return;
  const mine = c.participants.find((p) => p.user.id === me), open = ["RINGING", "ACTIVE"].includes(c.status);
  if (s.call?.id === id) {
    if (!open || mine?.status !== "JOINED") { if (c.status === "DECLINED") toast(`${c.title} can't talk right now`); else if (c.status === "MISSED") toast(`${c.title} didn't answer`); return hangUp(); }
    if (s.phase === "ringing" && c.status === "ACTIVE") set({ phase: "live" });
    applyCall(c);
  } else if (open && mine?.status === "RINGING") { if (!s.call) set({ incoming: c }); }
  else if (s.incoming?.id === id) set({ incoming: null });
}
