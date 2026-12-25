import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Button, Field, Input, Loaded, Notice, Screen, T } from "@/components/ui";
import { api, ok, useAct } from "@/lib/data";
import { useInvite } from "@/lib/invite";
export default function Join() {
  const token = useInvite((s) => s.token), router = useRouter(), [link, setLink] = useState("");
  const q = useQuery({ queryKey: ["invite", token], enabled: !!token, retry: false, queryFn: () => ok(api.POST("/api/v1/families/invitations/preview", { body: { token: token! } })) });
  const join = useAct(() => ok(api.POST("/api/v1/families/invitations/accept", { body: { token: token! } })), { refresh: [["families"], ["tree"], ["conversations"], ["feed"]], onDone: () => { useInvite.setState({ token: null }); router.replace("/roots"); } });
  const leave = () => { useInvite.setState({ token: null }); router.replace("/"); };
  if (!token) return <Screen back title="Join a family" intro="Paste the invitation link someone in your family sent you."><Field label="Invitation link"><Input value={link} onChangeText={setLink} autoCapitalize="none" autoCorrect={false} /></Field><Button title="Open invitation" disabled={!link.includes("#")} onPress={() => useInvite.setState({ token: link.split("#").pop()!.trim() })} /></Screen>;
  return <Screen title={q.data ? `Join ${q.data.family_name}` : "Your invitation"}><Loaded query={q}>{(i) => <><T size={19} color="muted">{i.invited_by} invited you. {i.member_count === 1 ? "You'd be the second person here." : `${i.member_count} people are already in the tree.`}</T>{!!i.claim_name && <Notice>{`You're already in the tree as ${i.claim_name}. Joining connects that place to your account.`}</Notice>}<Button title="Join family" busy={join.isPending} onPress={() => join.mutate(undefined)} /></>}</Loaded><Button tone="quiet" title="Not now" onPress={leave} /></Screen>;
}
