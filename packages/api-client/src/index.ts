import type { Media, paths } from "@elora/shared-types";
import createFetch from "openapi-fetch";

export { connectLive, type LiveConnection, type LiveStatus } from "./live";

export class ApiFailure extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiFailure";
  }
}

export interface ApiOptions {
  baseUrl: string;
  getToken(): string | null;
  /** Obtains a new access token, or null when the person has to sign in again. */
  refresh(): Promise<string | null>;
  fetch?: typeof globalThis.fetch;
}

export async function toFailure(res: Response): Promise<ApiFailure> {
  const body = await res.clone().json().catch(() => null);
  if (body?.error?.code) return new ApiFailure(res.status, body.error.code, body.error.message, body.error.details);
  return new ApiFailure(res.status, "http_error", res.status >= 500 ? "Elora isn't responding right now. Try again in a moment." : "That didn't work. Try again.");
}

export function createApi(o: ApiOptions) {
  const doFetch = o.fetch ?? globalThis.fetch.bind(globalThis);
  let refreshing: Promise<string | null> | null = null;
  const renew = () => (refreshing ??= o.refresh().finally(() => { refreshing = null; }));

  /** Adds the token, and retries once after a refresh. Every call in the app goes through here. */
  async function send(input: Request): Promise<Response> {
    const attempt = async (token: string | null) => {
      const req = input.clone();
      if (token) req.headers.set("authorization", `Bearer ${token}`);
      try {
        return await doFetch(req);
      } catch (e) {
        if (e instanceof Error && e.name === "AbortError") throw e;
        throw new ApiFailure(0, "offline", "You're offline or Elora can't be reached. Check your connection and try again.");
      }
    };
    const res = await attempt(o.getToken() ?? (await renew()));
    if (res.status !== 401) return res;
    const token = await renew();
    return token ? attempt(token) : res;
  }

  const client = createFetch<paths>({ baseUrl: o.baseUrl, fetch: send });
  const raw = async (path: string, init: RequestInit = {}) => {
    const res = await send(new Request(o.baseUrl + path, init));
    if (!res.ok) throw await toFailure(res);
    return res;
  };
  const post = (path: string, body: unknown, signal?: AbortSignal) =>
    raw(path, { method: "POST", signal: signal ?? null, headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });

  return {
    GET: client.GET, POST: client.POST, PUT: client.PUT, PATCH: client.PATCH, DELETE: client.DELETE,
    /** Audio replies (April's voice, a recorded story, a rehearsal line). */
    audio: async (path: string, body?: unknown) => (await post(path, body)).blob(),

    /** Uploads straight to storage with a short-lived signed URL, then asks the API to check the file. */
    async upload(file: { data: Blob; type: string; name?: string; description?: string }): Promise<Media> {
      const start = await ok(client.POST("/api/v1/media/uploads", {
        body: { content_type: file.type, size_bytes: file.data.size, file_name: file.name ?? "", description: file.description ?? "" },
      }));
      const put = await doFetch(start.upload_url, { method: "PUT", headers: start.headers as Record<string, string>, body: file.data })
        .catch(() => null);
      if (!put?.ok) throw new ApiFailure(put?.status ?? 0, "upload_failed", "The upload didn't finish. Try again.");
      return ok(client.POST("/api/v1/media/{media_id}/complete", { params: { path: { media_id: start.media_id } } }));
    },

    /** Reads a server-sent event stream, calling back for each event. */
    async stream(path: string, body: unknown, on: (event: string, data: any) => void, signal?: AbortSignal) {
      const res = await post(path, body, signal);
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        buffer += value ?? "";
        const frames = buffer.split("\n\n");
        buffer = frames.pop()!;
        for (const f of frames) {
          const event = /^event: (.*)$/m.exec(f)?.[1];
          const data = /^data: (.*)$/m.exec(f)?.[1];
          if (event && data) on(event, JSON.parse(data));
        }
        if (done) return;
      }
    },
  };
}
export type Api = ReturnType<typeof createApi>;

/** Unwraps an openapi-fetch result, throwing ApiFailure with the server's own message. */
export async function ok<T>(p: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await p;
  if (response.ok) return data as T;
  const e = (error as { error?: { code: string; message: string; details?: Record<string, unknown> } } | undefined)?.error;
  if (e?.code) throw new ApiFailure(response.status, e.code, e.message, e.details);
  throw new ApiFailure(response.status, "http_error", response.status >= 500 ? "Elora isn't responding right now. Try again in a moment." : "That didn't work. Try again.");
}
