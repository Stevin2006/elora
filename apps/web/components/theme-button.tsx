"use client";
import { Moon, Sun } from "lucide-react";
import { useT } from "@/lib/i18n";
import { setTheme, useIsDark } from "@/lib/theme";
/** Switches between light and dark at once. "Match my device" is in Settings. */
export function ThemeButton({ className, size = "size-[1.4rem]", label }: { className?: string; size?: string; label?: boolean }) {
  const t = useT(), dark = useIsDark(), Icon = dark ? Sun : Moon;
  return <button type="button" aria-label={t(dark ? "Use light theme" : "Use dark theme")} title={t(dark ? "Use light theme" : "Use dark theme")} onClick={() => setTheme(dark ? "light" : "dark")} className={className}><Icon aria-hidden className={size} strokeWidth={1.9} />{label && <span>{t(dark ? "Light" : "Dark")}</span>}</button>;
}
