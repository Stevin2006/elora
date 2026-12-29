import { LANGUAGES, SPOKEN_LANGUAGES } from "@elora/core";
import type { Languages, SpokenLanguage } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { ReadAloud } from "@/components/read-aloud";
import { Button, Field, H, Loaded, Pick, Sheet, T, Toggle } from "@/components/ui";
import { api, ok, useAct, useT } from "@/lib/data";
/** Two languages, and what this person wants translated for them. Permission for their own words is asked for in a chat. */
export function LanguageForm({ onSaved, action = "Save" }: { onSaved?: () => void; action?: string }) {
  const q = useQuery({ queryKey: ["languages"], queryFn: () => ok(api.GET("/api/v1/users/me/languages")) });
  return <Loaded query={q}>{(v) => <><Form key={JSON.stringify({ ...v, translate_messages: 0, translate_voice: 0 })} now={v} onSaved={onSaved} action={action} />{!onSaved && v.available && <MyVoice now={v} />}</>}</Loaded>;
}
function Form({ now, onSaved, action }: { now: Languages; onSaved?: () => void; action: string }) {
  const t = useT(), [f, setF] = useState(now);
  const save = useAct(() => ok(api.PUT("/api/v1/users/me/languages", { body: { preferred_language: f.preferred_language, communication_language: f.communication_language, second_language: f.second_language ?? null, auto_translate_text: f.auto_translate_text, auto_translate_voice: f.auto_translate_voice } })), { refresh: [["languages"], ["me"], ["messages"], ["conversations"], ["consents"], ["briefing"]], done: onSaved ? undefined : "Saved", onDone: () => onSaved?.() });
  return <View style={{ gap: 16 }}>
    <Field label={t("App language")} hint="For menus and buttons. Some screens are still in English."><Pick label={t("App language")} value={f.preferred_language} onChange={(preferred_language) => setF({ ...f, preferred_language })} options={LANGUAGES} /></Field>
    <Field label={t("Language for April and chats")} hint="April speaks this with you, and messages in other languages are translated into it."><Pick label={t("Language for April and chats")} value={f.communication_language} onChange={(communication_language) => setF({ ...f, communication_language, second_language: f.second_language === communication_language ? null : f.second_language })} options={SPOKEN_LANGUAGES} /></Field>
    <Field label={t("Second language for April Voice")} hint="Speak either one. April answers in the language you just used."><Pick<SpokenLanguage | ""> label={t("Second language for April Voice")} value={f.second_language ?? ""} onChange={(v) => setF({ ...f, second_language: v || null })} options={[["", t("No second language")], ...SPOKEN_LANGUAGES.filter(([v]) => v !== f.communication_language)]} /></Field>
    {now.available ? <View>
      <H>{t("Messages you receive")}</H>
      <Toggle label={t("Translate chat messages automatically")} hint="When this is off, choose Translate from a message's menu." value={f.auto_translate_text} onChange={(auto_translate_text) => setF({ ...f, auto_translate_text })} />
      <Toggle label={t("Translate voice messages automatically")} hint="When this is off, you hear the original until you choose Translate." value={f.auto_translate_voice} onChange={(auto_translate_voice) => setF({ ...f, auto_translate_voice })} />
    </View> : <T color="muted">Translation isn't available on this server.</T>}
    <Button title={t(action)} busy={save.isPending} onPress={() => save.mutate(undefined)} /></View>;
}
const VOICE = ["When a relative uses another language, they hear your translated voice messages in an AI copy of your voice, marked as AI.", "It can only say the translation of a voice message you sent.", "To make it, your recording is sent to Sarvam AI with each translation. Elora keeps the recording encrypted.", "This also lets Sarvam AI translate what you write and say in all your chats. It doesn't let April read them.", "It ends after a year, or as soon as you switch it off here."];
/** Switching this on means reading a sentence aloud; it is kept apart from Save because it takes effect by itself. */
function MyVoice({ now }: { now: Languages }) {
  const t = useT(), [asking, setAsking] = useState(false), refresh = [["languages"], ["messages"], ["conversations"], ["consents"]], stop = useAct(() => ok(api.DELETE("/api/v1/users/me/translation-voice")), { refresh });
  return <View><H>{t("Messages you send")}</H>
    {now.voice_available ? <Toggle label={t("Speak translations in my voice")} hint="Relatives who use another language hear your voice messages in an AI copy of your voice. You read a sentence aloud to switch it on. Without it, a standard AI voice is used." value={now.translate_voice} disabled={stop.isPending} onChange={(on) => (on ? setAsking(true) : stop.mutate(undefined))} /> : <T size={15.5} color="muted">Your translated voice messages use a standard AI voice.</T>}
    {asking && <ReadAloud title="Speak translations in your voice?" points={VOICE} action="Use my voice" done="Your voice is on for translations" refresh={refresh} onClose={() => setAsking(false)}
      sentence={(language) => ok(api.POST("/api/v1/users/me/translation-voice/phrase", { body: { language } }))} accept={(media_id) => ok(api.POST("/api/v1/users/me/translation-voice", { body: { media_id, i_consent: true } }))} />}</View>;
}
/** Asked once of people who joined before there were two languages. Closing it asks again next time. */
export function LanguagePrompt() {
  const t = useT(), [open, setOpen] = useState(true);
  return <Sheet open={open} onClose={() => setOpen(false)} title={t("Your languages")} intro="You can change these in Settings."><LanguageForm onSaved={() => setOpen(false)} /></Sheet>;
}
