import { kolam } from "@elora/design-tokens";
import { cn } from "@/lib/cn";

export type KolamState = "idle" | "listening" | "thinking" | "speaking";
/** April's mark: one unbroken line around separate dots. It keeps travelling while she thinks. */
export function Kolam({ size = 28, state = "idle", weight = 5.5, className, label }: { size?: number; state?: KolamState; weight?: number; className?: string; label?: string }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} data-state={state} className={cn("kolam shrink-0 text-primary", className)} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <path className="kolam-line" d={kolam.path} pathLength={1} fill="none" stroke="currentColor" strokeWidth={weight} strokeLinecap="round" />
      <g className="kolam-dots" fill="var(--turmeric)">{kolam.dots.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={weight * 0.75} />)}</g>
    </svg>
  );
}
export const Wordmark = ({ className }: { className?: string }) => (
  <span className={cn("display inline-flex items-center gap-2.5 text-[1.45rem]", className)}><Kolam size={34} />Elora</span>
);
