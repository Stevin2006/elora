import { clock, until } from "@elora/core";
import type { components } from "@elora/shared-types";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Bell, ImagePlus, Search } from "lucide-react-native";
import { useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { Kolam } from "@/components/kolam";
import { go } from "@/components/parts";
import { Composer, PostCard } from "@/components/post";
import { Avatar, Button, Card, Chips, Empty, H, IconBtn, Loaded, Row, Screen, Skeleton, T, useC } from "@/components/ui";
import { api, ok, useFamilies, useMe, useNotifications, useT } from "@/lib/data";
type Feed = components["schemas"]["FeedPage"];
export default function Home() {
  const me = useMe().data, router = useRouter(), c = useC(), t = useT(), families = useFamilies().data ?? [], [tab, setTab] = useState("all"), [writing, setWriting] = useState(false), unread = useNotifications().data?.unread ?? 0;
  const q = useInfiniteQuery({ queryKey: ["feed", tab], initialPageParam: "", getNextPageParam: (p: Feed) => p.next_cursor ?? undefined, queryFn: ({ pageParam }): Promise<Feed> => ok(api.GET("/api/v1/feed", { params: { query: { cursor: pageParam || undefined, saved: tab === "saved" || undefined, family_id: ["all", "saved"].includes(tab) ? undefined : tab } } })) });
  const events = useQuery({ queryKey: ["events"], queryFn: () => ok(api.GET("/api/v1/events")) }).data ?? [], posts = q.data?.pages.flatMap((p) => p.items) ?? [], hour = new Date().getHours();
  const head = <View style={{ gap: 18, paddingBottom: 14 }}>
    <T heading size={29} weight={700}>{hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"}{me ? `, ${me.display_name.split(" ")[0]}` : ""}</T>
    <Pressable accessibilityRole="button" onPress={() => router.push("/april")} style={{ backgroundColor: "#2A1160", borderRadius: 24, padding: 18, flexDirection: "row", gap: 14, alignItems: "center" }}><Kolam size={46} color="#fff" /><View style={{ flex: 1 }}><T size={19} weight={700} style={{ color: "#fff" }}>What did I miss this week?</T><T size={16} style={{ color: "#D6C8FF" }}>Ask April</T></View></Pressable>
    {events.length > 0 && <View style={{ gap: 9 }}><H>{t("Coming up")}</H><ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 20 }}>{events.slice(0, 5).map((e) => <Card key={e.id} onPress={() => router.push("/events")} style={{ width: 230, padding: 15, gap: 3 }}><T size={15} weight={600} color="primary">{until(e.starts_at)}{e.all_day ? "" : `, ${clock(e.starts_at)}`}</T><T weight={600} lines={2}>{e.title}</T></Card>)}</ScrollView></View>}
    <Pressable accessibilityRole="button" accessibilityLabel={t("Share something")} onPress={() => setWriting(true)} style={{ flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, borderRadius: 24, padding: 12, paddingRight: 18 }}>{me && <Avatar id={me.id} name={me.display_name} url={me.avatar_url} size={40} />}<T color="muted" style={{ flex: 1 }}>{t("Share something")}</T><ImagePlus size={22} color={c.primary} /></Pressable>
    <Chips label="Which posts" value={tab} onChange={setTab} options={[["all", t("All families")], ...families.map((f) => [f.id, f.name] as const), ["saved", "Saved"]]} /></View>;
  return <Screen bare><Row gap={2} style={{ paddingLeft: 20, paddingRight: 8, minHeight: 56 }}><Kolam size={30} weight={7} /><T size={22} weight={700} style={{ flex: 1, marginLeft: 6 }}>Elora</T><IconBtn label={t("Search")} icon={Search} onPress={() => router.push("/search")} /><View><IconBtn label={unread ? `${t("Notifications")}, ${unread} new` : t("Notifications")} icon={Bell} onPress={() => router.push("/notifications")} />{unread > 0 && <View style={{ position: "absolute", right: 12, top: 11, width: 11, height: 11, borderRadius: 6, backgroundColor: c.primary, borderWidth: 2, borderColor: c.bg }} />}</View></Row>
    <FlatList data={posts} keyExtractor={(p) => p.id} renderItem={({ item }) => <PostCard post={item} />} ListHeaderComponent={head} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 46 }} ItemSeparatorComponent={() => <View style={{ height: 16 }} />} onEndReached={() => { if (q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage(); }} onEndReachedThreshold={0.6} refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => void q.refetch()} colors={[c.primary]} progressBackgroundColor={c.surface} />}
      ListEmptyComponent={<Loaded query={q} loading={<View style={{ gap: 16 }}><Skeleton height={190} /><Skeleton height={190} /></View>}>{() => <Empty title={tab === "saved" ? "Nothing saved yet" : "Your family's moments go here"} action={tab !== "saved" && <Button title={t("Share something")} onPress={() => setWriting(true)} />}>{tab === "saved" ? "Save a post from its menu to find it again." : families.length ? "Share the first one." : "Create or join a family to get started."}</Empty>}</Loaded>} ListFooterComponent={q.isFetchingNextPage ? <Skeleton height={120} style={{ marginTop: 16 }} /> : undefined} />
    <Composer open={writing} onClose={() => setWriting(false)} /></Screen>;
}
