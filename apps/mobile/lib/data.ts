import { problem } from "./problem";
import { ApiFailure, ok } from "@elora/api-client";
import { translate } from "@elora/core";
import type { Conversation, Me, Media, StoryCategory } from "@elora/shared-types";
import { fileProblem } from "@elora/validation";
import { QueryClient, useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { createAudioPlayer, setAudioModeAsync } from "expo-audio";
import { File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { api } from "./session";

export { api, ok };
export const say = (e: unknown) => (e instanceof ApiFailure ? e.message : "Something went wrong. Try again.");
/** A short note that goes away by itself. Problems use the pop-up in `problem.ts` instead. */
export const useToast = create<{ text: string | null; n: number }>(() => ({ text: null, n: 0 }));
export const toast = (text: string) => useToast.setState((s) => ({ text, n: s.n + 1 }));
export const failed = (e: unknown) => problem(say(e));
export const queries = new QueryClient({ defaultOptions: { queries: { staleTime: 20_000, retry: (n, e) => n < 2 && !(e instanceof ApiFailure && e.status >= 400 && e.status < 500) } } });

export const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => ok(api.GET("/api/v1/users/me")), staleTime: 300_000 });
export const useFamilies = () => useQuery({ queryKey: ["families"], queryFn: () => ok(api.GET("/api/v1/families")) });
export const useConversations = () => useQuery({ queryKey: ["conversations"], queryFn: () => ok(api.GET("/api/v1/conversations")) });
export const useTree = (family?: string) => useQuery({ queryKey: ["tree", family ?? "all"], queryFn: () => ok(api.GET("/api/v1/relationships/tree", { params: { query: { family_id: family } } })) });
export const useFriends = () => useQuery({ queryKey: ["friends"], queryFn: () => ok(api.GET("/api/v1/friends")) });
/** Whether someone is in one of my families. A friend isn't, so April's briefings and rehearsals don't apply to them. */
export const useInFamily = (person?: string | null) => !!useTree().data?.nodes.some((n) => n.id === person);
export const useNotifications = () => useQuery({ queryKey: ["notifications"], queryFn: () => ok(api.GET("/api/v1/notifications")) });
export const useAprilStatus = () => useQuery({ queryKey: ["april", "status"], queryFn: () => ok(api.GET("/api/v1/april/status")), staleTime: 600_000 });
export const useBriefing = (person?: string | null) => useQuery({ queryKey: ["briefing", person], enabled: !!person, queryFn: () => ok(api.GET("/api/v1/april/briefing/{person_id}", { params: { path: { person_id: person! } } })) });
export const useRelatives = () => { const me = useMe().data; return (useTree().data?.nodes ?? []).filter((n) => n.user_id && n.user_id !== me?.id); };
/** The language is read only if it's already known: buttons also appear before anyone signs in. */
export const useLang = () => useQuery<Me>({ queryKey: ["me"], enabled: false, queryFn: () => ok(api.GET("/api/v1/users/me")) }).data?.preferred_language ?? "en-IN";
export function useT() { const lang = useLang(); return (s: string) => translate(s, lang); }

/** A write that shows the server's message on failure and refreshes what it touched. */
export function useAct<V, R>(fn: (v: V) => Promise<R>, o: { refresh?: QueryKey[]; done?: string; onDone?: (r: R, v: V) => void } = {}) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onError: failed, onSuccess: (r, v) => { o.refresh?.forEach((queryKey) => void qc.invalidateQueries({ queryKey })); if (o.done) toast(o.done); o.onDone?.(r, v); } });
}
/** Makes a reminder, or changes the one with this id. */
export const saveReminder = (body: { text: string; due_at: string; person_id: string | null; repeat_days?: number | null }, reminder_id?: string | null) => ok(reminder_id
  ? api.PUT("/api/v1/reminders/{reminder_id}", { params: { path: { reminder_id } }, body }) : api.POST("/api/v1/reminders", { body }));
export const openDirect = (user_id: string): Promise<Conversation> => ok(api.POST("/api/v1/conversations/direct", { body: { user_id } }));

export interface Picked { uri: string; type: string; name: string }
export async function pickMedia(video = true, limit = 10): Promise<Picked[]> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: video ? ["images", "videos"] : ["images"], allowsMultipleSelection: limit > 1, selectionLimit: limit, quality: 0.85 });
  if (r.canceled) return [];
  const all = r.assets.map((a) => ({ uri: a.uri, type: a.mimeType ?? (a.type === "video" ? "video/mp4" : "image/jpeg"), name: a.fileName ?? "photo" }));
  return all.filter((a) => { const p = fileProblem(a.type, new File(a.uri).size ?? 0); if (p) problem(p); return !p; });
}
export async function pickDocument(): Promise<Picked[]> {
  const r = await File.pickFileAsync({ mimeTypes: ["application/pdf"] });
  if (r.canceled) return [];
  const p = fileProblem("application/pdf", r.result.size ?? 0);
  if (p) { problem(p); return []; }
  return [{ uri: r.result.uri, type: "application/pdf", name: r.result.name }];
}
export const upload = (p: Picked): Promise<Media> => api.upload({ data: new File(p.uri), type: p.type, name: p.name });

/** Speech from the server is written to the cache first, because the player needs a file, and removed afterwards. */
export async function playAudio(b: Blob) {
  const file = new File(Paths.cache, `speech-${Date.now()}.${b.type.includes("wav") ? "wav" : "mp3"}`);
  file.write(new Uint8Array(await new Response(b).arrayBuffer()));
  await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
  const player = createAudioPlayer(file.uri);
  await new Promise<void>((done) => { player.addListener("playbackStatusUpdate", (s) => { if (s.didJustFinish) done(); }); player.play(); });
  player.remove(); file.delete();
}
export const useBirthdays = () => useQuery({ queryKey: ["birthdays"], queryFn: () => ok(api.GET("/api/v1/events/birthdays", { params: { query: { within_days: 45 } } })) });
/** A value that settles a moment after typing stops. */
export function useSettled(text: string, ms = 250) { const [v, set] = useState(text.trim()); useEffect(() => { const t = setTimeout(() => set(text.trim()), ms); return () => clearTimeout(t); }, [text, ms]); return v; }
export const CATEGORIES: StoryCategory[] = ["CHILDHOOD", "FAMILY_HISTORY", "CULTURAL_TRADITION", "LIFE_LESSON", "HISTORICAL_EVENT", "PERSONAL_EXPERIENCE", "FAMILY_RECIPE", "FOLKLORE"];
