"use client";
import { api, ok, useAct } from "@/lib/data";
import { useT } from "@/lib/i18n";
import { Button } from "./ui";
/** Asked once, in the first chat with someone who uses another language. Until there is a yes, nothing is sent to be translated. */
export function AskTranslation() {
  const t = useT(), say = useAct((allow: boolean) => ok(api.PUT("/api/v1/users/me/translate-messages", { body: { allow } })), { refresh: [["conversations"], ["languages"], ["messages"], ["consents"]] });
  return <section aria-label={t("Translation")} className="grid gap-2 border-t border-line px-4 py-3 sm:px-6"><p className="font-semibold">{t("Some people here use another language. May Elora translate what you write and say, in all your chats?")}</p><p className="text-[0.95rem] text-muted">{t("Sarvam AI does the translating. This doesn't let April read your chats. You can change it in a chat's details.")}</p><div className="flex flex-wrap gap-2"><Button size="sm" busy={say.isPending} onClick={() => say.mutate(true)}>Yes, translate</Button><Button size="sm" tone="quiet" disabled={say.isPending} onClick={() => say.mutate(false)}>No, keep my words as they are</Button></div></section>;
}
