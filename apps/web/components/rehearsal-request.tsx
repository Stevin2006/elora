"use client";
import { translateFor } from "@elora/core";
import type { Message, SpokenLanguage } from "@elora/shared-types";
import { AudioLines } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api, ok, useAct, useMe } from "@/lib/data";
import { clock, fullDate, SPOKEN_LANGUAGES } from "@/lib/format";
import { useLang, useT } from "@/lib/i18n";
import { Recorder } from "./recorder";
import { Button, buttonClass, Dialog, Field, Select } from "./ui";
interface Asked { consent_id?: string; status?: string; expires_at?: string }
/** The question "may I use a copy of your voice?", and its answer, where both people can see them. */
export function RehearsalRequest({ m, onDelete }: { m: Message; onDelete: () => void }) {
  const t = useT(), d = m.data as Asked, id = d.consent_id ?? "", at = { params: { path: { consent_id: id } } }, refresh = [["messages", m.conversation_id], ["rehearsal-voice"], ["consents"]], name = m.sender?.name.split(" ")[0] ?? "They", [answering, setAnswering] = useState(false);
  const no = useAct(() => ok(api.POST("/api/v1/rehearsal-voice/{consent_id}/decline", at)), { refresh }), stop = useAct(() => ok(api.POST("/api/v1/rehearsal-voice/{consent_id}/stop", at)), { refresh });
  const open = d.status === "PENDING", yes = d.status === "ACTIVE";
  const said = m.mine
    ? open ? "You asked to rehearse with an AI copy of their voice. Waiting for their answer." : yes ? `They said yes. You can rehearse in their voice until ${fullDate(d.expires_at!)}.` : d.status === "REJECTED" ? "They'd rather not share their voice right now." : d.status === "REVOKED" ? "Their voice is no longer shared with you." : "This request has ended."
    : open ? t("{name} would like to rehearse a talk with you, and asks to use an AI copy of your voice for it.").replaceAll("{name}", name) : yes ? `${name} can rehearse with an AI copy of your voice until ${fullDate(d.expires_at!)}.` : d.status === "REJECTED" ? "You said no to this." : d.status === "REVOKED" ? "You stopped sharing your voice." : "This request has ended.";
  return (
    <div id={`m${m.seq}`} role="group" aria-label="Rehearsal request" className="mx-auto my-3 grid w-full max-w-md gap-3 rounded-card border border-line bg-surface p-4">
      <div className="flex items-start gap-3"><AudioLines className="mt-0.5 size-5.5 shrink-0 text-primary" aria-hidden /><div className="min-w-0"><p className="font-semibold leading-snug">{t("Rehearsal request")}</p><p>{said}</p></div><time className="ml-auto shrink-0 text-[0.85rem] text-muted" dateTime={m.created_at}>{clock(m.created_at)}</time></div>
      {(open || yes) && <div className="flex flex-wrap gap-2 pl-8.5">
        {!m.mine && open && <><Button size="sm" onClick={() => setAnswering(true)}>See what this means</Button><Button size="sm" tone="quiet" busy={no.isPending} onClick={() => no.mutate()}>Not now</Button></>}
        {!m.mine && yes && <Button size="sm" tone="soft" busy={stop.isPending} onClick={() => stop.mutate()}>Stop sharing my voice</Button>}
        {m.mine && yes && <Link href={`/messages/${m.conversation_id}/rehearse`} className={buttonClass("primary", "sm")}>Rehearse</Link>}
        {m.mine && open && <Button size="sm" tone="quiet" onClick={onDelete}>Take back the request</Button>}</div>}
      {answering && <Answer id={id} name={name} refresh={refresh} onClose={() => setAnswering(false)} />}
    </div>
  );
}
const POINTS = ["{name} practises a talk with a computer that plays you, and hears it in a copy of your voice.", "It is always marked as simulated, and only {name} can use it. It can't be used in calls or messages.", "To make it, your recording is sent to Sarvam AI each time a line is spoken. Elora keeps the recording encrypted.", "It ends after 90 days, or as soon as you tap Stop sharing my voice in this chat."];
/** Saying yes is done by voice: a sentence written just now, read aloud, which is also what the copy is made from. */
function Answer({ id, name, refresh, onClose }: { id: string; name: string; refresh: string[][]; onClose: () => void }) {
  const t = useT(), menus = useLang(), mine = useMe().data?.communication_language, [chosen, setChosen] = useState<SpokenLanguage | null>(null), lang = chosen ?? mine ?? "en-IN";
  const own = (s: string) => translateFor(s, lang, menus), say = (s: string) => own(s).replaceAll("{name}", name), at = { params: { path: { consent_id: id } } }, [audio, setAudio] = useState<Blob | null>(null);
  const phrase = useAct((language: SpokenLanguage) => ok(api.POST("/api/v1/rehearsal-voice/{consent_id}/phrase", { ...at, body: { language } })), { onDone: () => setAudio(null) }), p = phrase.data;
  const agree = useAct(async () => {
    try { const m = await api.upload({ data: audio!, type: audio!.type, name: "Consent sentence" }); return await ok(api.POST("/api/v1/rehearsal-voice/{consent_id}/accept", { ...at, body: { media_id: m.id, i_consent: true } })); }
    catch (e) { phrase.mutate(lang); throw e; } // each sentence can be tried once
  }, { refresh, done: "Your voice is shared", onDone: onClose });
  const pick = <Field label={t("Language to read in")}>{(f) => <Select {...f} value={lang} disabled={phrase.isPending || agree.isPending} onChange={(e) => { const next = e.target.value as SpokenLanguage; setChosen(next); if (p) phrase.mutate(next); }}>{SPOKEN_LANGUAGES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</Select>}</Field>;
  return (
    <Dialog open onClose={onClose} title={p ? own("Read this aloud") : say("Let {name} rehearse with your voice?")}>
      {p ? <div className="grid gap-5">{pick}<p lang={p.language} className="display rounded-card bg-tint p-5 text-[1.25rem] leading-snug text-on-tint">{p.text}</p><p className="text-muted">{own("Read it in your usual voice, somewhere quiet. Reading it is your permission.")}</p><Recorder value={audio} onChange={setAudio} max={28} disabled={agree.isPending || phrase.isPending} /><Button busy={agree.isPending || phrase.isPending} disabled={!audio} onClick={() => agree.mutate()}>Share my voice</Button></div>
        : <div className="grid gap-5"><ul className="grid list-disc gap-2 pl-5">{POINTS.map((x) => <li key={x}>{say(x)}</li>)}</ul><p className="text-muted">{say("You won't see what {name} rehearses. Saying no is fine too.")}</p>{pick}<Button busy={phrase.isPending} onClick={() => phrase.mutate(lang)}>Continue to the sentence</Button></div>}
    </Dialog>
  );
}
