import { duration, sentence } from "@elora/core";
import type { StoryCategory } from "@elora/shared-types";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { Plus } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { go, Sections } from "@/components/parts";
import { Avatar, Button, Chips, Empty, IconBtn, Input, Loaded, Pick, Row, Screen, T, useC } from "@/components/ui";
import { api, ok, CATEGORIES, useFamilies, useSettled, useT } from "@/lib/data";
export default function Heritage() {
  const t = useT(), c = useC(), router = useRouter(), families = useFamilies().data ?? [], [text, setText] = useState(""), q = useSettled(text), [category, setC] = useState<StoryCategory | "">(""), [family_id, setF] = useState(""), [order, setO] = useState<"recent" | "timeline">("recent");
  const list = useQuery({ queryKey: ["stories", q, category, family_id, order], placeholderData: keepPreviousData, queryFn: () => ok(api.GET("/api/v1/stories", { params: { query: { q: q || undefined, category: category || undefined, family_id: family_id || undefined, order } } })) });
  return <Screen title={t("Stories")} under={<Sections here="Stories" others={[["Echo", "/echo"]]} />} intro="Your family's heritage, in the words of the people who lived it. Record one, and it stays with the family." onRefresh={list.refetch} actions={<IconBtn tone="soft" label="Add a story" icon={Plus} onPress={() => router.push("/heritage/new")} />}>
    <Input accessibilityLabel="Search stories" placeholder="Search stories" value={text} onChangeText={setText} /><Row><View style={{ flex: 1 }}><Pick label="Kind of story" value={category} onChange={setC} options={[["", "Every kind"], ...CATEGORIES.map((x) => [x, sentence(x)] as const)]} /></View>{families.length > 1 && <View style={{ flex: 1 }}><Pick label="Family" value={family_id} onChange={setF} options={[["", t("All families")], ...families.map((f) => [f.id, f.name] as const)]} /></View>}</Row>
    <Chips label="Order" value={order} onChange={setO} options={[["recent", "Newest first"], ["timeline", "Oldest times first"]]} />
    <Loaded query={list}>{(l) => l.length ? <View style={{ gap: 30 }}>{l.map((s) => <Pressable key={s.id} accessibilityRole="button" onPress={() => router.push(go(`/heritage/${s.id}`))} style={({ pressed }) => ({ gap: 7, opacity: pressed ? 0.75 : 1 })}><View style={{ height: 170, borderRadius: 20, overflow: "hidden", backgroundColor: c.tint, alignItems: "center", justifyContent: "center" }}>{s.photos[0]?.url ? <Image source={{ uri: s.photos[0].thumb_url ?? s.photos[0].url }} style={{ width: "100%", height: "100%" }} contentFit="cover" /> : s.narrator && <Avatar id={s.narrator.id} name={s.narrator.name} url={s.narrator.avatar_url} size={96} />}</View><T size={15} color="muted">{sentence(s.category)}{s.era_year ? `, around ${s.era_year}` : ""}{s.visibility === "PRIVATE" ? " · Only you" : ""}</T><T size={21} weight={700}>{s.title}</T><T color="muted" lines={3}>{(s.summary ?? s.text ?? "").replace(/\s+/g, " ")}</T>{s.narrator && <Row gap={9}><Avatar id={s.narrator.id} name={s.narrator.name} url={s.narrator.avatar_url} size={32} /><T size={16} style={{ flex: 1 }}>{s.narrator.name}</T>{!!s.recording?.duration_ms && <T size={15} color="muted">{duration(s.recording.duration_ms / 1000)}</T>}</Row>}</Pressable>)}</View>
      : q || category ? <Empty title="No stories match">Try another word or kind.</Empty> : <Empty title="Every family has one story everyone knows" action={<Button title="Record the first one" onPress={() => router.push("/heritage/new")} />}>Start with that. Ask an elder one question and press record.</Empty>}</Loaded></Screen>;
}
