"use client";
import { kinName } from "@elora/core";
import type { components } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { MessageCircle, Phone, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { cn } from "@/lib/cn";
import { api, ok, useAct, useFamilies } from "@/lib/data";
import { since, when } from "@/lib/format";
import { useLang, useT } from "@/lib/i18n";
import { useBriefing } from "./briefing";
import { CallSheet } from "./call";
import { Marigold, Sparkle } from "./marks";
import { Avatar, Button, buttonClass, Skeleton } from "./ui";

type Near = components["schemas"]["Near"];
const DROP = 46;
/** How far the string hangs at a point from 0 to 1 along it. */
const sag = (x: number) => 4 * DROP * x * (1 - x);
const kin = (p: Near["person"], lang: string) => kinName(p.relationship, lang, true);
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const first = (p: Near["person"]) => p.name.split(" ")[0]!;

/**
 * The flower string over the family's door. The closest relatives hang from it, those you talked to lately on the left.
 * Pressing a face shows what is worth asking about, and how to reach them.
 */
export function Garland() {
  const t = useT(), lang = useLang(), circle = useQuery({ queryKey: ["circle"], staleTime: 30_000, queryFn: () => ok(api.GET("/api/v1/april/circle")) });
  const idea = useQuery({ queryKey: ["april", "suggestion"], staleTime: 120_000, queryFn: () => ok(api.GET("/api/v1/april/suggestion")) });
  const [picked, setPicked] = useState<string | null>(null), list = circle.data, box = useRef<HTMLDivElement>(null);
  const now = list?.find((x) => x.person.id === picked) ?? list?.find((x) => x.person.id === idea.data?.person.id) ?? list?.[0], id = now?.person.id;
  useEffect(() => { const b = box.current, on = b?.querySelector<HTMLElement>('[aria-pressed="true"]'); if (b && on) { const x = b.getBoundingClientRect(), y = on.getBoundingClientRect(); b.scrollLeft += y.left + y.width / 2 - x.left - x.width / 2; } }, [id]);
  if (circle.error || (list && !list.length)) return <NoOne />;
  const n = list?.length ?? 7, at = (i: number) => (i + 0.5) / n;
  return (
    <section aria-label="Your family circle">
      <div ref={box} className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:-mx-6 sm:px-6">
        <div className="relative" style={{ minWidth: n * 82 }}>
          <svg viewBox="0 0 100 60" preserveAspectRatio="none" className="absolute inset-x-0 top-2 h-[60px] w-full overflow-visible" aria-hidden><path d={`M0 0Q50 ${DROP * 2} 100 0`} fill="none" stroke="var(--turmeric)" strokeWidth={2} vectorEffect="non-scaling-stroke" /></svg>
          {Array.from({ length: n * 4 + 1 }, (_, i) => i / (n * 4)).map((x, i) => <span key={x} aria-hidden className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${x * 100}%`, top: 8 + sag(x) }}><Marigold size={i % 2 ? 11 : 15} /></span>)}
          <ul className="relative flex">{list ? list.map((x, i) => { const on = x.person.id === id; return (
            <li key={x.person.id} className="rise min-w-0 flex-1" style={{ "--i": i, paddingTop: 8 + sag(at(i)) } as CSSProperties}>
              <button type="button" aria-pressed={on} aria-label={`${x.person.name}${kin(x.person, lang) ? `, ${kin(x.person, lang)}` : ""}. ${x.last_talked_at ? `Talked ${since(x.last_talked_at)}` : "You haven't talked here yet"}`} onClick={() => setPicked(x.person.id)} className="group grid w-full justify-items-center text-center">
                <span aria-hidden className="h-5 w-0.5 bg-turmeric" />
                <span className={cn("grid rounded-full p-[3px] ring-[3px] transition-[box-shadow,transform] duration-200 ease-out group-hover:-rotate-3", on ? "ring-fill" : "ring-transparent group-hover:ring-tint")}><Avatar id={x.person.id} name={x.person.name} url={x.person.avatar_url} size={64} /></span>
                <span className={cn("mt-1.5 max-w-full truncate px-1 font-semibold leading-tight", on && "text-primary")}>{first(x.person)}</span>
                <span className="text-[0.88rem] text-muted">{x.last_talked_at ? when(x.last_talked_at, lang) : t("Not yet")}</span>
              </button>
            </li>); }) : Array.from({ length: n }, (_, i) => <li key={i} className="flex flex-1 justify-center" style={{ paddingTop: 28 + sag(at(i)) }}><Skeleton className="size-[70px] rounded-full" /></li>)}</ul>
        </div>
      </div>
      {now ? <Reach key={now.person.id} x={now} call={t("Call")} message={t("Message")} /> : <Skeleton className="mx-auto mt-8 h-32 max-w-xl" />}
    </section>
  );
}
/** One relative: the thing most worth asking about, then a call. */
function Reach({ x: { person: p, last_talked_at }, call, message }: { x: Near; call: string; message: string }) {
  const router = useRouter(), t = useT(), lang = useLang(), english = lang === "en-IN", brief = useBriefing(p.id), [calling, setCalling] = useState(false), items = brief.data?.enabled ? brief.data.items : [];
  const write = useAct(() => ok(api.POST("/api/v1/conversations/direct", { body: { user_id: p.user_id! } })), { refresh: [["conversations"]], onDone: (c) => router.push(`/messages/${c.id}`) });
  const facts = [upper(kin(p, lang)), last_talked_at ? (english ? `Talked ${since(last_talked_at)}` : when(last_talked_at, lang)) : ""].filter(Boolean).join(" · ");
  return (
    <div className="mx-auto mt-7 grid max-w-xl justify-items-center gap-4 text-center">
      <div className="grid min-h-[7.5rem] content-start gap-1.5" aria-live="polite">
        <p className="text-muted">{facts}</p>
        {brief.isLoading ? <Skeleton className="mx-auto h-9 w-80 max-w-full" /> : <>
          <p className="display text-[1.7rem] sm:text-[2rem]">{items[0] ? <Link href={items[0].link} className="underline-offset-4 hover:underline">{items[0].text.replace(/^Their /, `${first(p)}'s `)}</Link> : english ? `Say hello to ${first(p)}` : t("Say hello")}</p>
          {items.slice(1, 3).map((i) => <p key={i.source_id + i.kind} className="text-muted"><Link href={i.link} className="underline-offset-4 hover:underline">{i.text}</Link></p>)}</>}
      </div>
      <div className="flex flex-wrap justify-center gap-2.5">
        <Button icon={Phone} className="min-h-12 px-7 text-[1.1rem]" onClick={() => setCalling(true)} aria-label={`${call} ${first(p)}`}>{english ? `${call} ${first(p)}` : call}</Button>
        <Button tone="soft" icon={MessageCircle} className="min-h-12" busy={write.isPending} onClick={() => write.mutate()}>{message}</Button>
      </div>
      {!!items.length && <p className="text-[0.95rem] text-muted"><Sparkle size={15} className="mr-1.5 inline align-[-2px]" />{t("April picked this from what was shared with you. Only you see it.")}</p>}
      <CallSheet open={calling} onClose={() => setCalling(false)} user={{ id: p.user_id!, name: p.name, person_id: p.id }} />
    </div>
  );
}
function NoOne() {
  const family = useFamilies().data?.[0];
  return (
    <section aria-label="Your family circle" className="grid justify-items-center gap-4 py-6 text-center">
      <span className="flex gap-3" aria-hidden>{[13, 17, 21, 17, 13].map((s, i) => <Marigold key={i} size={s} />)}</span>
      <p className="display text-[1.8rem]">Hang your first garland</p>
      <p className="max-w-[44ch] text-muted">Relatives you invite appear here, with something worth asking them about whenever you open Elora.</p>
      <Link href={family ? `/families/${family.id}` : "/families"} className={buttonClass()}><Plus className="size-5" aria-hidden />{family ? "Invite a relative" : "Create or join a family"}</Link>
    </section>
  );
}
