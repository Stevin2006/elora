import { askedToJoin, joiningMeans, notInYet } from "@elora/core";
import type { JoinSuggestion, UserCard } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { api, ok, useAct, useMe, useT } from "@/lib/data";
import { go } from "./parts";
import { Avatar, Button, H, Row, T } from "./ui";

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
  return <View style={[{ gap: 14 }, todo && { paddingHorizontal: 20, paddingBottom: 14 }]}><H size={19}>{t("Family requests")}</H>
    {incoming.map((r) => <Line key={r.id} who={r.person} text={askedToJoin(r)} hint={joiningMeans(r.member_count)}><Button title="Accept" style={{ flex: 1 }} busy={busy(r.id)} onPress={() => answer.mutate({ id: r.id, act: "accept" })} /><Button tone="soft" title="Decline" style={{ flex: 1 }} disabled={busy(r.id)} onPress={() => answer.mutate({ id: r.id, act: "decline" })} /></Line>)}
    {suggested.map((s) => <Line key={s.family_id + s.person.id} who={s.person} text={notInYet(s)} hint="They join once they accept."><Button small title="Ask to join" busy={ask.isPending && ask.variables === s} onPress={() => ask.mutate(s)} /></Line>)}
    {outgoing.map((r) => <Line key={r.id} who={r.person} text={`You asked ${r.person.name} to join ${r.family_name}.`} hint="They join once they accept."><Button small tone="soft" title="Cancel request" busy={busy(r.id)} onPress={() => answer.mutate({ id: r.id, act: "cancel" })} /></Line>)}</View>;
}
function Line({ who, text, hint, children }: { who: UserCard; text: string; hint: string; children: ReactNode }) {
  const router = useRouter();
  return <View style={{ gap: 10 }}><Pressable accessibilityRole="link" onPress={() => router.push(go(`/people/${who.person_id}`))}><Row><Avatar id={who.id} name={who.name} url={who.avatar_url} /><View style={{ flex: 1 }}><T weight={600}>{text}</T><T size={15} color="muted">{hint}</T></View></Row></Pressable><Row>{children}</Row></View>;
}
