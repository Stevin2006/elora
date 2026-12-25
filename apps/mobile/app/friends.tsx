import { standing } from "@elora/core";
import { tidyUsername } from "@elora/validation";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { FriendRow, MyUsername, useFriendAct } from "@/components/friends";
import { go } from "@/components/parts";
import { Avatar, Button, H, Input, Loaded, Row, Screen, Skeleton, T } from "@/components/ui";
import { api, ok, useFriends, useMe, useT } from "@/lib/data";
/** People outside the family: my username, finding someone by theirs, requests, and friends. */
export default function Friends() {
  const me = useMe().data, t = useT(), router = useRouter(), q = useFriends(), act = useFriendAct(), [text, setText] = useState(""), [who, setWho] = useState(""), busy = (id: string) => act.isPending && act.variables?.id === id;
  const found = useQuery({ queryKey: ["search", "people", who], enabled: who.length > 1, queryFn: () => ok(api.GET("/api/v1/relationships/search", { params: { query: { q: who } } })) }), look = () => setWho(tidyUsername(text));
  return <Screen back title={t("Friends")} intro="People outside your family. Friends can message and call each other, but don't see each other's family posts or tree." onRefresh={q.refetch}>
    <View><H size={19}>{t("Your username")}</H>{me && <MyUsername name={me.username} />}<T color="muted">Give it to someone who wants to find you. You can change it, and choose who can find you, in Settings.</T></View>
    <Row gap={8}><View style={{ flex: 1 }}><Input accessibilityLabel="Their username" placeholder="Their username" value={text} maxLength={40} autoCapitalize="none" autoCorrect={false} returnKeyType="search" onChangeText={setText} onSubmitEditing={look} /></View><Button title="Find" disabled={tidyUsername(text).length < 2} onPress={look} /></Row>
    {who.length > 1 && <Loaded query={found} loading={<Skeleton height={60} />}>{(l) => l.length ? <View style={{ gap: 10 }}>{l.map((d) => <Pressable key={d.person.id} accessibilityRole="link" onPress={() => router.push(go(`/people/${d.person.id}`))}><Row><Avatar id={d.person.id} name={d.person.name} url={d.person.avatar_url} /><View style={{ flex: 1 }}><T weight={600}>{d.person.name}</T><T size={15} color="muted">{standing(d)}</T></View></Row></Pressable>)}</View> : <T color="muted">{`Nobody can be found as "${who}". Check the whole username with them. They may also have chosen not to be found.`}</T>}</Loaded>}
    <Loaded query={q} loading={<Skeleton height={120} />}>{({ friends, incoming, outgoing }) => <>
      {incoming.length > 0 && <><H>{t("Friend requests")}</H>{incoming.map((f) => <FriendRow key={f.user.id} f={f}><Row><Button small title="Accept" style={{ flex: 1 }} busy={busy(f.user.id)} onPress={() => act.mutate({ id: f.user.id, act: "accept" })} /><Button small tone="soft" title="Decline" style={{ flex: 1 }} disabled={busy(f.user.id)} onPress={() => act.mutate({ id: f.user.id, act: "decline" })} /></Row></FriendRow>)}</>}
      <H>{t("Your friends")}</H>{friends.length ? friends.map((f) => <FriendRow key={f.user.id} f={f} />) : <T color="muted">No friends here yet. Find someone by their username, or give them yours.</T>}
      {outgoing.length > 0 && <><H>{t("Waiting for an answer")}</H>{outgoing.map((f) => <FriendRow key={f.user.id} f={f}><Button small tone="soft" title="Cancel request" busy={busy(f.user.id)} onPress={() => act.mutate({ id: f.user.id, act: "remove" })} /></FriendRow>)}</>}</>}</Loaded></Screen>;
}
