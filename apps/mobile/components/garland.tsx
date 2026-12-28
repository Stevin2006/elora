import { kinName, since, when } from "@elora/core";
import { brand } from "@elora/design-tokens";
import type { components } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { MessageCircle, Phone, Plus } from "lucide-react-native";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import Svg, { Circle, G, Path } from "react-native-svg";
import { api, ok, openDirect, useAct, useFamilies, useLang, useT } from "@/lib/data";
import { Sparkle } from "./marks";
import { CallSheet, go } from "./parts";
import { Avatar, Button, Row, Skeleton, T, useC } from "./ui";
type Near = components["schemas"]["Near"];
const DROP = 40, EACH = 84, HEART = "#D97F06", ANGLES = [0, 45, 90, 135, 180, 225, 270, 315].map((a) => (a * Math.PI) / 180);
/** How far the string hangs at a point from 0 to 1 along it. */
const sag = (x: number) => 4 * DROP * x * (1 - x);
export const Flower = ({ x, y, size }: { x: number; y: number; size: number }) => <G transform={`translate(${x} ${y}) scale(${size / 24})`}>{ANGLES.map((a) => <Circle key={a} cx={7 * Math.cos(a)} cy={7 * Math.sin(a)} r={4.6} fill={brand.turmeric} />)}<Circle r={5.2} fill={HEART} /></G>;
export const Marigold = ({ size = 14 }: { size?: number }) => <Svg width={size} height={size} accessible={false}><Flower x={size / 2} y={size / 2} size={size} /></Svg>;
/** A few short strands, for the top of the welcome screen. */
export function Strands({ width, height }: { width: number; height: number }) {
  const lengths = [0.42, 0.66, 0.92, 0.6, 0.8, 0.5];
  return <Svg width={width} height={height} accessible={false}>{lengths.map((l, i) => { const x = ((i + 0.5) / lengths.length) * width, end = l * (height - 24), n = Math.max(3, Math.round(end / 28)); return <G key={i}><Path d={`M${x} 0V${end}`} stroke={brand.turmeric} strokeWidth={1.5} />{Array.from({ length: n }, (_, k) => <Flower key={k} x={x} y={((k + 0.5) / n) * end} size={k % 2 ? 18 : 24} />)}<Flower x={x} y={end} size={38} /></G>; })}</Svg>;
}
const first = (p: Near["person"]) => p.name.split(" ")[0]!, kin = (p: Near["person"], lang: string) => kinName(p.relationship, lang, true), upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The flower string over the family's door, with the closest relatives hanging from it. Pressing one shows what to ask about. */
export function Garland() {
  const c = useC(), t = useT(), lang = useLang(), screen = useWindowDimensions().width, box = useRef<ComponentRef<typeof ScrollView>>(null), [picked, setPicked] = useState<string | null>(null);
  const circle = useQuery({ queryKey: ["circle"], staleTime: 30_000, queryFn: () => ok(api.GET("/api/v1/april/circle")) }), idea = useQuery({ queryKey: ["april", "suggestion"], staleTime: 120_000, queryFn: () => ok(api.GET("/api/v1/april/suggestion")) });
  const list = circle.data, n = list?.length || 5, width = Math.max(screen, n * EACH), each = width / n, now = list?.find((x) => x.person.id === picked) ?? list?.find((x) => x.person.id === idea.data?.person.id) ?? list?.[0], at = now && list ? list.indexOf(now) : 0;
  useEffect(() => { box.current?.scrollTo({ x: (at + 0.5) * each - screen / 2, animated: true }); }, [at, each, screen]);
  if (circle.error || (list && !list.length)) return <NoOne />;
  return <View style={{ gap: 18 }}><ScrollView ref={box} horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }}><View style={{ width }}>
    <Svg width={width} height={DROP + 24} style={{ position: "absolute", left: 0, top: 0 }} accessible={false}><Path d={`M0 10Q${width / 2} ${10 + DROP * 2} ${width} 10`} fill="none" stroke={brand.turmeric} strokeWidth={2} />{Array.from({ length: n * 4 + 1 }, (_, i) => i / (n * 4)).map((x, i) => <Flower key={x} x={x * width} y={10 + sag(x)} size={i % 2 ? 11 : 16} />)}</Svg>
    <View style={{ flexDirection: "row" }}>{list ? list.map((x, i) => { const on = x.person.id === now?.person.id; return <Pressable key={x.person.id} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${x.person.name}${kin(x.person, lang) ? `, ${kin(x.person, lang)}` : ""}. ${x.last_talked_at ? `Talked ${since(x.last_talked_at)}` : "You haven't talked here yet"}`} onPress={() => setPicked(x.person.id)} style={{ width: each, alignItems: "center", paddingTop: 10 + sag((i + 0.5) / n) }}>
      <View style={{ width: 2, height: 18, backgroundColor: brand.turmeric }} /><View style={{ padding: 3, borderRadius: 40, borderWidth: 3, borderColor: on ? c.fill : "transparent" }}><Avatar id={x.person.id} name={x.person.name} url={x.person.avatar_url} size={62} /></View>
      <T size={16} weight={600} color={on ? "primary" : "text"} lines={1} style={{ marginTop: 2 }}>{first(x.person)}</T><T size={14} color="muted" lines={1}>{x.last_talked_at ? when(x.last_talked_at, lang) : t("Not yet")}</T></Pressable>; }) : Array.from({ length: n }, (_, i) => <View key={i} style={{ width: each, alignItems: "center", paddingTop: 30 + sag((i + 0.5) / n) }}><Skeleton height={62} style={{ width: 62, borderRadius: 31 }} /></View>)}</View></View></ScrollView>
    {now ? <Reach key={now.person.id} x={now} /> : <Skeleton height={130} />}</View>;
}
/** One relative: the thing most worth asking about, then a call. */
function Reach({ x: { person: p, last_talked_at } }: { x: Near }) {
  const t = useT(), lang = useLang(), english = lang === "en-IN", router = useRouter(), [calling, setCalling] = useState(false), brief = useQuery({ queryKey: ["briefing", p.id], queryFn: () => ok(api.GET("/api/v1/april/briefing/{person_id}", { params: { path: { person_id: p.id } } })) }), items = brief.data?.enabled ? brief.data.items : [];
  const write = useAct(openDirect, { refresh: [["conversations"]], onDone: (x) => router.push(go(`/messages/${x.id}`)) }), centre = { textAlign: "center" } as const;
  return <View style={{ alignItems: "center", gap: 14 }}><View accessibilityLiveRegion="polite" style={{ alignItems: "center", gap: 4, minHeight: 104 }}>
    <T size={16} color="muted" style={centre}>{[upper(kin(p, lang)), last_talked_at ? (english ? `Talked ${since(last_talked_at)}` : when(last_talked_at, lang)) : ""].filter(Boolean).join(" · ")}</T>
    {brief.isLoading ? <Skeleton height={36} style={{ width: 260 }} /> : <><T size={26} weight={700} style={centre} onPress={items[0] ? () => router.push(go(items[0]!.link)) : undefined}>{items[0] ? items[0].text.replace(/^Their /, `${first(p)}'s `) : english ? `Say hello to ${first(p)}` : t("Say hello")}</T>
      {items.slice(1, 3).map((i) => <T key={i.source_id + i.kind} color="muted" style={centre} onPress={() => router.push(go(i.link))}>{i.text}</T>)}</>}</View>
    <Row gap={10}><Button icon={Phone} title={english ? `Call ${first(p)}` : t("Call")} onPress={() => setCalling(true)} style={{ minHeight: 52, paddingHorizontal: 24 }} /><Button tone="soft" icon={MessageCircle} title={t("Message")} busy={write.isPending} onPress={() => write.mutate(p.user_id!)} style={{ minHeight: 52 }} /></Row>
    {!!items.length && <Row gap={7} style={{ paddingHorizontal: 12 }}><Sparkle size={15} /><T size={14.5} color="muted" style={{ flexShrink: 1 }}>{t("April picked this from what was shared with you. Only you see it.")}</T></Row>}
    <CallSheet open={calling} onClose={() => setCalling(false)} user={{ id: p.user_id!, name: p.name, person_id: p.id }} /></View>;
}
function NoOne() {
  const router = useRouter(), family = useFamilies().data?.[0], centre = { textAlign: "center" } as const;
  return <View style={{ alignItems: "center", gap: 13, paddingVertical: 18 }}><Row gap={9}>{[13, 17, 21, 17, 13].map((s, i) => <Marigold key={i} size={s} />)}</Row><T size={26} weight={700} heading style={centre}>Hang your first garland</T><T color="muted" style={centre}>Relatives you invite appear here, with something worth asking them about whenever you open Elora.</T>
    <Button icon={Plus} title={family ? "Invite a relative" : "Create or join a family"} onPress={() => router.push(go(family ? `/families/${family.id}` : "/families"))} /></View>;
}
