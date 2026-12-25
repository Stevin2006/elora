import type { LiveEvent } from "@elora/shared-types";

export type LiveStatus = "connecting" | "online" | "offline";
export interface LiveConnection {
  send(frame: Record<string, unknown>): void;
  close(): void;
}

/**
 * Keeps one event socket open. The token goes in the first frame, never in the URL.
 * `onStatus("online")` also fires after a reconnect; callers refetch then, because events sent while away are gone.
 */
export function connectLive(o: {
  url: string;
  getToken(): Promise<string | null>;
  onEvent(e: LiveEvent): void;
  onStatus(s: LiveStatus): void;
  WebSocketImpl?: typeof WebSocket;
}): LiveConnection {
  const Impl = o.WebSocketImpl ?? WebSocket;
  let ws: WebSocket | null = null;
  let closed = false;
  let failures = 0;
  let ping: ReturnType<typeof setInterval> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let lastPong = 0;

  async function open() {
    o.onStatus("connecting");
    const token = await o.getToken().catch(() => null);
    if (closed) return;
    if (!token) return again();
    const sock = new Impl(o.url);
    ws = sock;
    sock.onopen = () => sock.send(JSON.stringify({ token }));
    sock.onmessage = (m) => {
      const e = JSON.parse(String(m.data)) as LiveEvent;
      lastPong = Date.now();
      if (e.type === "ready") {
        failures = 0;
        o.onStatus("online");
        clearInterval(ping);
        const every = e.data.heartbeat_seconds * 1000;
        ping = setInterval(async () => {
          if (Date.now() - lastPong > every * 2.5) return sock.close();
          const t = await o.getToken().catch(() => null);
          if (sock.readyState === 1) sock.send(JSON.stringify({ type: "ping", token: t }));
        }, every);
      } else if (e.type !== "pong") o.onEvent(e);
    };
    sock.onclose = () => { if (ws === sock) again(); };
  }
  function again() {
    clearInterval(ping);
    ws = null;
    if (closed) return;
    o.onStatus("offline");
    clearTimeout(retry);
    retry = setTimeout(open, Math.min(30_000, 500 * 2 ** failures++) * (0.7 + Math.random() * 0.6));
  }
  void open();
  return {
    send: (frame) => { if (ws?.readyState === 1) ws.send(JSON.stringify(frame)); },
    close() {
      closed = true;
      clearInterval(ping);
      clearTimeout(retry);
      ws?.close();
    },
  };
}
