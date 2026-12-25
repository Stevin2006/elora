import { AudioLines, Hand, Mic, MicOff } from "lucide-react-native";
import { useEffect } from "react";
import { AppState, View } from "react-native";
import { useCall } from "@/lib/call";
import { useAprilStatus, useMe } from "@/lib/data";
import { useProblem } from "@/lib/problem";
import { closeVoice, interruptVoice, muteVoice, openVoice, useVoice, type About, type VoiceState } from "@/lib/voice";
import { Button, Card, IconBtn, Row, T } from "./ui";
const WORDS: Record<VoiceState, string> = { OFF: "", IDLE: "Connecting", LISTENING: "Listening", USER_SPEAKING: "Listening", THINKING: "Thinking", ASSISTANT_SPEAKING: "Speaking", INTERRUPTED: "Go on", RECONNECTING: "Reconnecting", ENDED: "" };
export const useTalking = () => useVoice((s) => !["OFF", "ENDED"].includes(s.state));
/** Speaking instead of typing, on the screen itself. What was said is saved with the rest of the conversation. */
export function TalkAloud({ about, onEnd, disabled }: { about: About; onEnd: (session: string | null) => void; disabled?: boolean }) {
  const me = useMe().data, ready = useAprilStatus().data?.voice, v = useVoice(), on = useTalking(), call = useCall((s) => s.call);
  useProblem(v.error);
  useEffect(() => { const a = AppState.addEventListener("change", (s) => { if (s === "background") closeVoice(); }); return () => { a.remove(); closeVoice(); }; }, []);
  useEffect(() => { if (call) closeVoice(); }, [call]);
  if (!ready || !me) return null;
  if (!on) return <Button tone="soft" icon={AudioLines} title="Speak instead" disabled={disabled || !!call} onPress={() => void openVoice(me.communication_language, about)} />;
  return <Card tone="tint"><Row><View style={{ flex: 1 }}><T weight={600} color="onTint" live>{v.muted ? "Your microphone is off" : WORDS[v.state]}</T></View><IconBtn label={v.muted ? "Turn microphone on" : "Turn microphone off"} icon={v.muted ? MicOff : Mic} onPress={muteVoice} />{v.state === "ASSISTANT_SPEAKING" && <IconBtn label="Stop speaking" icon={Hand} onPress={interruptVoice} />}<Button small tone="danger" title="End" onPress={() => { const { session } = useVoice.getState(); closeVoice(); onEnd(session); }} /></Row></Card>;
}
