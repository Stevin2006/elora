import { mutualNames, mutuals } from "@elora/core";
import type { FriendCard, Profile } from "@elora/shared-types";
import { tidyUsername, usernameProblem } from "@elora/validation";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { Check, Copy, UserPlus, X } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { api, ok, toast, useAct } from "@/lib/data";
import { go } from "./parts";
import { Avatar, Button, Field, H, IconBtn, Input, Row, T } from "./ui";

type Act = "ask" | "accept" | "decline" | "remove";
export const useFriendAct = () => useAct(async ({ id, act }: { id: string; act: Act }): Promise<unknown> => {
  const at = { params: { path: { user_id: id } } };
  if (act === "ask") return ok(api.PUT("/api/v1/friends/{user_id}", at));
  if (act === "accept") return ok(api.POST("/api/v1/friends/{user_id}/accept", at));
  if (act === "decline") return ok(api.POST("/api/v1/friends/{user_id}/decline", at));
  return ok(api.DELETE("/api/v1/friends/{user_id}", at));
}, { refresh: [["friends"], ["person"], ["search", "people"], ["conversations"], ["notifications"]] });

/** Where the two of us stand, and the one step that comes next. Family members don't need any of this. */
export function FriendStep({ profile }: { profile: Profile }) {
  const act = useFriendAct(), id = profile.person.user_id!, state = profile.friendship, first = profile.person.name.split(" ")[0]!, press = (what: Act) => () => act.mutate({ id, act: what });
  if (state === "INCOMING") return <View style={{ gap: 12 }}><T>{first} wants to be your friend. If you accept, you can message and call each other.</T><Row><Button icon={Check} title="Accept as friend" style={{ flex: 1.4 }} busy={act.isPending} onPress={press("accept")} /><Button tone="soft" title="Decline" style={{ flex: 1 }} disabled={act.isPending} onPress={press("decline")} /></Row></View>;
  if (profile.in_my_networks || state === "FRIENDS") return null;
  if (state === "REQUESTED") return <View style={{ gap: 12 }}><T>{`You've asked ${first} to be friends. You can message and call once they accept.`}</T><Button tone="soft" icon={X} title="Cancel request" busy={act.isPending} onPress={press("remove")} /></View>;
  return <View style={{ gap: 12 }}><T color="muted">{profile.relationships.length ? "You're related, but not in a family together on Elora. As friends you can message and call each other." : "As friends you can message and call each other."} Neither of you sees the other's family posts or tree.</T>{profile.can_ask && <Button icon={UserPlus} title="Add friend" busy={act.isPending} onPress={press("ask")} />}</View>;
}
export function MutualFriends({ people }: { people: Profile["mutual_friends"] }) {
  const router = useRouter();
  if (!people.length) return null;
  return <View style={{ gap: 10 }}><H size={19}>{mutuals(people.length)}</H><ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={mutualNames(people.map((p) => p.name))} contentContainerStyle={{ gap: 14 }}>{people.map((p) => <Pressable key={p.id} accessibilityRole="link" accessibilityLabel={p.name} onPress={() => router.push(go(`/people/${p.person_id}`))} style={{ width: 60, alignItems: "center", gap: 4 }}><Avatar id={p.id} name={p.name} url={p.avatar_url} size={56} /><T size={15} weight={600} lines={1}>{p.name.split(" ")[0]}</T></Pressable>)}</ScrollView></View>;
}
export function FriendRow({ f, children }: { f: FriendCard; children?: ReactNode }) {
  const router = useRouter(), about = [f.user.relationship ? `Your ${f.user.relationship.label}` : `@${f.username}`, mutuals(f.mutual_count)].filter(Boolean).join(" · ");
  return <View style={{ gap: 10, paddingVertical: 4 }}><Pressable accessibilityRole="link" onPress={() => router.push(go(`/people/${f.user.person_id}`))}><Row><Avatar id={f.user.id} name={f.user.name} url={f.user.avatar_url} /><View style={{ flex: 1 }}><T weight={600} lines={1}>{f.user.name}</T><T size={15} color="muted" lines={1}>{about}</T></View></Row></Pressable>{children}</View>;
}
export function MyUsername({ name }: { name: string }) {
  return <Row gap={2}><T weight={600} style={{ flexShrink: 1 }}>{`@${name}`}</T><IconBtn label="Copy your username" icon={Copy} size={20} onPress={() => void Clipboard.setStringAsync(`@${name}`).then(() => toast("Copied"))} /></Row>;
}
/** Says what's wrong only once there's something to say; whether it's taken is for the server to answer. */
export function UsernameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <Field label="Username" hint="People outside your family find you by this. Share it with friends." error={value ? usernameProblem(value) : null}><Input accessibilityLabel="Username" value={value} maxLength={31} autoCapitalize="none" autoCorrect={false} onChangeText={(v) => onChange(tidyUsername(v))} /></Field>;
}
