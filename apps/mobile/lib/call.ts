import { problem } from "./problem";
import { ApiFailure } from "@elora/api-client";
import type { Call, JoinInfo } from "@elora/shared-types";
import { AndroidAudioTypePresets, AudioSession } from "@livekit/react-native";
import { AudioModule, RecordingPresets, requestRecordingPermissionsAsync, type AudioRecorder } from "expo-audio";
import { Room, RoomEvent, type RemoteTrackPublication } from "livekit-client";
import * as Notifications from "expo-notifications";
import { AppState } from "react-native";
import { create } from "zustand";
import { callService } from "@/modules/call-service";
import { api, ok, say, toast, upload } from "./data";
import { keepLiveWhile } from "./live";

export type Phase = "connecting" | "ringing" | "live" | "reconnecting";
interface S { call: Call | null; phase: Phase; room: Room | null; incoming: Call | null; minimised: boolean; mic: boolean; camera: boolean; speaker: boolean; tick: number }
const idle = { call: null, phase: "connecting" as Phase, room: null, minimised: false, mic: true, camera: false, speaker: false };
export const useCall = create<S>(() => ({ ...idle, incoming: null, tick: 0 }));
const set = useCall.setState, get = useCall.getState, bump = () => set((s) => ({ tick: s.tick + 1 }));
const at = (call_id: string) => ({ params: { path: { call_id } } });
keepLiveWhile(() => !!get().call);

// Android takes the camera away when the app is left, and doesn't give it back. So it's paused, then turned on again.
// Other people's video is stopped too, to save data. LiveKit can do that by itself (adaptiveStream), but on Android it
// stayed black after coming back.
let away = false;
const showVideo = (room: Room, on: boolean) => room.remoteParticipants.forEach((p) => p.videoTrackPublications.forEach((t) => (t as RemoteTrackPublication).setEnabled(on)));
AppState.addEventListener("change", (s) => {
  const { room, camera } = get();
  if (!room || (s === "background") === away || (s !== "background" && s !== "active")) return;
  away = s === "background"; showVideo(room, !away);
  if (camera) void room.localParticipant.setCameraEnabled(!away).then(bump, () => { if (!away) set({ camera: false }); });
});
/** If the other person's app dies, nobody hangs up for them. Give them time to come back, then end the call. */
const ALONE = 30_000;
let alone: ReturnType<typeof setTimeout> | undefined;
const watchAlone = (room: Room) => {
  clearTimeout(alone); alone = undefined;
  if (room.remoteParticipants.size) return;
  alone = setTimeout(() => { const { call } = get(); if (get().room === room && call?.status === "ACTIVE" && !room.remoteParticipants.size) { toast(`${call.title} lost their connection`); void hangUp(); } }, ALONE);
};

// Recording captures only this phone's own microphone, and only while everyone has agreed or its owner switched it on in this chat.
let recorder: { rec: AudioRecorder; offset_ms: number; call: string } | null = null, changing: Promise<void> = Promise.resolve();
const serially = (f: () => Promise<void>) => (changing = changing.then(f, f));
const record = (call: Call) => serially(async () => {
  if (recorder || !get().room) return;
  const rec = new AudioModule.AudioRecorder(RecordingPresets.HIGH_QUALITY!);
  try {
    await rec.prepareToRecordAsync();
    if (!get().call?.recording.mine) return; // someone withdrew while this was starting
    const offset_ms = Math.max(0, Date.now() - Date.parse(call.answered_at ?? new Date().toISOString()));
    rec.record(); recorder = { rec, offset_ms, call: call.id };
  } catch { problem("Your side couldn't be recorded on this phone"); }
});
const stopRecording = () => serially(async () => {
  if (!recorder) return;
  const { rec, offset_ms, call } = recorder; recorder = null;
  try {
    await rec.stop();
    if (!rec.uri) return;
    const media = await upload({ uri: rec.uri, type: "audio/mp4", name: "call-audio" });
    await ok(api.POST("/api/v1/calls/{call_id}/tracks", { ...at(call), body: { media_id: media.id, offset_ms } }));
  } catch (e) { problem(`Your side of the recording couldn't be saved. ${say(e)}`); }
});

