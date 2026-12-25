"use client";
import type { Language, Languages, SpokenLanguage } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button, Dialog, Field, Loaded, Select, Toggle } from "@/components/ui";
import { api, ok, useAct } from "@/lib/data";
import { LANGUAGES, SPOKEN_LANGUAGES } from "@/lib/format";
import { useT } from "@/lib/i18n";
/** Two languages, and what may happen to this person's own words so relatives can follow them. Both permissions start off. */
export function LanguageForm({ onSaved, action = "Save" }: { onSaved?: () => void; action?: string }) {
  const q = useQuery({ queryKey: ["languages"], queryFn: () => ok(api.GET("/api/v1/users/me/languages")) });
  return <Loaded query={q}>{(v) => <Form key={JSON.stringify(v)} now={v} onSaved={onSaved} action={action} />}</Loaded>;
}
function Form({ now, onSaved, action }: { now: Languages; onSaved?: () => void; action: string }) {
  const t = useT(), [f, setF] = useState(now);
  const save = useAct(() => ok(api.PUT("/api/v1/users/me/languages", { body: { preferred_language: f.preferred_language, communication_language: f.communication_language, translate_messages: f.translate_messages, translate_voice: f.translate_messages && f.translate_voice } })), { refresh: [["languages"], ["me"], ["messages"], ["conversations"], ["consents"], ["briefing"]], done: onSaved ? undefined : "Saved", onDone: () => onSaved?.() });
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
      <Field label={t("App language")} hint="For menus and buttons. Some screens are still in English.">{(p) => <Select {...p} value={f.preferred_language} onChange={(e) => setF({ ...f, preferred_language: e.target.value as Language })}>{LANGUAGES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</Select>}</Field>
      <Field label={t("Language for April and chats")} hint="April speaks this with you, and messages in other languages are translated into it.">{(p) => <Select {...p} value={f.communication_language} onChange={(e) => setF({ ...f, communication_language: e.target.value as SpokenLanguage })}>{SPOKEN_LANGUAGES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</Select>}</Field>
      {now.available ? <div className="divide-y divide-line">
        <Toggle label={t("Translate my messages")} hint="Relatives who use another language get what you write and say in theirs. Sarvam AI processes your words to do this. It doesn't let April read your chats." checked={f.translate_messages} onChange={(translate_messages) => setF({ ...f, translate_messages })} />
        {now.voice_available ? <Toggle label={t("Speak translations in my voice")} hint="Your translated voice messages use an AI copy of your voice, made from that message and marked as AI. Elora doesn't save the copy. Without this, a standard AI voice is used." disabled={!f.translate_messages} checked={f.translate_messages && f.translate_voice} onChange={(translate_voice) => setF({ ...f, translate_voice })} /> : <p className="py-3 text-[0.95rem] text-muted">Your translated voice messages use a standard AI voice.</p>}
      </div> : <p className="text-muted">Translation isn't available on this server.</p>}
      <Button type="submit" className="w-fit" busy={save.isPending}>{t(action)}</Button>
    </form>
  );
}
/** Asked once of people who joined before there were two languages. Closing it asks again next time. */
export function LanguagePrompt() {
  const t = useT(), [open, setOpen] = useState(true);
  return <Dialog open={open} onClose={() => setOpen(false)} title={t("Your languages")} description="You can change these in Settings."><LanguageForm onSaved={() => setOpen(false)} /></Dialog>;
}
