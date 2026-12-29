import { problem } from "@/lib/problem";
import { ago } from "@elora/core";
import type { AprilLine, Proposal } from "@elora/shared-types";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { AudioLines, ChevronRight, History, Plus, Send, Square, Trash2, Volume2 } from "lucide-react-native";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { CheckIns } from "@/components/check-ins";
import { April } from "@/components/marks";
import { AprilText, go, ProposalCard, Sources } from "@/components/parts";
import { Button, IconBtn, Input, Loaded, Notice, Row, Screen, Sheet, Skeleton, T, useC } from "@/components/ui";
import { api, failed, ok, playAudio, say, useAct, useAprilStatus, useT } from "@/lib/data";
import { randomId } from "@/lib/id";
const STARTERS = ["What happened in the family this week?", "What did I promise recently?", "Whose birthday is coming up?", "Which stories has my grandmother shared?"];
type Line = Pick<AprilLine, "id" | "role" | "body" | "sources"> & { proposal: Proposal | null };
const mine = (body: string): Line => ({ id: randomId(), role: "USER", body, sources: [], proposal: null });
export default function AprilScreen() {
  const t = useT(), c = useC(), router = useRouter(), qc = useQueryClient(), status = useAprilStatus().data, [sid, setSid] = useState<string | null>(null), [lines, setLines] = useState<Line[]>([]), [draft, setDraft] = useState<string | null>(null), [text, setText] = useState(""), [past, setPast] = useState(false), [opening, setOpening] = useState(false);
  const abort = useRef<AbortController | null>(null), box = useRef<ComponentRef<typeof ScrollView>>(null), busy = draft !== null;
  useEffect(() => () => abort.current?.abort(), []);
  const again = useRef<((q: string) => void) | null>(null);
  const ask = async (q: string) => {
    if (!q.trim() || abort.current) return;
    const ctl = (abort.current = new AbortController()); let got = "";
    // The question goes back in the box, so nothing typed is lost if the pop-up is closed.
    const lost = (why: string) => { setLines((l) => l.slice(0, -1)); setText((t) => t || q); problem(why, { title: "April couldn't answer", action: { label: "Ask again", run: () => again.current?.(q) } }); };
    setText(""); setDraft(""); setLines((l) => [...l, mine(q)]);
    try {
      await api.stream("/api/v1/april/ask/stream", { text: q, session_id: sid }, (event, data) => {
        if (event === "start") setSid(data.session_id);
        else if (event === "delta") { got += data.text; setDraft(got); }
        else if (event === "done") setLines((l) => [...l, data]);
        else if (event === "error") lost(data.message);
      }, ctl.signal);
    } catch (e) {
      if (!ctl.signal.aborted) lost(say(e));
      else if (got) setLines((l) => [...l, { ...mine(got.replace(/\s*\[S\d+\]/g, "")), role: "ASSISTANT" }]);
    } finally { abort.current = null; setDraft(null); void qc.invalidateQueries({ queryKey: ["april", "sessions"] }); }
  };
  useEffect(() => { again.current = (q) => void ask(q); });
  const open = async (session_id: string) => { setPast(false); setOpening(true); try { setLines(await ok(api.GET("/api/v1/april/sessions/{session_id}", { params: { path: { session_id } } }))); setSid(session_id); } catch (e) { failed(e); } finally { setOpening(false); } };
  const fresh = () => { abort.current?.abort(); setSid(null); setLines([]); };
  return <Screen bare title={t("April")} actions={<>{lines.length > 0 && <IconBtn label="New conversation" icon={Plus} onPress={fresh} />}<IconBtn label="Earlier conversations" icon={History} onPress={() => setPast(true)} /><IconBtn tone="soft" label="Talk with April" icon={AudioLines} onPress={() => router.push(go("/april/voice"))} /></>}>
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}><ScrollView ref={box} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 20, flexGrow: 1 }} onContentSizeChange={() => lines.length && box.current?.scrollToEnd({ animated: !busy })}>
      {opening ? <Skeleton height={180} /> : !lines.length ? <><CheckIns /><T heading size={30} weight={700}>{t("What would you like to remember?")}</T><T color="muted">I look through what your family has shared with you, and show where each answer comes from. I can't see private chats unless the people in them allow it.</T>
        {status?.mode === "extractive" && <Notice title="April is running without a language model">This server has no Sarvam key, so she finds and lists the right moments but doesn't write or speak yet.</Notice>}
        <View style={{ gap: 9 }}>{STARTERS.map((s) => <Pressable key={s} accessibilityRole="button" onPress={() => ask(s)} style={{ backgroundColor: c.sunken, borderRadius: 20, paddingHorizontal: 18, paddingVertical: 14 }}><T weight={500}>{s}</T></Pressable>)}</View>
        <View>{([["/memories", "What April remembers"], ["/april/reminders", "Reminders"], ["/reconnect", "Talk something through privately"]] as const).map(([to, name]) => <Pressable key={to} accessibilityRole="link" onPress={() => router.push(go(to))} style={{ minHeight: 52, flexDirection: "row", alignItems: "center" }}><T weight={600} style={{ flex: 1 }}>{name}</T><ChevronRight size={20} color={c.muted} /></Pressable>)}</View></>
        : <>{lines.map((l) => l.role === "USER" ? <View key={l.id} style={{ alignSelf: "flex-end", maxWidth: "86%", backgroundColor: c.fill, borderRadius: 16, borderBottomRightRadius: 5, paddingHorizontal: 16, paddingVertical: 11 }}><T color="onPrimary">{l.body}</T></View> : <View key={l.id} style={{ flexDirection: "row", gap: 10 }}><April size={30} /><View style={{ flex: 1, gap: 10 }}><AprilText text={l.body} sources={l.sources} /><Sources sources={l.sources} />{l.proposal && <ProposalCard p={l.proposal} />}{status?.voice && <Listen id={l.id} />}</View></View>)}
          {busy && <View style={{ flexDirection: "row", gap: 10 }}><April size={30} thinking /><View style={{ flex: 1 }}>{draft ? <AprilText text={draft.replace(/\s*\[S?\d*,?\s*S?\d*\]?$/, "")} /> : <T color="muted" live>Looking through what's been shared with you</T>}</View></View>}</>}</ScrollView>
      <Row gap={8} style={{ paddingHorizontal: 14, paddingVertical: 10, alignItems: "flex-end" }}><Input accessibilityLabel="Ask April" placeholder={t("Ask April anything about your family")} multiline value={text} onChangeText={setText} maxLength={2000} style={{ flex: 1, minHeight: 50, maxHeight: 130, borderRadius: 18, textAlignVertical: "center" }} />{busy ? <IconBtn tone="soft" label="Stop" icon={Square} onPress={() => abort.current?.abort()} /> : <IconBtn tone="solid" label="Ask" icon={Send} disabled={!text.trim()} onPress={() => ask(text)} />}</Row></KeyboardAvoidingView>
    {past && <Past onClose={() => setPast(false)} onOpen={open} onDeleted={(id) => { if (id === sid) fresh(); }} />}</Screen>;
}
function Listen({ id }: { id: string }) {
  const [busy, setBusy] = useState(false);
  return <Button small tone="quiet" icon={Volume2} title="Listen" busy={busy} style={{ alignSelf: "flex-start", marginLeft: -14 }} onPress={async () => { setBusy(true); try { await playAudio(await api.audio("/api/v1/april/speak", { message_id: id })); } catch (e) { failed(e); } finally { setBusy(false); } }} />;
}
function Past({ onClose, onOpen, onDeleted }: { onClose: () => void; onOpen: (id: string) => void; onDeleted: (id: string) => void }) {
  const q = useQuery({ queryKey: ["april", "sessions"], queryFn: () => ok(api.GET("/api/v1/april/sessions")) }), remove = useAct((session_id: string) => ok(api.DELETE("/api/v1/april/sessions/{session_id}", { params: { path: { session_id } } })), { refresh: [["april", "sessions"]], onDone: (_, id) => onDeleted(id) });
  return <Sheet open onClose={onClose} title="Earlier conversations" intro="Only you can see these."><Loaded query={q}>{(l) => l.length ? <View>{l.map((s) => <Row key={s.id}><Pressable accessibilityRole="button" onPress={() => onOpen(s.id)} style={{ flex: 1, paddingVertical: 9 }}><T weight={600} lines={1}>{s.title}</T><T size={15} color="muted">{s.mode === "VOICE" ? "Voice · " : s.mode === "RECONNECT" ? "Talking it through · " : ""}{ago(s.updated_at)}</T></Pressable><IconBtn label={`Delete ${s.title}`} icon={Trash2} onPress={() => remove.mutate(s.id)} /></Row>)}</View> : <T color="muted">Nothing yet. Ask April something first.</T>}</Loaded></Sheet>;
}