/** Keeps the microphone working when the app is left, with a notice to return by. */
const stayOn = (call: Call) => { try { callService?.start(call.title, "Your call is still on. Tap to return.", "Calls"); } catch { /* the call still works while the app is open */ } };
async function connect(info: JoinInfo) {
  const room = new Room({ dynacast: true }), video = info.call.kind === "VIDEO";
  set({ ...idle, call: info.call, room, incoming: null, phase: info.call.status === "ACTIVE" ? "live" : "connecting", camera: video, speaker: video });
  for (const e of [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.ActiveSpeakersChanged, RoomEvent.LocalTrackPublished, RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed] as const) room.on(e, bump);
  room.on(RoomEvent.ParticipantDisconnected, () => watchAlone(room)); room.on(RoomEvent.ParticipantConnected, () => watchAlone(room));
  room.on(RoomEvent.Reconnecting, () => set({ phase: "reconnecting" }));
  room.on(RoomEvent.Reconnected, () => set({ phase: "live" }));
  room.on(RoomEvent.Disconnected, () => { if (get().room === room) void hangUp(); });
  try {
    // Set before starting: LiveKit starts late, ignores a choice made meanwhile, and would then use the loudspeaker.
    await AudioSession.configureAudio({ android: { preferredOutputList: ["bluetooth", "headset", ...(video ? ["speaker", "earpiece"] as const : ["earpiece", "speaker"] as const)], audioTypeOptions: AndroidAudioTypePresets.communication } });
    await AudioSession.startAudioSession();
    await room.connect(info.url, info.token);
    if (get().room !== room) return void room.disconnect();
    set({ phase: get().call?.status === "ACTIVE" ? "live" : "ringing" });
  } catch {
    if (get().room !== room) return; // declined or ended while connecting: nothing went wrong
    problem("The call couldn't connect. Check your connection and try again."); return hangUp();
  }
  if ((await requestRecordingPermissionsAsync()).granted) {
    if (get().room !== room) return;
    stayOn(info.call);
    await room.localParticipant.setMicrophoneEnabled(true).catch(() => set({ mic: false }));
  }
  else { set({ mic: false }); problem("Elora can't use your microphone. Allow it in your phone's settings for Elora."); }
  if (get().room !== room) return;
  if (video) await room.localParticipant.setCameraEnabled(true).catch(() => { if (get().room === room) set({ camera: false }); }); // it can fail late, when another call is on
  bump();
  // Android hides the "still on" notice until notifications are allowed. Asked once the call is already running.
  const before = await Notifications.getPermissionsAsync().catch(() => null);
  if (before && !before.granted && before.canAskAgain && (await Notifications.requestPermissionsAsync().catch(() => null))?.granted && get().room === room && get().mic) stayOn(info.call);
}
export async function startCall(conversation_id: string, kind: "AUDIO" | "VIDEO") {
  if (get().call) return toast("You're already in a call");
  try { await connect(await ok(api.POST("/api/v1/calls", { body: { conversation_id, kind } }))); }
  catch (e) { if (e instanceof ApiFailure && e.code === "call_in_progress") return joinCall(String(e.details.call_id)); problem(say(e)); }
}
export async function joinCall(id: string) {
  if (get().call?.id === id) return;
  try { await connect(await ok(api.POST("/api/v1/calls/{call_id}/join", at(id)))); } catch (e) { set({ incoming: null }); problem(say(e)); }
}
export async function declineCall(id: string) { set({ incoming: null }); await ok(api.POST("/api/v1/calls/{call_id}/decline", at(id))).catch(() => null); }
export async function hangUp() {
  const { call, room } = get();
  if (!call) return;
  set(idle); clearTimeout(alone); away = false; callService?.stop();
  const saving = stopRecording();
  void ok(api.POST("/api/v1/calls/{call_id}/leave", at(call.id))).catch(() => null);
  await room?.disconnect(); await AudioSession.stopAudioSession(); await saving;
}
export async function toggleMic() { const { room, mic } = get(); try { await room?.localParticipant.setMicrophoneEnabled(!mic); set({ mic: !mic }); } catch { problem("Elora can't use your microphone. Check your phone's settings."); } }
export async function toggleCamera() { const { room, camera } = get(); try { await room?.localParticipant.setCameraEnabled(!camera); set({ camera: !camera }); } catch { problem("Elora can't use your camera. Check your phone's settings."); } }
export async function toggleSpeaker() {
  const speaker = !get().speaker, has = await AudioSession.getAudioOutputs().catch(() => [] as string[]);
  // Turning the speaker off goes back to a connected headset, if there is one.
  await AudioSession.selectAudioOutput(speaker ? "speaker" : has.includes("bluetooth") ? "bluetooth" : has.includes("headset") ? "headset" : "earpiece").catch(() => null); set({ speaker });
}
/** The server decides who is in the call and whether recording may run. This applies its latest answer. */
export const applyCall = (call: Call) => { if (get().call?.id !== call.id) return; set({ call }); void (call.recording.mine ? record(call) : stopRecording()); };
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
/** Said to everyone in the call, not only to the person who switched it on. */
export const whoseSide = (call: Call, me: string) => {
  const names = call.recording.by_choice.filter((u) => u !== me).map((u) => call.participants.find((p) => p.user.id === u)?.user.name.split(" ")[0] ?? "Someone"), mine = call.recording.by_choice.includes(me);
  return !names.length && !mine ? "" : `April is writing down ${mine ? (names.length ? `your side and ${names.join(" and ")}'s` : "your side") : `${names.join(" and ")}'s side`}`;
};
