"use client";
import { useSyncExternalStore } from "react";

export type Theme = "system" | "light" | "dark";
const EVENT = "elora-theme", night = () => matchMedia("(prefers-color-scheme: dark)").matches;
const chosen = (): Theme => { try { const t = localStorage.getItem(EVENT); return t === "light" || t === "dark" ? t : "system"; } catch { return "system"; } };
const paint = () => { const t = chosen(); document.documentElement.dataset.theme = t === "system" ? (night() ? "dark" : "light") : t; };
function subscribe(f: () => void) {
  const device = matchMedia("(prefers-color-scheme: dark)"), on = () => { paint(); f(); };
  window.addEventListener(EVENT, on); window.addEventListener("storage", on); device.addEventListener("change", on);
  return () => { window.removeEventListener(EVENT, on); window.removeEventListener("storage", on); device.removeEventListener("change", on); };
}
/** Kept on this device. layout.tsx applies it before the first paint. */
export function setTheme(t: Theme) { try { if (t === "system") localStorage.removeItem(EVENT); else localStorage.setItem(EVENT, t); } catch { /* private window */ } window.dispatchEvent(new Event(EVENT)); }
export const useTheme = () => useSyncExternalStore(subscribe, chosen, () => "system" as Theme);
export const useIsDark = () => useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme === "dark", () => false);
