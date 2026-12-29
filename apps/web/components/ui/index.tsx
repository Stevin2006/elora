"use client";
import { ApiFailure } from "@elora/api-client";
import { avatarColours } from "@elora/design-tokens";
import { ChevronLeft, Loader2, X, type LucideIcon } from "lucide-react";
import { Dialog as D, DropdownMenu as M, Switch as S, ToggleGroup as G } from "radix-ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { useSubs, useWide } from "@/lib/nav";
import { SubNav, ViewNav } from "../sub-nav";
import { initials } from "@/lib/format";
import { problem } from "@/lib/problem";
import { Heart } from "../marks";

type Tone = "primary" | "soft" | "quiet" | "danger";
const tones: Record<Tone, string> = {
  primary: "bg-fill text-on-primary hover:brightness-110",
  soft: "bg-tint text-on-tint hover:brightness-97 dark:hover:brightness-125",
  quiet: "text-text hover:bg-sunken",
  danger: "bg-error/10 text-error hover:bg-error/18",
};
export const buttonClass = (tone: Tone = "primary", size: "md" | "sm" = "md") => cn(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-control font-semibold transition-[background,filter,transform] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50",
  size === "md" ? "min-h-11 px-5" : "min-h-9 px-3.5 text-[0.95rem]", tones[tone]);

export function Button({ tone, size, busy, icon: Icon, children, className, ...p }: ComponentProps<"button"> & { tone?: Tone; size?: "md" | "sm"; busy?: boolean; icon?: LucideIcon }) {
  const t = useT();
  return (
    <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy || undefined} className={cn(buttonClass(tone, size), className)}>
      {busy ? <Loader2 className="size-[1.1em] animate-spin" aria-hidden /> : Icon && <Icon className="size-[1.15em]" aria-hidden />}{typeof children === "string" ? t(children) : children}
    </button>
  );
}
export function IconButton({ label, icon: Icon, className, filled, ...p }: ComponentProps<"button"> & { label: string; icon: LucideIcon; filled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} {...p} className={cn("grid size-11 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-sunken hover:text-text disabled:pointer-events-none disabled:opacity-40", className)}>
      <Icon className="size-[1.35rem]" fill={filled ? "currentColor" : "none"} aria-hidden />
    </button>
  );
}

const control = "w-full rounded-control border border-line bg-surface px-4 py-2.5 outline-none transition-[border-color,box-shadow] placeholder:text-muted focus:border-primary focus:ring-1 focus:ring-primary aria-invalid:border-error";
export const Input = ({ className, ...p }: ComponentProps<"input">) => <input {...p} className={cn(control, "min-h-11", className)} />;
export const Textarea = ({ className, ...p }: ComponentProps<"textarea">) => <textarea rows={3} {...p} className={cn(control, "resize-none [field-sizing:content] max-h-72", className)} />;
export const Select = ({ className, ...p }: ComponentProps<"select">) => <select {...p} className={cn(control, "min-h-11 pr-8", className)} />;

/** Label, control, then either a hint or an error, wired together for screen readers. */
export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string | null; children: (p: { id: string; "aria-describedby"?: string; "aria-invalid"?: true }) => ReactNode }) {
  const id = useId();
  const note = error || hint;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-semibold">{label}</label>
      {children({ id, ...(note ? { "aria-describedby": `${id}-n` } : {}), ...(error ? { "aria-invalid": true as const } : {}) })}
      {note && <p id={`${id}-n`} role={error ? "alert" : undefined} className={cn("text-[0.95rem]", error ? "text-error" : "text-muted")}>{note}</p>}
    </div>
  );
}

export function Avatar({ id, name, url, size = 44, online, faded, className }: { id: string; name: string; url?: string | null; size?: number; online?: boolean; faded?: boolean; className?: string }) {
  const [bg, fg] = avatarColours(id);
  return (
    <span className={cn("relative inline-block shrink-0", className)} style={{ width: size, height: size }}>
      {url ? <img src={url} alt="" className={cn("size-full rounded-full object-cover", faded && "grayscale")} /> : (
        <span aria-hidden className="grid size-full place-items-center rounded-full font-semibold" style={{ background: bg, color: fg, fontSize: size * 0.36, filter: faded ? "saturate(.35)" : undefined }}>{initials(name)}</span>
      )}
      {online && <span className="absolute bottom-0 right-0 size-[28%] max-w-3.5 max-h-3.5 rounded-full bg-success ring-[2.5px] ring-surface"><span className="sr-only">Online</span></span>}
    </span>
  );
}

