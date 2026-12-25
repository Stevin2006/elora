"use client";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { setTheme, useIsDark } from "@/lib/theme";
/** Switches between light and dark at once, from the top right of the page. "Match my device" is in Settings. */
export function ThemeButton({ className }: { className?: string }) {
  const t = useT(), dark = useIsDark(), Icon = dark ? Sun : Moon, label = t(dark ? "Use light theme" : "Use dark theme");
  return <button type="button" aria-label={label} title={label} onClick={() => setTheme(dark ? "light" : "dark")} className={cn("grid size-11 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-sunken hover:text-text", className)}><Icon aria-hidden className="size-[1.4rem]" strokeWidth={1.9} /></button>;
}
