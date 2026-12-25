import { fullDate } from "@elora/core";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { BookOpen, CalendarDays, ChevronRight, Drama, Phone, Settings, Sparkle, Users } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { go } from "@/components/parts";
import { PostCard } from "@/components/post";
import { Avatar, Button, Card, H, Loaded, Row, Screen, Skeleton, T, useC } from "@/components/ui";
import { api, ok, useMe, useT } from "@/lib/data";
const LINKS = [["/families", "Families", Users], ["/calls", "Calls", Phone], ["/heritage", "Heritage", BookOpen], ["/echo", "Echo", Drama], ["/events", "Events", CalendarDays], ["/memories", "Memories", Sparkle], ["/settings", "Settings", Settings]] as const;
export default function Profile() {
  const q = useMe(), t = useT(), c = useC(), router = useRouter(), id = q.data?.id, posts = useQuery({ queryKey: ["feed", "author", id], enabled: !!id, queryFn: () => ok(api.GET("/api/v1/feed", { params: { query: { author_id: id! } } })) });
  return <Screen title={t("Profile")} onRefresh={() => Promise.all([q.refetch(), posts.refetch()])}><Loaded query={q} loading={<Skeleton />}>{(me) => <Row gap={18}><Avatar id={me.id} name={me.display_name} url={me.avatar_url} size={92} /><View style={{ flex: 1 }}><H size={24}>{me.display_name}</H>{!!me.bio && <T color="muted">{me.bio}</T>}</View></Row>}</Loaded>
    <Button tone="soft" title="Edit profile" onPress={() => router.push("/settings")} />
    <Card style={{ paddingVertical: 6, gap: 0 }}>{LINKS.map(([to, name, Icon]) => <Pressable key={to} accessibilityRole="link" onPress={() => router.push(go(to))} style={{ minHeight: 54, flexDirection: "row", alignItems: "center", gap: 14 }}><Icon size={22} color={c.primary} /><T weight={600} style={{ flex: 1 }}>{t(name)}</T><ChevronRight size={20} color={c.muted} /></Pressable>)}</Card>
    <H>Your posts</H><Loaded query={posts}>{(p) => p.items.length ? <View style={{ gap: 16 }}>{p.items.map((x) => <PostCard key={x.id} post={x} />)}</View> : <T color="muted">You haven't shared anything yet.</T>}</Loaded>{!!q.data?.birth_date && <T size={15} color="muted">Born {fullDate(q.data.birth_date)}</T>}</Screen>;
}