export function Dialog({ open, onClose, title, description, children, wide }: { open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode; wide?: boolean }) {
  return (
    <D.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/50 data-[state=open]:animate-[rise_.2s]" />
        <D.Content {...(description ? {} : { "aria-describedby": undefined })} className={cn("rise fixed z-50 flex max-h-[92dvh] flex-col bg-surface shadow-lift outline-none max-sm:inset-x-0 max-sm:bottom-0 max-sm:rounded-t-card sm:left-1/2 sm:top-1/2 sm:w-[calc(100%-3rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-card", wide ? "sm:max-w-2xl" : "sm:max-w-lg")}>
          <header className="flex items-start gap-4 px-6 pb-3 pt-5">
            <div className="min-w-0 flex-1"><D.Title className="text-[1.35rem]">{title}</D.Title>{description && <D.Description className="mt-1 text-muted">{description}</D.Description>}</div>
            <D.Close asChild><IconButton label="Close" icon={X} className="-mr-2 -mt-1" /></D.Close>
          </header>
          <div className="overflow-y-auto px-6 pb-6 pt-1">{children}</div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export function Menu({ trigger, items }: { trigger: ReactNode; items: ({ label: string; icon?: LucideIcon; onSelect: () => void; danger?: boolean } | false | null | undefined)[] }) {
  return (
    <M.Root>
      <M.Trigger asChild>{trigger}</M.Trigger>
      <M.Portal>
        <M.Content align="end" sideOffset={6} collisionPadding={10} className="rise z-50 min-w-52 rounded-card bg-surface p-1.5 shadow-lift ring-1 ring-line">
          {items.map((i) => i && (
            <M.Item key={i.label} onSelect={i.onSelect} className={cn("flex min-h-10 cursor-pointer items-center gap-3 rounded-xl px-3 outline-none data-[highlighted]:bg-sunken", i.danger && "text-error")}>
              {i.icon && <i.icon className="size-[1.15rem]" aria-hidden />}{i.label}
            </M.Item>
          ))}
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}

export function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start gap-4 py-3">
      <div className="min-w-0 flex-1"><label htmlFor={id} className="font-semibold">{label}</label>{hint && <p id={`${id}-h`} className="text-[0.95rem] text-muted">{hint}</p>}</div>
      <S.Root id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} aria-describedby={hint ? `${id}-h` : undefined} className="relative mt-0.5 h-7 w-12 shrink-0 rounded-full bg-muted/45 transition-colors disabled:opacity-50 data-[state=checked]:bg-fill">
        <S.Thumb className="block size-5.5 translate-x-[3px] rounded-full bg-white shadow transition-transform duration-200 data-[state=checked]:translate-x-[23px]" />
      </S.Root>
    </div>
  );
}

/** Picks one of a few views. A radio group rather than tabs, because the content below isn't a set of panels. */
export function Tabs<V extends string>({ value, onChange, options, label }: { value: V; onChange: (v: V) => void; options: readonly (readonly [V, string])[]; label: string }) {
  const t = useT();
  return (
    <G.Root type="single" value={value} onValueChange={(v) => v && onChange(v as V)} aria-label={label} className="flex gap-1.5 overflow-x-auto p-0.5 pb-1 [scrollbar-width:none]">
      {options.map(([v, text]) => <G.Item key={v} value={v} className="min-h-10 shrink-0 rounded-control px-3.5 font-semibold text-muted transition-colors hover:text-text data-[state=on]:bg-tint data-[state=on]:text-on-tint">{t(text)}</G.Item>)}
    </G.Root>
  );
}

