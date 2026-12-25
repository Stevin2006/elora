import { expect, test, vi } from "vitest";
import { ApiFailure, connectLive, createApi, ok } from "./index";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function setup(handler: (r: Request) => Response | Promise<Response>, token: string | null = "old") {
  let current = token;
  const refresh = vi.fn(async () => (current = "new"));
  const fetch = vi.fn(async (r: any, init?: any) => handler(r instanceof Request ? r : new Request(r, init)));
  return { refresh, fetch, api: createApi({ baseUrl: "http://x", getToken: () => current, refresh, fetch: fetch as any }) };
}

test("one refresh serves every request that expired together", async () => {
  const { api, refresh, fetch } = setup((r) => r.headers.get("authorization") === "Bearer new" ? json([]) : json({}, 401));
  await Promise.all([ok(api.GET("/api/v1/families")), ok(api.GET("/api/v1/families")), ok(api.GET("/api/v1/families"))]);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledTimes(6);
});

test("a retried request keeps its body", async () => {
  const bodies: string[] = [];
  const { api } = setup(async (r) => { bodies.push(await r.text()); return bodies.length === 1 ? json({}, 401) : json({ id: "1" }, 201); });
  await ok(api.POST("/api/v1/families", { body: { name: "Rao", description: "", chat_history_policy: "FULL" } }));
  expect(bodies[0]).toBe(bodies[1]);
});

test("server messages and lost connections both become ApiFailure", async () => {
  const { api } = setup(() => json({ error: { code: "conflict", message: "Already there", details: { a: 1 } } }, 409));
  await expect(ok(api.GET("/api/v1/families"))).rejects.toMatchObject({ status: 409, code: "conflict", message: "Already there" });
  const down = setup(() => { throw new TypeError("network"); });
  await expect(ok(down.api.GET("/api/v1/families"))).rejects.toBeInstanceOf(ApiFailure);
});

test("streams survive chunks split mid-frame", async () => {
  const text = 'event: start\ndata: {"session_id":"s"}\n\nevent: delta\ndata: {"text":"வணக்கம்"}\n\n';
  const bytes = new TextEncoder().encode(text);
  const { api } = setup(() => new Response(new ReadableStream({
    start(c) { for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); c.close(); },
  })));
  const got: unknown[] = [];
  await api.stream("/s", {}, (e, d) => got.push([e, d]));
  expect(got).toEqual([["start", { session_id: "s" }], ["delta", { text: "வணக்கம்" }]]);
});

test("the live socket authenticates in its first frame and reconnects", async () => {
  vi.useFakeTimers();
  const made: any[] = [];
  class Fake {
    readyState = 1; sent: string[] = []; onopen?: () => void; onmessage?: (m: any) => void; onclose?: () => void;
    constructor(readonly url: string) { made.push(this); }
    send(s: string) { this.sent.push(s); }
    close() { this.onclose?.(); }
  }
  const status: string[] = [];
  const conn = connectLive({ url: "ws://x/ws", getToken: async () => "tok", onEvent: () => {}, onStatus: (s) => status.push(s), WebSocketImpl: Fake as any });
  await vi.advanceTimersByTimeAsync(0);
  made[0].onopen();
  expect(made[0].url).not.toContain("tok");
  expect(JSON.parse(made[0].sent[0])).toEqual({ token: "tok" });
  made[0].onmessage({ data: JSON.stringify({ type: "ready", data: { heartbeat_seconds: 20 } }) });
  made[0].close();
  await vi.advanceTimersByTimeAsync(2000);
  expect(made).toHaveLength(2);
  expect(status).toEqual(["connecting", "online", "offline", "connecting"]);
  conn.close();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(made).toHaveLength(2);
  vi.useRealTimers();
});
