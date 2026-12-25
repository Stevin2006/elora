"use client";
import { AlertDialog as A } from "radix-ui";
import { closeProblem, useProblems } from "@/lib/problem";

const row = "last:rounded-b-2xl min-h-12 w-full border-t border-line px-4 focus-visible:outline-offset-[-3px] hover:bg-sunken active:bg-sunken";
/** The one place problems are shown: a small box over the page that stays until it's closed. */
export function ProblemPopup() {
  const p = useProblems((s) => s.list[0]);
  return (
    <A.Root open={!!p} onOpenChange={(o) => !o && closeProblem()}>
      <A.Portal>
        <A.Overlay className="popup-shade fixed inset-0 z-[80] bg-black/55" />
        <A.Content className="popup fixed left-1/2 top-1/2 z-[80] w-[min(21rem,calc(100%-3rem))] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl bg-surface text-center text-text shadow-lift outline-none">
          <div className="px-6 pb-5 pt-6"><A.Title className="text-[1.2rem]">{p?.title ?? "That didn't work"}</A.Title><A.Description className="mt-1.5 text-muted [overflow-wrap:anywhere]">{p?.text}</A.Description></div>
          {p?.action && <A.Action className={`${row} font-bold text-primary`} onClick={p.action.run}>{p.action.label}</A.Action>}
          <A.Cancel className={`${row} ${p?.action ? "" : "font-bold"}`}>Close</A.Cancel>
        </A.Content>
      </A.Portal>
    </A.Root>
  );
}
