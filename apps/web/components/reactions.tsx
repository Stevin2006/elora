"use client";
import type { Emoji } from "@elora/shared-types";
import { SmilePlus } from "lucide-react";
import { Popover as P } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
export const EMOJI: [Emoji, string][] = [["❤️", "Love"], ["😂", "Laugh"], ["😮", "Wow"], ["😢", "Sad"], ["🙏", "Thanks"], ["🎉", "Celebrate"], ["👍", "Good"]];
export function ReactionPicker({ mine, onPick, trigger }: { mine: string | null; onPick: (e: Emoji | null) => void; trigger?: ReactNode }) {
  return (
    <P.Root><P.Trigger asChild>{trigger ?? <button type="button" aria-label="React" className="grid size-11 place-items-center rounded-full text-muted hover:bg-sunken"><SmilePlus className="size-5" aria-hidden /></button>}</P.Trigger>
      <P.Portal><P.Content sideOffset={6} collisionPadding={10} className="rise z-50 flex rounded-full bg-surface p-1 shadow-lift ring-1 ring-line">
        {EMOJI.map(([e, name]) => <P.Close asChild key={e}><button type="button" aria-label={name} aria-pressed={mine === e} onClick={() => onPick(mine === e ? null : e)} className={cn("grid size-11 place-items-center rounded-full text-[1.4rem] transition-transform hover:scale-120", mine === e && "bg-tint")}>{e}</button></P.Close>)}
      </P.Content></P.Portal></P.Root>
  );
}
