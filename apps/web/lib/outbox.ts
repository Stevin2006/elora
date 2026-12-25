import { ApiFailure } from "@elora/api-client";
import { create } from "zustand";
import { api, ok, say } from "./data";
export interface Pending { client_id: string; conversation_id: string; body: string; media_ids: string[]; voice: boolean; reply_to_id: string | null; at: string; error?: string; waiting?: boolean }
/** Messages on their way. A retry reuses `client_id`, so the server never stores one twice. */
export const useOutbox = create<{ items: Pending[] }>(() => ({ items: [] }));
const patch = (id: string, change: Pick<Pending, "error" | "waiting">) => useOutbox.setState((s) => ({ items: s.items.map((i) => (i.client_id === id ? { ...i, error: undefined, waiting: false, ...change } : i)) }));
const after = new Map<string, () => Promise<unknown>>();
export const discard = (id: string) => { after.delete(id); useOutbox.setState((s) => ({ items: s.items.filter((i) => i.client_id !== id) })); };
export async function deliver(p: Pending, landed: () => Promise<unknown>) {
  after.set(p.client_id, landed);
  patch(p.client_id, {});
  try {
    await ok(api.POST("/api/v1/conversations/{conversation_id}/messages", { params: { path: { conversation_id: p.conversation_id } }, body: { client_id: p.client_id, body: p.body, media_ids: p.media_ids, voice: p.voice, reply_to_id: p.reply_to_id } }));
    await landed();
    discard(p.client_id);
  } catch (e) { patch(p.client_id, e instanceof ApiFailure && e.status === 0 ? { waiting: true } : { error: say(e) }); }
}
/** Called when the connection returns. One at a time, so a conversation keeps its order. */
let flushing = false;
export async function flush() {
  if (flushing) return;
  flushing = true;
  try { for (const p of useOutbox.getState().items) if (p.waiting) await deliver(p, after.get(p.client_id)!); } finally { flushing = false; }
}
export function queue(p: Omit<Pending, "client_id" | "at">, landed: () => Promise<unknown>) {
  const item = { ...p, client_id: crypto.randomUUID(), at: new Date().toISOString() };
  useOutbox.setState((s) => ({ items: [...s.items, item] }));
  return deliver(item, landed);
}
