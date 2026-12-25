"use client";
import { SubNav } from "@/components/sub-nav";
import { useProblem } from "@/lib/problem";
import { Hand, Mic, MicOff, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { AprilText } from "@/components/april-text";
import { April, type AprilState } from "@/components/marks";
import { ProposalCard } from "@/components/proposal";
import { SourceList } from "@/components/sources";
import { Button, buttonClass, IconButton, Notice, Page } from "@/components/ui";
import { useAprilStatus, useMe } from "@/lib/data";
import { languageName } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { closeVoice, interruptVoice, muteVoice, openVoice, useVoice, type VoiceState } from "@/lib/voice";
const WORDS: Record<VoiceState, string> = { OFF: "Tap to talk", IDLE: "Connecting", LISTENING: "Listening", USER_SPEAKING: "Listening", THINKING: "Thinking", ASSISTANT_SPEAKING: "Speaking. Just talk to interrupt", INTERRUPTED: "Go on", RECONNECTING: "Reconnecting", ENDED: "Tap to talk again" };
const MARK: Record<VoiceState, AprilState> = { OFF: "idle", IDLE: "thinking", LISTENING: "listening", USER_SPEAKING: "listening", THINKING: "thinking", ASSISTANT_SPEAKING: "speaking", INTERRUPTED: "listening", RECONNECTING: "thinking", ENDED: "idle" };
export default function VoicePage() {
  const t = useT();
  const me = useMe().data!, status = useAprilStatus().data, v = useVoice(), on = !["OFF", "ENDED"].includes(v.state), end = useRef<HTMLDivElement>(null);
  useProblem(v.error);
  useEffect(() => closeVoice, []);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [v.turns]);
  if (status && !status.voice) return <Page title="Talk with April" back="/april"><Notice title="Voice isn't available on this server">Talking with April needs a Sarvam key, which hasn't been added yet. Everything she can look up still works in text.</Notice><Link href="/april" className={buttonClass("primary") + " mt-5"}>Ask in text</Link></Page>;
  return (
    <div className="mx-auto flex h-[calc(100dvh-var(--top)-var(--dock))] max-w-[56rem] flex-col px-4 sm:px-6">
      <header className="flex items-center justify-between py-4 lg:max-[68.5rem]:pr-12"><h1 className="text-[1.5rem]">Talk with April</h1><Link href="/april" onClick={closeVoice} aria-label="Close" className="grid size-11 place-items-center rounded-full text-muted hover:bg-sunken"><X aria-hidden /></Link></header>
      <SubNav className="mb-4 shrink-0" />
      <div className="min-h-0 flex-1 overflow-y-auto"><div className="grid gap-5 pb-6">{v.turns.map((s) => <div key={s.id} className="grid gap-3"><p className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-sunken px-4 py-2.5">{s.me}</p>{s.april && <div className="text-[1.1rem]"><AprilText text={s.april} sources={s.sources} /><SourceList sources={s.sources} /></div>}</div>)}{v.proposal && <ProposalCard p={v.proposal} />}{v.partial && <p className="ml-auto max-w-[85%] text-right italic text-muted">{v.partial}</p>}<div ref={end} /></div></div>
      <div className="grid justify-items-center gap-4 pb-8 pt-4"><button type="button" onClick={() => (on ? v.state === "ASSISTANT_SPEAKING" && interruptVoice() : void openVoice(me.communication_language))} aria-label={WORDS[v.state]} className="grid size-52 place-items-center rounded-full bg-tint transition-transform" style={{ transform: `scale(${1 + (v.state === "USER_SPEAKING" ? v.level * 0.12 : 0)})` }}><April size={132} state={MARK[v.state]} /></button>
        <p role="status" className="text-[1.15rem] font-semibold">{v.muted && on ? "Your microphone is off" : WORDS[v.state]}</p>
        {on ? <div className="flex gap-3"><IconButton label={v.muted ? "Turn microphone on" : "Turn microphone off"} icon={v.muted ? MicOff : Mic} onClick={muteVoice} className="size-13 bg-sunken" />{v.state === "ASSISTANT_SPEAKING" && <IconButton label="Stop April" icon={Hand} onClick={interruptVoice} className="size-13 bg-sunken" />}<Button tone="danger" className="min-h-13" onClick={closeVoice}>End</Button></div> : <><p className="text-center">{[me.communication_language, me.second_language].filter((l) => !!l).map((l) => languageName(l!)).join(" · ")} <Link href="/settings?view=language" className="ml-2 inline-flex min-h-10 items-center font-semibold text-primary hover:underline">{t("Change languages")}</Link></p><p className="max-w-[44ch] text-center text-muted">April has a computer-made voice. Your speech is sent to Sarvam AI to be turned into text, and Elora doesn't keep the audio.</p></>}</div>
    </div>
  );
}
