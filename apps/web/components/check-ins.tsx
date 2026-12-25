"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { api, ok, useAct } from "@/lib/data";
import { since } from "@/lib/format";
import { Sparkle } from "./marks";
import { Button, buttonClass } from "./ui";
const KIND: Record<string, string> = { HURTFUL_WORDS: "Some words may have hurt", FRUSTRATION: "Someone sounded frustrated", MISUNDERSTANDING: "It may have been a misunderstanding" };
export const useSignals = () => useQuery({ queryKey: ["mediation", "signals"], queryFn: () => ok(api.GET("/api/v1/mediation/signals")) });
/** What April noticed by herself after a chat went quiet. Private to this person, and easy to wave away. */
export function CheckIns({ person }: { person?: string }) {
  const list = useSignals().data?.filter((s) => !person || s.person_id === person);
  const dismiss = useAct((signal_id: string) => ok(api.POST("/api/v1/mediation/signals/{signal_id}/dismiss", { params: { path: { signal_id } } })), { refresh: [["mediation", "signals"], ["notifications"]] });
  if (!list?.length) return null;
  return <ul aria-label="April's check-ins" className={person ? "border-b border-line px-3 py-2 sm:px-5" : "grid gap-3"}>{list.map((s) => <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card bg-tint p-3 pl-4 text-on-tint"><Sparkle size={24} className="shrink-0" /><p className="min-w-56 flex-1"><strong>{KIND[s.kind] ?? "Something felt tense"}{!person && ` between you and ${s.person_name}`}.</strong> Noticed {since(s.created_at)}. Only you see this, and April may be wrong.</p><span className="flex gap-1"><Link href={`/reconnect?signal=${s.id}`} className={buttonClass("primary", "sm")}>Talk it through</Link><Button size="sm" tone="quiet" onClick={() => dismiss.mutate(s.id)}>It's fine</Button></span></li>)}</ul>;
}
