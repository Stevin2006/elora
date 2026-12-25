"use client";
import { SubNav } from "@/components/sub-nav";
import type { AprilLine, Proposal } from "@elora/shared-types";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AudioLines, History, Plus, Send, Square, Trash2, Volume2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AprilText } from "@/components/april-text";
import { April, Sparkle } from "@/components/marks";
import { CheckIns } from "@/components/check-ins";
import { ProposalCard } from "@/components/proposal";
import { SourceList } from "@/components/sources";
import { Button, buttonClass, Dialog, IconButton, Loaded, Notice, SkeletonList, Textarea } from "@/components/ui";
import { playBlob } from "@/lib/audio";
import { api, failed, ok, say, useAct, useAprilStatus } from "@/lib/data";
import { ago } from "@/lib/format";
import { takeOver } from "@/lib/ask";
import { useT } from "@/lib/i18n";
import { problem } from "@/lib/problem";

const STARTERS = ["What happened in the family this week?", "What did I promise recently?", "Whose birthday is coming up?", "Which stories has my grandmother shared?"];
type Line = Pick<AprilLine, "id" | "role" | "body"> & { sources: AprilLine["sources"]; proposal: Proposal | null };
export default function AprilPage() {
  const t = useT(), qc = useQueryClient(), status = useAprilStatus().data, extractive = status?.mode === "extractive";
  const [sid, setSid] = useState<string | null>(null), [lines, setLines] = useState<Line[]>([]), [draft, setDraft] = useState<string | null>(null), [text, setText] = useState(""), [history, setHistory] = useState(false), [opening, setOpening] = useState(false);
  const abort = useRef<AbortController | null>(null), end = useRef<HTMLDivElement>(null), box = useRef<HTMLTextAreaElement>(null), busy = draft !== null;
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { if (lines.length) end.current?.scrollIntoView({ block: "end", behavior: draft ? "auto" : "smooth" }); }, [lines, draft]);
  const again = useRef<((q: string) => void) | null>(null);
  const ask = useCallback(async (q: string) => {
    if (!q.trim() || abort.current) return;
    const ctl = (abort.current = new AbortController());
    setText(""); setDraft("");
    setLines((l) => [...l, { id: crypto.randomUUID(), role: "USER", body: q, sources: [], proposal: null }]);
    let got = "";
    // The question goes back in the box, so nothing typed is lost if the pop-up is closed.
    const lost = (why: string) => { setLines((l) => l.slice(0, -1)); setText((t) => t || q); problem(why, { title: "April couldn't answer", action: { label: "Ask again", run: () => again.current?.(q) } }); };
    try {
      await api.stream("/api/v1/april/ask/stream", { text: q, session_id: sid }, (event, data) => {
        if (event === "start") setSid(data.session_id);
        else if (event === "delta") { got += data.text; setDraft(got); }
        else if (event === "done") setLines((l) => [...l, data]);
        else if (event === "error") lost(data.message);
      }, ctl.signal);
    } catch (e) {
      if (!ctl.signal.aborted) lost(say(e));
      else if (got) setLines((l) => [...l, { id: crypto.randomUUID(), role: "ASSISTANT", body: got.replace(/\s*\[S\d+\]/g, ""), sources: [], proposal: null }]);
    } finally { abort.current = null; setDraft(null); void qc.invalidateQueries({ queryKey: ["april", "sessions"] }); }
  }, [sid, qc]);
  useEffect(() => { again.current = (q) => void ask(q); }, [ask]);
  useEffect(() => { const q = takeOver(); if (q) void ask(q); }, [ask]);
  const open = async (session_id: string) => { setHistory(false); setOpening(true); try { setLines(await ok(api.GET("/api/v1/april/sessions/{session_id}", { params: { path: { session_id } } }))); setSid(session_id); } catch (e) { failed(e); } finally { setOpening(false); } };
  const fresh = () => { abort.current?.abort(); setSid(null); setLines([]); box.current?.focus(); };
  return (
    <div className="mx-auto flex h-[calc(100dvh-var(--top)-var(--dock))] max-w-[56rem] flex-col px-4 sm:px-6">
      <header className="flex items-center gap-1 py-3 lg:pt-9 lg:max-[68.5rem]:pr-12"><h1 className="mr-auto flex items-center gap-3 text-[1.7rem]"><April size={36} state={busy ? "thinking" : "idle"} />{t("April")}</h1>
        {lines.length > 0 && <IconButton label="New conversation" icon={Plus} onClick={fresh} />}<IconButton label="Earlier conversations" icon={History} onClick={() => setHistory(true)} />
        <Link href="/april/voice" className={buttonClass("soft")}><AudioLines className="size-5" aria-hidden /><span className="max-sm:sr-only">Talk</span></Link></header>
      <SubNav className="shrink-0" />
      {!lines.length && <div className="shrink-0 empty:hidden [&>ul]:mt-3"><CheckIns /></div>}
      <div className="min-h-0 flex-1 overflow-y-auto pb-4" role="log" aria-label="Conversation with April" aria-busy={busy}>
        {opening ? <SkeletonList n={3} /> : !lines.length ? (
          <div className="grid min-h-full content-center gap-7 py-6"><div className="grid gap-3"><p className="display text-[1.9rem] sm:text-[2.3rem]">{t("What would you like to remember?")}</p><p className="max-w-[52ch] text-[1.08rem] text-muted">I look through what your family has shared with you, and show where each answer comes from. I can't see private chats unless the people in them allow it.</p></div>
            {extractive && <Notice title="April is running without a language model">This server has no Sarvam key, so she finds and lists the right moments but doesn't write or speak yet.</Notice>}
            <ul className="grid gap-2 sm:grid-cols-2">{STARTERS.map((s, i) => <li key={s} className="rise" style={{ "--i": i } as React.CSSProperties}><button type="button" onClick={() => ask(s)} className="h-full w-full rounded-card bg-sunken px-5 py-4 text-left font-medium transition-colors hover:bg-tint hover:text-on-tint">{s}</button></li>)}</ul>
            <p className="text-muted">Something on your mind about someone? <Link href="/reconnect" className="font-semibold text-primary">Talk it through privately</Link></p></div>
        ) : <div className="grid gap-5 py-3">{lines.map((l) => l.role === "USER" ? <p key={l.id} className="ml-auto max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-fill px-4.5 py-2.5 text-on-primary">{l.body}</p>
            : <article key={l.id} aria-label="April's reply" className="flex gap-3"><April size={30} className="mt-0.5 max-sm:hidden" /><div className="min-w-0 flex-1 text-[1.08rem]"><AprilText text={l.body} sources={l.sources} /><SourceList sources={l.sources} />{l.proposal && <ProposalCard p={l.proposal} />}{status?.voice && <Listen id={l.id} />}</div></article>)}
          {busy && <div className="flex gap-3" aria-live="off"><April size={30} state="thinking" /><div className="min-w-0 flex-1 text-[1.08rem]">{draft ? <AprilText text={draft.replace(/\s*\[S?\d*,?\s*S?\d*\]?$/, "")} /> : <p className="text-muted">Looking through what's been shared with you</p>}</div></div>}
          <div ref={end} /></div>}
      </div>
      <form className="mb-3 flex items-end gap-1 rounded-card bg-surface p-2 shadow-lift ring-1 ring-line lg:mb-6" onSubmit={(e) => { e.preventDefault(); void ask(text); }}>
        <Textarea ref={box} rows={1} aria-label="Ask April" placeholder={t("Ask April anything about your family")} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(text); } }} className="max-h-40 border-0 bg-transparent focus:ring-0" />
        {busy ? <IconButton label="Stop" icon={Square} onClick={() => abort.current?.abort()} className="bg-sunken text-text" /> : <IconButton label="Ask" icon={Send} type="submit" disabled={!text.trim()} className="bg-fill text-on-primary hover:bg-fill hover:text-on-primary" />}</form>
      {history && <HistoryDialog onClose={() => setHistory(false)} onOpen={open} onDeleted={(id) => { if (id === sid) fresh(); }} />}
    </div>
  );
}
function Listen({ id }: { id: string }) {
  const [busy, setBusy] = useState(false);
  return <Button size="sm" tone="quiet" icon={Volume2} busy={busy} className="-ml-3 mt-1 text-muted" onClick={async () => { setBusy(true); try { await playBlob(await api.audio("/api/v1/april/speak", { message_id: id })); } catch (e) { failed(e); } finally { setBusy(false); } }}>Listen</Button>;
}
function HistoryDialog({ onClose, onOpen, onDeleted }: { onClose: () => void; onOpen: (id: string) => void; onDeleted: (id: string) => void }) {
  const q = useQuery({ queryKey: ["april", "sessions"], queryFn: () => ok(api.GET("/api/v1/april/sessions")) });
  const remove = useAct((session_id: string) => ok(api.DELETE("/api/v1/april/sessions/{session_id}", { params: { path: { session_id } } })), { refresh: [["april", "sessions"]], onDone: (_, id) => onDeleted(id) });
  return <Dialog open onClose={onClose} title="Earlier conversations" description="Only you can see these."><Loaded query={q}>{(l) => l.length ? <ul className="grid gap-0.5">{l.map((s) => <li key={s.id} className="flex items-center"><button type="button" onClick={() => onOpen(s.id)} className="min-w-0 flex-1 rounded-control p-2.5 text-left hover:bg-sunken"><span className="block truncate font-semibold">{s.title}</span><span className="text-[0.95rem] text-muted">{s.mode === "VOICE" ? "Voice · " : s.mode === "RECONNECT" ? "Talking it through · " : ""}{ago(s.updated_at)}</span></button><IconButton label={`Delete ${s.title}`} icon={Trash2} onClick={() => remove.mutate(s.id)} /></li>)}</ul> : <p className="text-muted">Nothing yet. Ask April something first.</p>}</Loaded></Dialog>;
}
