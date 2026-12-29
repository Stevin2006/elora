"use client";
import { ApiFailure, ok } from "@elora/api-client";
import type { Conversation } from "@elora/shared-types";
import { QueryClient, useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { toast } from "sonner";
import { problem } from "./problem";
import { api } from "./session";

export { ok, api };
export const say = (e: unknown) => (e instanceof ApiFailure ? e.message : "Something went wrong. Try again.");
export const failed = (e: unknown) => { problem(say(e)); };

export const makeQueryClient = () => new QueryClient({
  defaultOptions: { queries: { staleTime: 20_000, retry: (n, e) => n < 2 && !(e instanceof ApiFailure && e.status >= 400 && e.status < 500) } },
});

export const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => ok(api.GET("/api/v1/users/me")), staleTime: 300_000 });
export const useFamilies = () => useQuery({ queryKey: ["families"], queryFn: () => ok(api.GET("/api/v1/families")) });
export const useConversations = () => useQuery({ queryKey: ["conversations"], queryFn: () => ok(api.GET("/api/v1/conversations")) });
export const useTree = (family?: string) => useQuery({
  queryKey: ["tree", family ?? "all"], queryFn: () => ok(api.GET("/api/v1/relationships/tree", { params: { query: { family_id: family } } })),
});
export const useFriends = () => useQuery({ queryKey: ["friends"], queryFn: () => ok(api.GET("/api/v1/friends")) });
/** Whether someone is in one of my families. A friend isn't, so April's briefings and rehearsals don't apply to them. */
export const useInFamily = (person?: string | null) => !!useTree().data?.nodes.some((n) => n.id === person);
export const useNotifications = () => useQuery({ queryKey: ["notifications"], queryFn: () => ok(api.GET("/api/v1/notifications")) });
export const useAprilStatus = () => useQuery({ queryKey: ["april", "status"], queryFn: () => ok(api.GET("/api/v1/april/status")), staleTime: 600_000 });
export const useEvents = () => useQuery({ queryKey: ["events"], queryFn: () => ok(api.GET("/api/v1/events")) });
export const useBirthdays = () => useQuery({ queryKey: ["birthdays"], queryFn: () => ok(api.GET("/api/v1/events/birthdays", { params: { query: { within_days: 45 } } })) });

/** A write that shows the server's message on failure and refreshes what it touched. */
export function useAct<V, R>(fn: (v: V) => Promise<R>, o: { refresh?: QueryKey[]; done?: string; onDone?: (r: R, v: V) => void } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn, onError: failed,
    onSuccess: (r, v) => {
      o.refresh?.forEach((queryKey) => void qc.invalidateQueries({ queryKey }));
      if (o.done) toast.success(o.done);
      o.onDone?.(r, v);
    },
  });
}
/** Makes a reminder, or changes the one with this id. */
export const saveReminder = (body: { text: string; due_at: string; person_id: string | null; repeat_days?: number | null }, reminder_id?: string | null) => ok(reminder_id
  ? api.PUT("/api/v1/reminders/{reminder_id}", { params: { path: { reminder_id } }, body }) : api.POST("/api/v1/reminders", { body }));
export const openDirect = (user_id: string): Promise<Conversation> => ok(api.POST("/api/v1/conversations/direct", { body: { user_id } }));
/** Where to rehearse with someone: inside the chat with them, or on its own page if they aren't on Elora. */
export async function rehearsePath(person: { id?: string | null; user_id?: string | null } | undefined, scenario: string): Promise<string> {
  sessionStorage.setItem("elora-practice", JSON.stringify({ scenario, person_id: person?.id ?? "" }));
  return person?.user_id ? `/messages/${(await openDirect(person.user_id)).id}/rehearse` : "/rehearse";
}
