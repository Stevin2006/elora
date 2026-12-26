import { useRouter } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { go } from "@/components/parts";
import { Button, H, Row, T, useC } from "@/components/ui";
import { failed, useMe, useT } from "@/lib/data";
import { demoOpen, signIn, signOut } from "@/lib/session";

/** Opens a private copy of the invented family. Shown only when the server offers it. */
export function TryDemo() {
  const t = useT(), [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => { void demoOpen().then(setOpen); }, []);
  if (!open) return null;
  return <View style={{ gap: 8 }}><T size={16} color="muted" style={{ textAlign: "center" }}>Just looking? Step into an invented family for a day. No account needed.</T>
    <Button tone="soft" title={t("Try the demo")} busy={busy} onPress={async () => { setBusy(true); try { await signIn("demo", {}); } catch (e) { setBusy(false); failed(e); } }} /></View>;
}
const TRY: [title: string, about: string, link: string][] = [
  ["Ask April what you promised Kamala", "She shows where she found it.", "/april"],
  ["Talk through the tense chat with Suresh", "Only you see it. Then rehearse what you'd say.", "/reconnect"],
  ["Read Kamala's Tamil recipe", "April can translate it or read it aloud.", "/heritage"],
  ["See how everyone is related", "Three families meet in one tree.", "/tree"],
];
/** What this place is, and where to start. */
export function DemoGuide() {
  const me = useMe().data, t = useT(), c = useC(), router = useRouter(), [leaving, setLeaving] = useState(false);
  if (!me?.demo_until) return null;
  return <View style={{ borderRadius: 20, backgroundColor: c.sunken, padding: 18, gap: 6 }}><H>{t("Things to try")}</H>
    <T size={16} color="muted">You're Ananya, in a family we made up. Nobody will answer your messages or calls. This copy is yours alone and is deleted after a day, or when you leave.</T>
    {TRY.map(([title, about, link]) => <Pressable key={link} accessibilityRole="button" accessibilityLabel={title} onPress={() => router.push(go(link))} style={{ minHeight: 52, justifyContent: "center", paddingVertical: 6 }}><Row gap={8}><View style={{ flex: 1 }}><T weight={600}>{title}</T><T size={15} color="muted">{about}</T></View><ChevronRight size={20} color={c.muted} /></Row></Pressable>)}
    <Button tone="quiet" title={t("Leave the demo")} busy={leaving} onPress={() => { setLeaving(true); void signOut(); }} /></View>;
}
