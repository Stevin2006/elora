import { ApiFailure, createApi, toFailure } from "@elora/api-client";
import type { Tokens } from "@elora/shared-types";
import * as SecureStore from "expo-secure-store";
import { create } from "zustand";

/** 10.0.2.2 is how the Android emulator reaches this computer. Use your computer's network address for a real phone. */
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? "http://10.0.2.2:8000";
const KEY = "elora.refresh";
/** Refresh token: Android Keystore. Access token: memory only. */
const vault = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
let access: { value: string; until: number } | null = null;
export const useSession = create<{ state: "loading" | "in" | "out" }>(() => ({ state: "loading" }));

const current = () => (access && access.until > Date.now() ? access.value : null);
async function keep(t: Tokens) {
  await SecureStore.setItemAsync(KEY, t.refresh_token, vault); // saved first: the old one stops working once this one is used
  access = { value: t.access_token, until: Date.now() + (t.expires_in - 30) * 1000 };
  useSession.setState({ state: "in" });
  return t.access_token;
}
export async function anonymous<T>(path: string, body: unknown, token?: string | null): Promise<T> {
  const res = await fetch(`${API_URL}/api/v1${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })
    .catch(() => { throw new ApiFailure(0, "offline", "You're offline or Elora can't be reached. Check your connection and try again."); });
  if (!res.ok) throw await toFailure(res);
  return res.json() as Promise<T>;
}
async function forget() { access = null; await SecureStore.deleteItemAsync(KEY); useSession.setState({ state: "out" }); }

let renewing: Promise<string | null> | null = null;
/** Refresh tokens rotate on use, so only one refresh may run at a time. */
const renew = () => (renewing ??= (async () => {
  const refresh_token = await SecureStore.getItemAsync(KEY);
  if (!refresh_token) { useSession.setState({ state: "out" }); return null; }
  try { return await keep(await anonymous<Tokens>("/auth/refresh", { refresh_token })); }
  catch (e) { if (e instanceof ApiFailure && e.status === 401) { await forget(); return null; } throw e; }
})().finally(() => { renewing = null; }));

/** Whether this server lets people try the invented family. Any problem counts as no. */
export const demoOpen = () => fetch(`${API_URL}/api/v1/auth/demo`).then(async (r) => r.ok && !!((await r.json()) as { available: boolean }).available).catch(() => false);
export const signIn = async (action: "demo" | "login" | "login/code" | "verify" | "recover", body: unknown) => { await keep(await anonymous<Tokens>(`/auth/${action}`, body)); };
export async function signOut() { await anonymous("/auth/logout", {}, current()).catch(() => null); await forget(); }
export const accessToken = async () => current() ?? renew();
export const api = createApi({ baseUrl: API_URL, getToken: current, refresh: renew });
export async function restore() {
  const saved = await SecureStore.getItemAsync(KEY).catch(() => null);
  useSession.setState({ state: saved ? "in" : "out" });
}
