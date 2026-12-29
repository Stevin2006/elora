import { SPOKEN_LANGUAGES, translateFor } from "@elora/core";
import type { components, SpokenLanguage } from "@elora/shared-types";
import { useState } from "react";
import { Recorder } from "@/components/parts";
import { Button, Card, Field, Pick, Row, Sheet, T } from "@/components/ui";
import { upload, useAct, useLang, useMe, useT, type Picked } from "@/lib/data";
const Point = ({ children }: { children: string }) => <Row gap={10} style={{ alignItems: "flex-start" }}><T>•</T><T style={{ flex: 1 }}>{children}</T></Row>;
/** Saying yes to a copy of one's voice: what it means, then a sentence written just now, read aloud. The copy is made from that. */
export function ReadAloud({ title, points, note, action, done, name = "", refresh, sentence, accept, onClose }: { title: string; points: string[]; note?: string; action: string; done: string; name?: string; refresh: string[][]; sentence: (language: SpokenLanguage) => Promise<components["schemas"]["PhraseOut"]>; accept: (media_id: string) => Promise<unknown>; onClose: () => void }) {
  const t = useT(), menus = useLang(), mine = useMe().data?.communication_language, [chosen, setChosen] = useState<SpokenLanguage | null>(null), lang = chosen ?? mine ?? "en-IN";
  const say = (s: string) => translateFor(s, lang, menus).replaceAll("{name}", name), [audio, setAudio] = useState<Picked | null>(null);
  const phrase = useAct(sentence, { onDone: () => setAudio(null) }), p = phrase.data;
  const agree = useAct(async () => {
    try { return await accept((await upload(audio!)).id); }
    catch (e) { phrase.mutate(lang); throw e; } // each sentence can be tried once
  }, { refresh, done, onDone: onClose });
  const busy = phrase.isPending || agree.isPending, pick = <Field label={t("Language to read in")}><Pick<SpokenLanguage> label={t("Language to read in")} value={lang} options={SPOKEN_LANGUAGES} onChange={(next) => { if (busy) return; setChosen(next); if (p) phrase.mutate(next); }} /></Field>;
  return <Sheet open onClose={onClose} title={say(p ? "Read this aloud" : title)}>
    {p ? <>{pick}<Card tone="tint"><T size={21} color="onTint">{p.text}</T></Card><T color="muted">{say("Read it in your usual voice, somewhere quiet. Reading it is your permission.")}</T><Recorder value={audio} onChange={setAudio} max={28} /><Button title={action} busy={busy} disabled={!audio} onPress={() => agree.mutate(undefined)} /></>
      : <>{points.map((x) => <Point key={x}>{say(x)}</Point>)}{!!note && <T color="muted">{say(note)}</T>}{pick}<Button title="Continue to the sentence" busy={phrase.isPending} onPress={() => phrase.mutate(lang)} /></>}</Sheet>;
}
