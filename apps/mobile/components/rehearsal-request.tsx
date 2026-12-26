import { clock, fullDate, SPOKEN_LANGUAGES, translateFor } from "@elora/core";
import type { Message, SpokenLanguage } from "@elora/shared-types";
import { useRouter } from "expo-router";
import { AudioLines } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { Recorder } from "@/components/parts";
import { Button, Card, Field, Pick, Row, Sheet, T, useC } from "@/components/ui";
import { api, ok, upload, useAct, useLang, useMe, useT, type Picked } from "@/lib/data";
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
    {answering && <Answer id={id} name={name} refresh={refresh} onClose={() => setAnswering(false)} />}</Card>;
}
const Point = ({ children }: { children: string }) => <Row gap={10} style={{ alignItems: "flex-start" }}><T>•</T><T style={{ flex: 1 }}>{children}</T></Row>;
const POINTS = ["{name} practises a talk with a computer that plays you, and hears it in a copy of your voice.", "It is always marked as simulated, and only {name} can use it. It can't be used in calls or messages.", "To make it, your recording is sent to Sarvam AI each time a line is spoken. Elora keeps the recording encrypted.", "It ends after 90 days, or as soon as you tap Stop sharing my voice in this chat."];
/** Saying yes is done by voice: a sentence written just now, read aloud, which is also what the copy is made from. */
function Answer({ id, name, refresh, onClose }: { id: string; name: string; refresh: string[][]; onClose: () => void }) {
  const t = useT(), menus = useLang(), mine = useMe().data?.communication_language, [chosen, setChosen] = useState<SpokenLanguage | null>(null), lang = chosen ?? mine ?? "en-IN";
  const own = (s: string) => translateFor(s, lang, menus), say = (s: string) => own(s).replaceAll("{name}", name), at = { params: { path: { consent_id: id } } }, [audio, setAudio] = useState<Picked | null>(null);
  const phrase = useAct((language: SpokenLanguage) => ok(api.POST("/api/v1/rehearsal-voice/{consent_id}/phrase", { ...at, body: { language } })), { onDone: () => setAudio(null) }), p = phrase.data;
  const agree = useAct(async () => {
    try { const m = await upload(audio!); return await ok(api.POST("/api/v1/rehearsal-voice/{consent_id}/accept", { ...at, body: { media_id: m.id, i_consent: true } })); }
    catch (e) { phrase.mutate(lang); throw e; } // each sentence can be tried once
  }, { refresh, done: "Your voice is shared", onDone: onClose });
  const busy = phrase.isPending || agree.isPending, pick = <Field label={t("Language to read in")}><Pick<SpokenLanguage> label={t("Language to read in")} value={lang} options={SPOKEN_LANGUAGES} onChange={(next) => { if (busy) return; setChosen(next); if (p) phrase.mutate(next); }} /></Field>;
  return <Sheet open onClose={onClose} title={p ? own("Read this aloud") : say("Let {name} rehearse with your voice?")}>
    {p ? <>{pick}<Card tone="tint"><T size={21} color="onTint">{p.text}</T></Card><T color="muted">{own("Read it in your usual voice, somewhere quiet. Reading it is your permission.")}</T><Recorder value={audio} onChange={setAudio} max={28} /><Button title="Share my voice" busy={agree.isPending || phrase.isPending} disabled={!audio} onPress={() => agree.mutate(undefined)} /></>
      : <>{POINTS.map((x) => <Point key={x}>{say(x)}</Point>)}<T color="muted">{say("You won't see what {name} rehearses. Saying no is fine too.")}</T>{pick}<Button title="Continue to the sentence" busy={phrase.isPending} onPress={() => phrase.mutate(lang)} /></>}</Sheet>;
}
