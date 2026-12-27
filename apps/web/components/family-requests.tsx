"use client";
import { askedToJoin, joiningMeans, notInYet } from "@elora/core";
import type { JoinSuggestion, UserCard } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";
import { api, ok, useAct, useMe } from "@/lib/data";
import { useT } from "@/lib/i18n";
import { Avatar, Button } from "./ui";

type Act = "accept" | "decline" | "cancel";
const touched = [["families"], ["tree"], ["family"], ["person"], ["conversations"], ["notifications"]];
const useRequests = () => useQuery({ queryKey: ["families", "requests"], queryFn: () => ok(api.GET("/api/v1/families/requests")) });
const useAnswer = () => useAct(({ id, act }: { id: string; act: Act }) => {
  const at = { params: { path: { request_id: id } } };
  if (act === "accept") return ok(api.POST("/api/v1/families/requests/{request_id}/accept", at));
  if (act === "decline") return ok(api.POST("/api/v1/families/requests/{request_id}/decline", at));
  return ok(api.DELETE("/api/v1/families/requests/{request_id}", at));
}, { refresh: touched });
/** The marriage is already in the tree of a family you share, so one tap is enough to ask. */
const useAskSpouse = () => { const me = useMe().data; return useAct((s: JoinSuggestion) => ok(api.POST("/api/v1/relationships", { body: { family_id: s.family_id, anchor_person_id: me!.person_id!, relation: "SPOUSE", person_id: s.person.person_id!, is_private: false } })), { refresh: touched, done: "Request sent" }); };
/** Requests to join a family: those sent to you, those you sent, and a husband or wife you could ask. With `user`, only what concerns that person; with `todo`, only what waits for you. */
export function FamilyRequests({ user, todo }: { user?: string; todo?: boolean }) {
  const q = useRequests(), t = useT(), answer = useAnswer(), ask = useAskSpouse(), about = (x: { person: UserCard }) => !user || x.person.id === user;
  const incoming = q.data?.incoming.filter(about) ?? [], outgoing = todo ? [] : q.data?.outgoing.filter(about) ?? [], suggested = q.data?.suggested.filter(about) ?? [];
  if (!incoming.length && !outgoing.length && !suggested.length) return null;
  const busy = (id: string) => answer.isPending && answer.variables?.id === id;
  return (
    <section aria-label={t("Family requests")} className={user ? "" : todo ? "max-h-52 shrink-0 overflow-y-auto border-b border-line px-4 pt-4 sm:px-6" : "mb-8"}><h2 className="mb-1 text-[1.3rem]">{t("Family requests")}</h2>
      <ul className="divide-y divide-line">
        {incoming.map((r) => <Line key={r.id} who={r.person} text={askedToJoin(r)} hint={joiningMeans(r.member_count)}><Button size="sm" busy={busy(r.id)} onClick={() => answer.mutate({ id: r.id, act: "accept" })}>Accept</Button><Button size="sm" tone="soft" disabled={busy(r.id)} onClick={() => answer.mutate({ id: r.id, act: "decline" })}>Decline</Button></Line>)}
        {suggested.map((s) => <Line key={s.family_id + s.person.id} who={s.person} text={notInYet(s)} hint="They join once they accept."><Button size="sm" busy={ask.isPending && ask.variables === s} onClick={() => ask.mutate(s)}>Ask to join</Button></Line>)}
        {outgoing.map((r) => <Line key={r.id} who={r.person} text={`You asked ${r.person.name} to join ${r.family_name}.`} hint="They join once they accept."><Button size="sm" tone="soft" busy={busy(r.id)} onClick={() => answer.mutate({ id: r.id, act: "cancel" })}>Cancel request</Button></Line>)}
      </ul></section>
  );
}
function Line({ who, text, hint, children }: { who: UserCard; text: string; hint: string; children: ReactNode }) {
  return <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3"><Link href={`/people/${who.person_id}`} className="flex min-w-64 flex-1 items-center gap-3 rounded-control"><Avatar id={who.id} name={who.name} url={who.avatar_url} /><span className="min-w-0"><span className="block font-semibold">{text}</span><span className="block text-muted">{hint}</span></span></Link><span className="flex gap-2">{children}</span></li>;
}
