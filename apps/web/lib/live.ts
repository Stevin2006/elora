"use client";
import { connectLive, type LiveConnection, type LiveStatus } from "@elora/api-client";
import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { create } from "zustand";
import { flush } from "./outbox";
import { accessToken, API_URL } from "./session";

interface LiveState { status: LiveStatus; typing: Record<string, Record<string, number>>; callSignal: { id: string; n: number } | null }
/** Only what arrives over the socket and isn't on the server. Server data lives in the query cache. */
export const useLive = create<LiveState>(() => ({ status: "connecting", typing: {}, callSignal: null }));

let conn: LiveConnection | null = null;
export const sendLive = (f: Record<string, unknown>) => conn?.send(f);

export function startLive(qc: QueryClient, me: string, navigate: (to: string) => void) {
  let was = false;
  const refresh = (...keys: string[][]) => keys.forEach((queryKey) => void qc.invalidateQueries({ queryKey }));
  conn = connectLive({
    url: API_URL.replace(/^http/, "ws") + "/ws",
    getToken: accessToken,
    onStatus(status) {
      useLive.setState({ status });
      if (status !== "online") return;
      if (was) void qc.invalidateQueries(); // events sent while we were away are gone, so catch up
      was = true;
      void flush();
    },
    onEvent(e) {
      switch (e.type) {
        case "message.new": {
          const { conversation_id: c, seq, sender_id } = e.data;
          refresh(["messages", c], ["conversations"], ["circle"]);
          if (sender_id && sender_id !== me) {
            conn?.send({ type: "delivered", conversation_id: c, seq });
            useLive.setState((s) => ({ typing: { ...s.typing, [c]: { ...s.typing[c], [sender_id]: 0 } } }));
          }
          break;
        }
        case "message.changed": refresh(["messages", e.data.conversation_id], ["conversations"], ["rehearsal-voice"]); break;
        case "receipt": refresh(["messages", e.data.conversation_id!]); break;
        case "conversations.changed": refresh(["conversations"]); break;
        case "friends.changed": refresh(["friends"], ["person"], ["search", "people"], ["conversations"], ["notifications"]); break;
        case "typing":
          useLive.setState((s) => ({ typing: { ...s.typing, [e.data.conversation_id]: { ...s.typing[e.data.conversation_id], [e.data.user_id]: Date.now() } } }));
          break;
        case "call.incoming": case "call.changed":
          useLive.setState((s) => ({ callSignal: { id: e.data.call_id, n: (s.callSignal?.n ?? 0) + 1 } }));
          refresh(["calls"], ["call", e.data.call_id]);
          break;
        case "feed.changed": refresh(["feed"]); break;
        case "post.changed": refresh(["feed"], ["post", e.data.post_id], ["comments", e.data.post_id]); break;
        case "family.changed": refresh(["families"], ["tree"], ["family"], ["conversations"], ["person"]); break;
        case "media.ready": refresh(["feed"], ["messages"], ["stories"], ["story"]); break;
        case "story.ready": refresh(["stories"], ["story", e.data.story_id]); break;
        case "mediation.changed": refresh(["mediation"]); break;
        case "notification.new":
          refresh(["notifications"]); refresh(["mediation", "signals"]);
          toast(e.data.title, { description: e.data.body || undefined, action: e.data.link ? { label: "Open", onClick: () => navigate(e.data.link) } : undefined });
          break;
      }
    },
  });
  const back = () => { void flush(); void qc.invalidateQueries(); }; // a short dropout may not close the socket
  window.addEventListener("online", back);
  return () => { window.removeEventListener("online", back); conn?.close(); conn = null; };
}
