import { heart, sparkle } from "@elora/design-tokens";
import { cn } from "@/lib/cn";

/** Elora's mark: two relatives inside a heart. `busy` makes it beat while something opens. */
export function Heart({ size = 34, className, busy, label, people = "#fff" }: { size?: number; className?: string; people?: string; busy?: boolean; label?: string }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={cn("shrink-0 text-fill", busy && "beat", className)} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <path d={heart.outline} fill="currentColor" />
      <g fill={people}>{heart.heads.map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} />)}{heart.bodies.map((d) => <path key={d} d={d} />)}</g>
    </svg>
  );
}
export const Wordmark = ({ className }: { className?: string }) => (
  <span className={cn("display inline-flex items-center gap-2 text-[1.45rem]", className)}><Heart />Elora</span>
);

export type AprilState = "idle" | "listening" | "thinking" | "speaking";
export function Sparkle({ size = 22, className }: { size?: number; className?: string }) {
  return <svg viewBox="0 0 100 100" width={size} height={size} className={cn("shrink-0 text-primary", className)} aria-hidden><path d={sparkle} fill="none" stroke="currentColor" strokeWidth={9} strokeLinejoin="round" /></svg>;
}
/** April's sparkle in a round badge. Its ring turns while she thinks, and it breathes while she listens or speaks. */
export function April({ size = 40, state = "idle", className }: { size?: number; state?: AprilState; className?: string }) {
  return <span aria-hidden data-state={state} className={cn("april relative inline-grid shrink-0 place-items-center rounded-full bg-tint", className)} style={{ width: size, height: size }}><Sparkle size={size * 0.56} /></span>;
}
/** A marigold from the garland. It marks where you are and what is new. */
export function Marigold({ size = 14, className }: { size?: number; className?: string }) {
  return <svg viewBox="-12 -12 24 24" width={size} height={size} className={cn("shrink-0", className)} aria-hidden>{[0, 45, 90, 135, 180, 225, 270, 315].map((a) => <circle key={a} cx={7 * Math.cos((a * Math.PI) / 180)} cy={7 * Math.sin((a * Math.PI) / 180)} r={4.6} fill="var(--turmeric)" />)}<circle r={5.2} fill="#D97F06" /></svg>;
}
