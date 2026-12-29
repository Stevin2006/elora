"use client";
import { translateFor } from "@elora/core";
import type { components, SpokenLanguage } from "@elora/shared-types";
import { useState } from "react";
import { api, useAct, useMe } from "@/lib/data";
import { SPOKEN_LANGUAGES } from "@/lib/format";
import { useLang, useT } from "@/lib/i18n";
import { Recorder } from "./recorder";
import { Button, Dialog, Field, Select } from "./ui";
/** Saying yes to a copy of one's voice: what it means, then a sentence written just now, read aloud. The copy is made from that. */
export function ReadAloud({ title, points, note, action, done, name = "", refresh, sentence, accept, onClose }: { title: string; points: string[]; note?: string; action: string; done: string; name?: string; refresh: string[][]; sentence: (language: SpokenLanguage) => Promise<components["schemas"]["PhraseOut"]>; accept: (media_id: string) => Promise<unknown>; onClose: () => void }) {
  const t = useT(), menus = useLang(), mine = useMe().data?.communication_language, [chosen, setChosen] = useState<SpokenLanguage | null>(null), lang = chosen ?? mine ?? "en-IN";
  const say = (s: string) => translateFor(s, lang, menus).replaceAll("{name}", name), [audio, setAudio] = useState<Blob | null>(null);
  const phrase = useAct(sentence, { onDone: () => setAudio(null) }), p = phrase.data;
  const agree = useAct(async () => {
    try { return await accept((await api.upload({ data: audio!, type: audio!.type, name: "Consent sentence" })).id); }
    catch (e) { phrase.mutate(lang); throw e; } // each sentence can be tried once
  }, { refresh, done, onDone: onClose });
  const pick = <Field label={t("Language to read in")}>{(f) => <Select {...f} value={lang} disabled={phrase.isPending || agree.isPending} onChange={(e) => { const next = e.target.value as SpokenLanguage; setChosen(next); if (p) phrase.mutate(next); }}>{SPOKEN_LANGUAGES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</Select>}</Field>;
  return (
    <Dialog open onClose={onClose} title={say(p ? "Read this aloud" : title)}>
      {p ? <div className="grid gap-5">{pick}<p lang={p.language} className="display rounded-card bg-tint p-5 text-[1.25rem] leading-snug text-on-tint">{p.text}</p><p className="text-muted">{say("Read it in your usual voice, somewhere quiet. Reading it is your permission.")}</p><Recorder value={audio} onChange={setAudio} max={28} disabled={agree.isPending || phrase.isPending} /><Button busy={agree.isPending || phrase.isPending} disabled={!audio} onClick={() => agree.mutate()}>{action}</Button></div>
        : <div className="grid gap-5"><ul className="grid list-disc gap-2 pl-5">{points.map((x) => <li key={x}>{say(x)}</li>)}</ul>{note && <p className="text-muted">{say(note)}</p>}{pick}<Button busy={phrase.isPending} onClick={() => phrase.mutate(lang)}>Continue to the sentence</Button></div>}
    </Dialog>
  );
}
