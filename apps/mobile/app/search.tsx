import { ago, sentence, standing } from "@elora/core";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { BookOpen, CalendarDays, MessageCircle, Newspaper } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { go } from "@/components/parts";
import { Avatar, Empty, H, Input, Notice, Row, Screen, Skeleton, T, useC } from "@/components/ui";
import { api, ok, say, useSettled } from "@/lib/data";
const ICON = { POST: Newspaper, MESSAGE: MessageCircle, STORY: BookOpen, EVENT: CalendarDays };
export default function Search() {
  const { q: from } = useLocalSearchParams<{ q?: string }>(), c = useC(), router = useRouter(), [text, setText] = useState(from ?? ""), q = useSettled(text), on = q.length > 1;
  const people = useQuery({ queryKey: ["search", "people", q], enabled: on, placeholderData: keepPreviousData, queryFn: () => ok(api.GET("/api/v1/relationships/search", { params: { query: { q } } })) }), things = useQuery({ queryKey: ["search", "things", q], enabled: on, placeholderData: keepPreviousData, queryFn: () => ok(api.GET("/api/v1/search", { params: { query: { q } } })) }), bad = people.error ?? things.error, done = people.data && things.data;
  return <Screen back title="Search" intro="Relatives, friends, posts, messages, stories and events you can already open. Anyone else, by their exact username."><Input accessibilityLabel="Search" autoFocus value={text} onChangeText={setText} placeholder="A name, a recipe, a place" maxLength={60} />{on && (bad ? <Notice error>{say(bad)}</Notice> : !done ? <Skeleton /> : !people.data.length && !things.data.length ? <Empty title={`Nothing for "${q}"`}>Try a shorter word, or another spelling. To find someone outside your family, type their whole username.</Empty> : <>
    {people.data.length > 0 && <><H>People</H>{people.data.map((d) => { const p = d.person; return <Pressable key={p.id} accessibilityRole="link" onPress={() => router.push(go(`/people/${p.id}`))}><Row><Avatar id={p.id} name={p.name} url={p.avatar_url} /><View style={{ flex: 1 }}><T weight={600}>{p.name}</T><T size={15} color="muted">{standing(d)}{!d.in_my_networks && d.relationships.length ? " · Through the tree" : ""}</T></View></Row></Pressable>; })}</>}
    {things.data.length > 0 && <><H>Posts, messages and stories</H>{things.data.map((h) => { const Icon = ICON[h.kind]; return <Pressable key={h.kind + h.id} accessibilityRole="link" onPress={() => router.push(go(h.link))}><Row style={{ alignItems: "flex-start" }}><View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.tint, alignItems: "center", justifyContent: "center" }}><Icon size={20} color={c.primary} /></View><View style={{ flex: 1 }}><T weight={600}>{h.title || h.author?.name || sentence(h.kind)}</T><T lines={2}>{h.excerpt}</T><T size={15} color="muted">{sentence(h.kind)} · {ago(h.when)}</T></View></Row></Pressable>; })}</>}</>)}</Screen>;
}
