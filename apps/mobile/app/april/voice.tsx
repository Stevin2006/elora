import { languageName } from "@elora/core";
import { useKeepAwake } from "expo-keep-awake";
import { Hand, Mic, MicOff } from "lucide-react-native";
import { useRouter } from "expo-router";
import { useEffect, useRef, type ComponentRef } from "react";
import { AppState, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { April } from "@/components/marks";
import { AprilText, ProposalCard, Sources } from "@/components/parts";
import { Button, IconBtn, Notice, Row, Screen, T, useC } from "@/components/ui";
import { useCall } from "@/lib/call";
import { useAprilStatus, useMe, useT } from "@/lib/data";
import { useProblem } from "@/lib/problem";
import { closeVoice, interruptVoice, muteVoice, openVoice, useVoice, type VoiceState } from "@/lib/voice";
const WORDS: Record<VoiceState, string> = { OFF: "Tap to talk", IDLE: "Connecting", LISTENING: "Listening", USER_SPEAKING: "Listening", THINKING: "Thinking", ASSISTANT_SPEAKING: "Speaking. Tap to interrupt", INTERRUPTED: "Go on", RECONNECTING: "Reconnecting", ENDED: "Tap to talk again" };
export default function Voice() {
  const t = useT();
  const me = useMe().data, status = useAprilStatus().data, v = useVoice(), call = useCall((s) => s.call), c = useC(), edge = useSafeAreaInsets(), router = useRouter(), box = useRef<ComponentRef<typeof ScrollView>>(null), on = !["OFF", "ENDED"].includes(v.state);
  useKeepAwake();
  useProblem(v.error);
  useEffect(() => { const a = AppState.addEventListener("change", (s) => { if (s === "background") closeVoice(); }); return () => { a.remove(); closeVoice(); }; }, []);
  useEffect(() => { if (call) closeVoice(); }, [call]);
  if (status && !status.voice) return <Screen back title="Talk with April"><Notice title="Voice isn't available on this server">Talking with April needs a Sarvam key, which hasn't been added yet. Everything she can look up still works in text.</Notice><Button title="Ask in text" onPress={() => router.replace("/april")} /></Screen>;
  return <Screen bare back title="Talk with April"><ScrollView ref={box} style={{ flex: 1 }} contentContainerStyle={{ padding: 20, gap: 18 }} onContentSizeChange={() => box.current?.scrollToEnd()}>{v.turns.map((s) => <View key={s.id} style={{ gap: 10 }}><T weight={600} color="muted">{s.me}</T>{!!s.april && <><AprilText text={s.april} sources={s.sources} /><Sources sources={s.sources} /></>}</View>)}{v.proposal && <ProposalCard p={v.proposal} />}{!!v.partial && <T color="muted">{v.partial}</T>}</ScrollView>
    <View style={{ alignItems: "center", gap: 12, padding: 20, paddingBottom: edge.bottom + 20 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={WORDS[v.state]} disabled={!me || !!call} onPress={() => (on ? v.state === "ASSISTANT_SPEAKING" && interruptVoice() : void openVoice(me!.communication_language))} style={{ width: 176, height: 176, borderRadius: 88, alignItems: "center", justifyContent: "center", backgroundColor: c.tint, transform: [{ scale: 1 + v.level * 0.12 }] }}><April size={128} thinking={["IDLE", "THINKING", "RECONNECTING"].includes(v.state)} /></Pressable>
      <T size={20} weight={600} live>{call ? "Finish your call first" : v.muted && on ? "Your microphone is off" : WORDS[v.state]}</T>
      {on ? <Row><IconBtn tone="soft" label={v.muted ? "Turn microphone on" : "Turn microphone off"} icon={v.muted ? MicOff : Mic} onPress={muteVoice} />{v.state === "ASSISTANT_SPEAKING" && <IconBtn tone="soft" label="Stop April" icon={Hand} onPress={interruptVoice} />}<Button tone="danger" title="End" onPress={closeVoice} /></Row> : <>{me && <Row gap={4} style={{ flexWrap: "wrap", justifyContent: "center" }}><T>{[me.communication_language, me.second_language].filter((l) => !!l).map((l) => languageName(l!)).join(" · ")}</T><Button small tone="quiet" title={t("Change languages")} onPress={() => router.push("/settings")} /></Row>}<T size={15.5} color="muted" style={{ textAlign: "center" }}>April has a computer-made voice. Your speech is sent to Sarvam AI to be turned into text, and Elora doesn't keep the audio.</T></>}</View></Screen>;
}
