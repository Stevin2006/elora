import { ApiFailure, connectLive, type LiveConnection, type LiveStatus } from "@elora/api-client";
import { randomId } from "./id";
import { AppState } from "react-native";
import { create } from "zustand";
import { api, ok, queries, say, toast } from "./data";
import { accessToken, API_URL } from "./session";

export interface Pending { client_id: string; conversation_id: string; body: string; media_ids: string[]; voice: boolean; reply_to_id: string | null; at: string; state: "sending" | "waiting" | "failed"; error?: string }
interface S { status: LiveStatus; typing: Record<string, Record<string, number>>; call: { id: string; n: number } | null; outbox: Pending[] }
export const useLive = create<S>(() => ({ status: "connecting", typing: {}, call: null, outbox: [] }));
let conn: LiveConnection | null = null;
export const sendLive = (f: Record<string, unknown>) => conn?.send(f);
const refresh = (...keys: unknown[][]) => keys.forEach((queryKey) => void queries.invalidateQueries({ queryKey }));

/** Messages on their way. A retry reuses `client_id`, so the server never stores one twice. */
const patch = (id: string, change: Partial<Pending>) => useLive.setState((s) => ({ outbox: s.outbox.map((p) => (p.client_id === id ? { ...p, ...change } : p)) }));
export const discard = (id: string) => useLive.setState((s) => ({ outbox: s.outbox.filter((p) => p.client_id !== id) }));
export async function deliver(p: Pending) {
  patch(p.client_id, { state: "sending" });
  const { client_id, conversation_id, body, media_ids, voice, reply_to_id } = p;
  try {
    await ok(api.POST("/api/v1/conversations/{conversation_id}/messages", { params: { path: { conversation_id } }, body: { client_id, body, media_ids, voice, reply_to_id } }));
    await queries.invalidateQueries({ queryKey: ["messages", conversation_id] });
    refresh(["conversations"]);
    discard(client_id);
  } catch (e) { patch(client_id, e instanceof ApiFailure && e.status === 0 ? { state: "waiting" } : { state: "failed", error: say(e) }); }
}
export function queue(p: Pick<Pending, "conversation_id" | "body" | "media_ids" | "voice" | "reply_to_id">) {
  const item: Pending = { ...p, client_id: randomId(), at: new Date().toISOString(), state: "sending" };
  useLive.setState((s) => ({ outbox: [...s.outbox, item] }));
  void deliver(item);
}
async function flush() { for (const p of useLive.getState().outbox) if (p.state === "waiting") await deliver(p); }

export function startLive(me: string) {
  const open = () => { conn ??= connectLive({
    url: API_URL.replace(/^http/, "ws") + "/ws", getToken: accessToken,
    onStatus(status) { useLive.setState({ status }); if (status === "online") { void queries.invalidateQueries(); void flush(); } },
    onEvent(e) {
      switch (e.type) {
        case "message.new": {
          const { conversation_id: c, seq, sender_id } = e.data;
          refresh(["messages", c], ["conversations"]);
          if (sender_id && sender_id !== me) { conn?.send({ type: "delivered", conversation_id: c, seq }); useLive.setState((s) => ({ typing: { ...s.typing, [c]: { ...s.typing[c], [sender_id]: 0 } } })); }
          break;
        }
        case "message.changed": refresh(["messages", e.data.conversation_id], ["conversations"], ["rehearsal-voice"]); break;
        case "receipt": refresh(["messages", e.data.conversation_id]); break;
        case "conversations.changed": refresh(["conversations"]); break;
        case "friends.changed": refresh(["friends"], ["person"], ["search", "people"], ["conversations"], ["notifications"]); break;
        case "typing": useLive.setState((s) => ({ typing: { ...s.typing, [e.data.conversation_id]: { ...s.typing[e.data.conversation_id], [e.data.user_id]: Date.now() } } })); break;
        case "call.incoming": case "call.changed": useLive.setState((s) => ({ call: { id: e.data.call_id, n: (s.call?.n ?? 0) + 1 } })); refresh(["calls"], ["call", e.data.call_id]); break;
        case "feed.changed": refresh(["feed"]); break;
        case "post.changed": refresh(["feed"], ["post", e.data.post_id], ["comments", e.data.post_id]); break;
        case "family.changed": refresh(["families"], ["tree"], ["family"], ["conversations"], ["person"]); break;
        case "media.ready": refresh(["feed"], ["messages"], ["stories"], ["story"]); break;
        case "story.ready": refresh(["stories"], ["story", e.data.story_id]); break;
        case "mediation.changed": refresh(["mediation"]); break;
        case "notification.new": refresh(["notifications"]); refresh(["mediation", "signals"]); toast(e.data.title); break;
      }
    },
  }); };
  const shut = () => { conn?.close(); conn = null; };
  open();
  // In the background the socket is closed, so the server sends a push instead. A call keeps it open.
  const sub = AppState.addEventListener("change", (s) => { if (s === "active") open(); else if (s === "background" && !busy()) shut(); });
  return () => { sub.remove(); shut(); };
}
let busy = () => false;
export const keepLiveWhile = (f: () => boolean) => { busy = f; };
