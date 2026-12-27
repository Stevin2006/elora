import { fullDate } from "@elora/core";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { Ban, Ellipsis, Flag, UserMinus, UserPlus } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { FamilyRequests } from "@/components/family-requests";
import { FriendStep, MutualFriends, useFriendAct } from "@/components/friends";
import { Path, PersonActions, ReportSheet } from "@/components/parts";
import { PostCard } from "@/components/post";
import { Actions, Avatar, Badge, Card, Confirm, H, IconBtn, Loaded, Row, Screen, T, Toggle } from "@/components/ui";
import { api, ok, useAct, useMe } from "@/lib/data";
export default function Person() {
  const { id } = useLocalSearchParams<{ id: string }>(), me = useMe().data, at = { params: { path: { person_id: id } } }, [menu, setMenu] = useState(false), [report, setReport] = useState(false), [blocking, setBlocking] = useState(false);
  const q = useQuery({ queryKey: ["person", id], queryFn: () => ok(api.GET("/api/v1/relationships/with/{person_id}", at)) }), user = q.data?.person.user_id, near = !!q.data?.in_my_networks, other = !!user && user !== me?.id, act = useFriendAct(), state = q.data?.friendship;
  const posts = useQuery({ queryKey: ["feed", "author", user], enabled: !!user, queryFn: () => ok(api.GET("/api/v1/feed", { params: { query: { author_id: user! } } })) }), saved = useQuery({ queryKey: ["preferences", id], enabled: near, queryFn: () => ok(api.GET("/api/v1/people/{person_id}/preferences", at)) }), prefs = { nudges: saved.data?.nudges ?? true, briefings: saved.data?.briefings ?? true };
  const block = useAct(() => ok(api.PUT("/api/v1/privacy/blocks/{user_id}", { params: { path: { user_id: user! } } })), { done: "Blocked", refresh: [["feed"], ["conversations"], ["tree"], ["blocks"], ["friends"], ["person"]], onDone: () => setBlocking(false) }), pref = useAct((body: typeof prefs) => ok(api.PUT("/api/v1/people/{person_id}/preferences", { ...at, body })), { refresh: [["briefing", id], ["preferences", id]] });
  return <Screen back title={q.data?.person.name ?? "Profile"} onRefresh={q.refetch} actions={other && <IconBtn label="More" icon={Ellipsis} onPress={() => setMenu(true)} />}><Loaded query={q}>{(x) => { const { person: p, relationships } = x; return <>
    <Row gap={18}><Avatar id={p.id} name={p.name} url={p.avatar_url} size={96} faded={p.is_deceased} /><View style={{ flex: 1 }}>{p.relationship && <T size={19} weight={600}>Your {p.relationship.label}{p.relationship.native_label ? ` · ${p.relationship.native_label}` : ""}</T>}{!!x.username && <T color="muted">{`@${x.username}`}</T>}{state === "FRIENDS" && <View style={{ marginVertical: 3 }}><Badge>Your friend</Badge></View>}{!!p.birth_date && <T color="muted">Born {fullDate(p.birth_date)}</T>}{p.is_deceased ? <T color="muted">In loving memory</T> : !p.claimed && <T color="muted">Not on Elora yet</T>}</View></Row>
    {!!x.bio && <T>{x.bio}</T>}
    {x.can_contact && <PersonActions person={p} />}
    {other && <FriendStep profile={x} />}
    {other && <FamilyRequests user={user!} />}
    {relationships.length > 0 && <Card><H size={19}>How you're related</H>{relationships.map((r) => <Path key={r.path.map((s) => s.person.id).join()} r={r} />)}</Card>}
    <MutualFriends people={x.mutual_friends} />
    {other && near && <Card style={{ gap: 0 }}><Toggle label="Suggest when to reach out" hint="April may remind you about birthdays, promises and long gaps." value={prefs.nudges} onChange={(nudges) => pref.mutate({ ...prefs, nudges })} /><Toggle label="Show a briefing before calls" value={prefs.briefings} onChange={(briefings) => pref.mutate({ ...prefs, briefings })} /></Card>}
    {!!posts.data?.items.length && <><H>Recent posts</H>{posts.data.items.map((x) => <PostCard key={x.id} post={x} />)}</>}</>; }}</Loaded>
    <Actions open={menu} onClose={() => setMenu(false)} title="Options" items={[...(state === "FRIENDS" ? [{ label: "Remove friend", icon: UserMinus, onPress: () => act.mutate({ id: user!, act: "remove" }) }] : near && state === "NONE" ? [{ label: "Add friend", icon: UserPlus, onPress: () => act.mutate({ id: user!, act: "ask" }) }] : near && state === "REQUESTED" ? [{ label: "Cancel request", icon: UserMinus, onPress: () => act.mutate({ id: user!, act: "remove" }) }] : []), { label: "Report", icon: Flag, onPress: () => setReport(true) }, { label: "Block", icon: Ban, danger: true, onPress: () => setBlocking(true) }]} /><ReportSheet target={report && user ? { target_type: "USER", target_id: user } : null} onClose={() => setReport(false)} /><Confirm open={blocking} onClose={() => setBlocking(false)} title={`Block ${q.data?.person.name}?`} text="You won't see each other's posts or be able to message or call. They aren't told. You can undo this in Settings." action="Block" busy={block.isPending} onYes={() => block.mutate(undefined)} /></Screen>;
}
