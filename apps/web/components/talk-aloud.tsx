"use client";
import { AudioLines, Hand, Mic, MicOff } from "lucide-react";
import { useEffect } from "react";
import { useAprilStatus, useMe } from "@/lib/data";
import { useProblem } from "@/lib/problem";
import { closeVoice, interruptVoice, muteVoice, openVoice, useVoice, type About, type VoiceState } from "@/lib/voice";
import { Button, IconButton } from "./ui";
const WORDS: Record<VoiceState, string> = { OFF: "", IDLE: "Connecting", LISTENING: "Listening", USER_SPEAKING: "Listening", THINKING: "Thinking", ASSISTANT_SPEAKING: "Speaking. Just talk to interrupt", INTERRUPTED: "Go on", RECONNECTING: "Reconnecting", ENDED: "" };
export const useTalking = () => useVoice((s) => !["OFF", "ENDED"].includes(s.state));
/** Speaking instead of typing, on the page itself. What was said is saved with the rest of the conversation. */
export function TalkAloud({ about, onEnd, disabled }: { about: About; onEnd: (session: string | null) => void; disabled?: boolean }) {
  const me = useMe().data!, ready = useAprilStatus().data?.voice, v = useVoice(), on = useTalking();
  useProblem(v.error);
  useEffect(() => closeVoice, []);
  if (!ready) return null;
  if (!on) return <Button tone="soft" icon={AudioLines} disabled={disabled} onClick={() => void openVoice(me.communication_language, about)}>Speak instead</Button>;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-card bg-tint p-2 pl-4 text-on-tint"><span aria-hidden className="size-3 rounded-full bg-fill" style={{ transform: `scale(${1 + v.level})` }} /><p role="status" className="min-w-36 flex-1 font-semibold">{v.muted ? "Your microphone is off" : WORDS[v.state]}</p>
      <IconButton label={v.muted ? "Turn microphone on" : "Turn microphone off"} icon={v.muted ? MicOff : Mic} onClick={muteVoice} />{v.state === "ASSISTANT_SPEAKING" && <IconButton label="Stop speaking" icon={Hand} onClick={interruptVoice} />}
      <Button tone="danger" size="sm" onClick={() => { const { session } = useVoice.getState(); closeVoice(); onEnd(session); }}>End</Button></div>
  );
}
