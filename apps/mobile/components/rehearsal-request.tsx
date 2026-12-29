import { clock, fullDate } from "@elora/core";
import type { Message } from "@elora/shared-types";
import { useRouter } from "expo-router";
import { AudioLines } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { ReadAloud } from "@/components/read-aloud";
import { Button, Card, Row, T, useC } from "@/components/ui";
import { api, ok, useAct, useT } from "@/lib/data";
interface Asked { consent_id?: string; status?: string; expires_at?: string }
/** The question "may I use a copy of your voice?", and its answer, where both people can see them. */
export function RehearsalRequest({ m, partner }: { m: Message; partner?: { person_id?: string | null; name: string } }) {
  const t = useT(), c = useC(), router = useRouter(), d = m.data as Asked, id = d.consent_id ?? "", at = { params: { path: { consent_id: id } } }, refresh = [["messages", m.conversation_id], ["rehearsal-voice"], ["consents"]], name = m.sender?.name.split(" ")[0] ?? "They", [answering, setAnswering] = useState(false);
  const no = useAct(() => ok(api.POST("/api/v1/rehearsal-voice/{consent_id}/decline", at)), { refresh }), stop = useAct(() => ok(api.POST("/api/v1/rehearsal-voice/{consent_id}/stop", at)), { refresh }), back = useAct(() => ok(api.DELETE("/api/v1/messages/{message_id}", { params: { path: { message_id: m.id } } })), { refresh: [...refresh, ["conversations"]] });
  const open = d.status === "PENDING", yes = d.status === "ACTIVE";
  const said = m.mine
    ? open ? "You asked to rehearse with an AI copy of their voice. Waiting for their answer." : yes ? `They said yes. You can rehearse in their voice until ${fullDate(d.expires_at!)}.` : d.status === "REJECTED" ? "They'd rather not share their voice right now." : d.status === "REVOKED" ? "Their voice is no longer shared with you." : "This request has ended."
    : open ? t("{name} would like to rehearse a talk with you, and asks to use an AI copy of your voice for it.").replaceAll("{name}", name) : yes ? `${name} can rehearse with an AI copy of your voice until ${fullDate(d.expires_at!)}.` : d.status === "REJECTED" ? "You said no to this." : d.status === "REVOKED" ? "You stopped sharing your voice." : "This request has ended.";
  return <Card style={{ marginVertical: 10, padding: 15 }}><Row gap={11} style={{ alignItems: "flex-start" }}><AudioLines size={22} color={c.primary} style={{ marginTop: 2 }} /><View style={{ flex: 1 }}><Row><T weight={600} style={{ flex: 1 }}>{t("Rehearsal request")}</T><T size={14} color="muted">{clock(m.created_at)}</T></Row><T>{said}</T></View></Row>
    {(open || yes) && <View style={{ gap: 8, paddingLeft: 33 }}>
      {!m.mine && open && <><Button small title="See what this means" onPress={() => setAnswering(true)} /><Button small tone="quiet" title="Not now" busy={no.isPending} onPress={() => no.mutate(undefined)} /></>}
      {!m.mine && yes && <Button small tone="soft" title="Stop sharing my voice" busy={stop.isPending} onPress={() => stop.mutate(undefined)} />}
      {m.mine && yes && <Button small title="Rehearse" onPress={() => router.push({ pathname: "/rehearse", params: { person: partner?.person_id ?? "", name: partner?.name ?? "" } })} />}
      {m.mine && open && <Button small tone="quiet" title="Take back the request" busy={back.isPending} onPress={() => back.mutate(undefined)} />}</View>}
    {answering && <ReadAloud title="Let {name} rehearse with your voice?" points={POINTS} note="You won't see what {name} rehearses. Saying no is fine too." action="Share my voice" done="Your voice is shared" name={name} refresh={refresh} onClose={() => setAnswering(false)}
        sentence={(language) => ok(api.POST("/api/v1/rehearsal-voice/{consent_id}/phrase", { ...at, body: { language } }))} accept={(media_id) => ok(api.POST("/api/v1/rehearsal-voice/{consent_id}/accept", { ...at, body: { media_id, i_consent: true } }))} />}</Card>;
}
const POINTS = ["{name} practises a talk with a computer that plays you, and hears it in a copy of your voice.", "It is always marked as simulated, and only {name} can use it. It can't be used in calls or messages.", "To make it, your recording is sent to Sarvam AI each time a line is spoken. Elora keeps the recording encrypted.", "It ends after 90 days, or as soon as you tap Stop sharing my voice in this chat."];
