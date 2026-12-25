import { fullDate } from "@elora/core";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ChevronRight, HeartHandshake, Settings } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { MyUsername } from "@/components/friends";
import { go } from "@/components/parts";
import { PostCard } from "@/components/post";
import { Avatar, Card, Chips, H, Loaded, Row, Screen, setTheme, Skeleton, T, useC, useThemeChoice } from "@/components/ui";
import { api, ok, useMe, useT } from "@/lib/data";
const LINKS = [["/settings", "Settings", Settings], ["/reconnect", "Reconnect", HeartHandshake]] as const;
export default function Profile() {
  const q = useMe(), t = useT(), c = useC(), router = useRouter(), theme = useThemeChoice(), id = q.data?.id, posts = useQuery({ queryKey: ["feed", "author", id], enabled: !!id, queryFn: () => ok(api.GET("/api/v1/feed", { params: { query: { author_id: id! } } })) });
  return <Screen back title={t("Profile")} onRefresh={() => Promise.all([q.refetch(), posts.refetch()])}><Loaded query={q} loading={<Skeleton />}>{(me) => <Row gap={18}><Avatar id={me.id} name={me.display_name} url={me.avatar_url} size={92} /><View style={{ flex: 1 }}><H size={24}>{me.display_name}</H><MyUsername name={me.username} />{!!me.bio && <T color="muted">{me.bio}</T>}</View></Row>}</Loaded>
    <Card tone="sunken" style={{ paddingVertical: 6, gap: 0 }}>{LINKS.map(([to, name, Icon]) => <Pressable key={to} accessibilityRole="link" onPress={() => router.push(go(to))} style={{ minHeight: 54, flexDirection: "row", alignItems: "center", gap: 14 }}><Icon size={22} color={c.primary} /><T weight={600} style={{ flex: 1 }}>{t(name)}</T><ChevronRight size={20} color={c.muted} /></Pressable>)}</Card>
    <View style={{ gap: 8 }}><T weight={600}>{t("Theme")}</T><Chips label="Theme" value={theme} onChange={setTheme} options={[["system", "Match my phone"], ["light", "Light"], ["dark", "Dark"]]} /></View>
    <H>Your posts</H><Loaded query={posts}>{(p) => p.items.length ? <View style={{ gap: 16 }}>{p.items.map((x) => <PostCard key={x.id} post={x} />)}</View> : <T color="muted">You haven't shared anything yet.</T>}</Loaded>{!!q.data?.birth_date && <T size={15} color="muted">Born {fullDate(q.data.birth_date)}</T>}</Screen>;
}
