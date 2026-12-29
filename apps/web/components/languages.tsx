"use client";
import type { Language, Languages, SpokenLanguage } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button, Dialog, Field, Loaded, Select, Toggle } from "@/components/ui";
import { ReadAloud } from "./read-aloud";
import { api, ok, useAct } from "@/lib/data";
import { LANGUAGES, SPOKEN_LANGUAGES } from "@/lib/format";
import { useT } from "@/lib/i18n";
/** Two languages, and what this person wants translated for them. Permission for their own words is asked for in a chat. */
export function LanguageForm({ onSaved, action = "Save" }: { onSaved?: () => void; action?: string }) {
  const q = useQuery({ queryKey: ["languages"], queryFn: () => ok(api.GET("/api/v1/users/me/languages")) });
  return <Loaded query={q}>{(v) => <><Form key={JSON.stringify({ ...v, translate_messages: 0, translate_voice: 0 })} now={v} onSaved={onSaved} action={action} />{!onSaved && v.available && <MyVoice now={v} />}</>}</Loaded>;
}
function Form({ now, onSaved, action }: { now: Languages; onSaved?: () => void; action: string }) {
  const t = useT(), [f, setF] = useState(now);
  const save = useAct(() => ok(api.PUT("/api/v1/users/me/languages", { body: { preferred_language: f.preferred_language, communication_language: f.communication_language, second_language: f.second_language ?? null, auto_translate_text: f.auto_translate_text, auto_translate_voice: f.auto_translate_voice } })), { refresh: [["languages"], ["me"], ["messages"], ["conversations"], ["consents"], ["briefing"]], done: onSaved ? undefined : "Saved", onDone: () => onSaved?.() });
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
      <Field label={t("App language")} hint="For menus and buttons. Some screens are still in English.">{(p) => <Select {...p} value={f.preferred_language} onChange={(e) => setF({ ...f, preferred_language: e.target.value as Language })}>{LANGUAGES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</Select>}</Field>
      <Field label={t("Language for April and chats")} hint="April speaks this with you, and messages in other languages are translated into it.">{(p) => <Select {...p} value={f.communication_language} onChange={(e) => setF({ ...f, communication_language: e.target.value as SpokenLanguage, second_language: f.second_language === e.target.value ? null : f.second_language })}>{SPOKEN_LANGUAGES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</Select>}</Field>
      <Field label={t("Second language for April Voice")} hint="Speak either one. April answers in the language you just used.">{(p) => <Select {...p} value={f.second_language ?? ""} onChange={(e) => setF({ ...f, second_language: (e.target.value || null) as SpokenLanguage | null })}><option value="">{t("No second language")}</option>{SPOKEN_LANGUAGES.filter(([v]) => v !== f.communication_language).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</Select>}</Field>
      {now.available ? <section><h3 className="mt-2 text-[1.1rem]">{t("Messages you receive")}</h3><div className="divide-y divide-line">
        <Toggle label={t("Translate chat messages automatically")} hint="When this is off, choose Translate from a message's menu." checked={f.auto_translate_text} onChange={(auto_translate_text) => setF({ ...f, auto_translate_text })} />
        <Toggle label={t("Translate voice messages automatically")} hint="When this is off, you hear the original until you choose Translate." checked={f.auto_translate_voice} onChange={(auto_translate_voice) => setF({ ...f, auto_translate_voice })} />
      </div></section> : <p className="text-muted">Translation isn't available on this server.</p>}
      <Button type="submit" className="w-fit" busy={save.isPending}>{t(action)}</Button>
    </form>
  );
}
const VOICE = ["When a relative uses another language, they hear your translated voice messages in an AI copy of your voice, marked as AI.", "It can only say the translation of a voice message you sent.", "To make it, your recording is sent to Sarvam AI with each translation. Elora keeps the recording encrypted.", "This also lets Sarvam AI translate what you write and say in all your chats. It doesn't let April read them.", "It ends after a year, or as soon as you switch it off here."];
/** Switching this on means reading a sentence aloud; it is kept apart from Save because it takes effect by itself. */
function MyVoice({ now }: { now: Languages }) {
  const t = useT(), [asking, setAsking] = useState(false), refresh = [["languages"], ["messages"], ["conversations"], ["consents"]], stop = useAct(() => ok(api.DELETE("/api/v1/users/me/translation-voice")), { refresh });
  return <section className="mt-8"><h3 className="text-[1.1rem]">{t("Messages you send")}</h3>
    {now.voice_available ? <Toggle label={t("Speak translations in my voice")} hint="Relatives who use another language hear your voice messages in an AI copy of your voice. You read a sentence aloud to switch it on. Without it, a standard AI voice is used." checked={now.translate_voice} disabled={stop.isPending} onChange={(on) => (on ? setAsking(true) : stop.mutate(undefined))} /> : <p className="py-3 text-[0.95rem] text-muted">Your translated voice messages use a standard AI voice.</p>}
    {asking && <ReadAloud title="Speak translations in your voice?" points={VOICE} action="Use my voice" done="Your voice is on for translations" refresh={refresh} onClose={() => setAsking(false)}
      sentence={(language) => ok(api.POST("/api/v1/users/me/translation-voice/phrase", { body: { language } }))} accept={(media_id) => ok(api.POST("/api/v1/users/me/translation-voice", { body: { media_id, i_consent: true } }))} />}</section>;
}
/** Asked once of people who joined before there were two languages. Closing it asks again next time. */
export function LanguagePrompt() {
  const t = useT(), [open, setOpen] = useState(true);
  return <Dialog open={open} onClose={() => setOpen(false)} title={t("Your languages")} description="You can change these in Settings."><LanguageForm onSaved={() => setOpen(false)} /></Dialog>;
}
