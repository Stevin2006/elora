"use client";
import { ApiFailure, createApi, toFailure } from "@elora/api-client";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

let token: { value: string; until: number } | null = null;
const listeners = new Set<() => void>();
export const onSignedOut = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

type Granted = { access_token: string; expires_in: number };
const keep = (t: Granted) => { token = { value: t.access_token, until: Date.now() + (t.expires_in - 30) * 1000 }; return t.access_token; };
const current = () => (token && token.until > Date.now() ? token.value : null);

async function session(action: string, body: unknown = {}): Promise<Granted> {
  const res = await fetch(`/session/${action}`, {
    method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token.value}` } : {}) },
  }).catch(() => { throw new ApiFailure(0, "offline", "You're offline or Elora can't be reached. Check your connection and try again."); });
  if (!res.ok) throw await toFailure(res);
  return res.json();
}

/** Refresh tokens rotate on use, so tabs take turns: two at once would look like a stolen token. */
async function renew(): Promise<string | null> {
  const run = async (again = true): Promise<string | null> => {
    try {
      return keep(await session("refresh"));
    } catch (e) {
      if (e instanceof ApiFailure && e.code === "refresh_raced" && again) return run(false);
      if (e instanceof ApiFailure && e.status === 401) { token = null; listeners.forEach((f) => f()); return null; }
      throw e;
    }
  };
  return navigator.locks ? navigator.locks.request("elora-refresh", () => run()) : run();
}

export const signIn = async (action: "login" | "login-code" | "verify" | "recover", body: unknown) => { keep(await session(action, body)); };
export async function signOut() {
  await session("logout").catch(() => null);
  token = null;
  listeners.forEach((f) => f());
}
export const accessToken = async () => current() ?? renew();
export const api = createApi({ baseUrl: API_URL, getToken: current, refresh: renew });

/** For the few calls made before signing in. */
export async function anonymous<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_URL}/api/v1${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    .catch(() => { throw new ApiFailure(0, "offline", "You're offline or Elora can't be reached. Check your connection and try again."); });
  if (!res.ok) throw await toFailure(res);
  return res.json();
}