export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cn("skeleton rounded-control", className)} />;
export const SkeletonList = ({ n = 5, className }: { n?: number; className?: string }) => (
  <div role="status" aria-label="Loading" className="grid gap-3">{Array.from({ length: n }, (_, i) => <Skeleton key={i} className={cn("h-16", className)} />)}</div>
);
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  const t = useT();
  return (
    <div className="rise mx-auto grid max-w-sm justify-items-center gap-3 px-4 py-14 text-center">
      <Heart size={64} className="opacity-80" /><h2 className="mt-2 text-xl">{t(title)}</h2>
      {children && <p className="text-muted">{children}</p>}{action && <div className="mt-2">{action}</div>}
    </div>
  );
}
export function Notice({ children, tone = "info", title }: { children: ReactNode; tone?: "info" | "error"; title?: string }) {
  return <div role={tone === "error" ? "alert" : "note"} className={cn("rounded-control px-4 py-3", tone === "error" ? "bg-error/10 text-error" : "bg-tint text-on-tint")}>{title && <p className="font-semibold">{title}</p>}{children}</div>;
}
export const Badge = ({ children, className }: { children: ReactNode; className?: string }) => <span className={cn("inline-flex items-center gap-1 rounded-md bg-tint px-2 py-0.5 text-[0.9rem] font-semibold text-on-tint", className)}>{children}</span>;

/** The sections of Family share the tree's frame: as wide as the screen, with title and tabs in the same spot, so nothing jumps between them. */
export function Page({ title, back, actions, children, intro }: { title: string; back?: boolean | string; actions?: ReactNode; children: ReactNode; intro?: ReactNode }) {
  const router = useRouter(), t = useT(), top = !!useSubs().now, wide = useWide(), said = intro && <p className={cn("max-w-[60ch] text-muted", wide ? "mb-7" : "mt-1.5")}>{intro}</p>;
  return (
    <div className={cn("w-full px-4 pb-14 sm:px-6", wide ? "pt-3 lg:pt-7" : "mx-auto max-w-[56rem] pt-3 lg:pt-9")}>
      <header className={cn("flex gap-2", wide ? "min-h-14 items-center pb-3 lg:pr-12" : "mb-6 items-start lg:max-[68.5rem]:pr-12")}>
        {back && (typeof back === "string" ? <Link href={back} aria-label="Back" className={cn("-ml-2 grid size-11 place-items-center rounded-full text-muted hover:bg-sunken", !wide && "-mt-1", top && "lg:hidden")}><ChevronLeft aria-hidden /></Link>
          : <IconButton label="Back" icon={ChevronLeft} className="-ml-2 -mt-1" onClick={() => router.back()} />)}
        <div className="min-w-0 flex-1"><h1 className="text-[1.9rem] [overflow-wrap:anywhere] sm:text-[2.2rem]">{t(title)}</h1>{!wide && said}</div>
        {actions}
      </header>
      <SubNav className={wide ? "-mx-4 mb-6 px-4 sm:-mx-6 sm:px-6" : "-mt-2 mb-6"} /><ViewNav className="-mt-2 mb-6" />
      {wide && said}{children}
    </div>
  );
}
/** Says why in the pop-up, and leaves a quiet way to try again where the content would have been. */
export function LoadFailed({ error, retry, children }: { error: Error; retry?: () => void; children?: ReactNode }) {
  const again = useRef(retry);
  useEffect(() => { again.current = retry; }, [retry]);
  // A 401 means the session ended, and the sign-in page takes over.
  useEffect(() => { if (!(error instanceof ApiFailure && error.status === 401)) problem(error.message, { title: "This couldn't be loaded", action: again.current && { label: "Try again", run: () => again.current?.() } }); }, [error]);
  return <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-muted"><p>This couldn't be loaded.</p>{retry && <Button tone="soft" size="sm" onClick={retry}>Try again</Button>}{children}</div>;
}
/** One place for the three states every list shares. */
export function Loaded<Q>({ query, children, loading }: { query: { data: Q | undefined; error: Error | null; refetch: () => unknown }; children: (d: Q) => ReactNode; loading?: ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.error) return <LoadFailed error={query.error} retry={() => void query.refetch()} />;
  return <>{loading ?? <SkeletonList />}</>;
}
export function DateChip({ at }: { at: number }) {
  const d = new Date(at);
  return <span aria-hidden className="grid size-[42px] shrink-0 place-content-center rounded-xl bg-tint text-center text-on-tint"><span className="text-[1.15rem] font-bold leading-none">{d.getDate()}</span><span className="text-[0.72rem] font-semibold leading-tight">{d.toLocaleDateString("en-IN", { month: "short" })}</span></span>;
}
