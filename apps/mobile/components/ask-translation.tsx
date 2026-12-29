import { View } from "react-native";
import { Button, T, useC } from "@/components/ui";
import { api, ok, useAct, useT } from "@/lib/data";
/** Asked once, in the first chat with someone who uses another language. Until there is a yes, nothing is sent to be translated. */
export function AskTranslation() {
  const c = useC();
  const t = useT(), say = useAct((allow: boolean) => ok(api.PUT("/api/v1/users/me/translate-messages", { body: { allow } })), { refresh: [["conversations"], ["languages"], ["messages"], ["consents"]] });
  return <View style={{ gap: 8, borderTopWidth: 1, borderColor: c.line, paddingHorizontal: 16, paddingVertical: 12 }}><T weight={600}>{t("Some people here use another language. May Elora translate what you write and say, in all your chats?")}</T><T size={15.5} color="muted">{t("Sarvam AI does the translating. This doesn't let April read your chats. You can change it in a chat's details.")}</T><Button small title="Yes, translate" busy={say.isPending} onPress={() => say.mutate(true)} /><Button small tone="quiet" title="No, keep my words as they are" disabled={say.isPending} onPress={() => say.mutate(false)} /></View>;
}
