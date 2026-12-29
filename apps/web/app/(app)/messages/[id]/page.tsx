"use client";
import type { Message, components } from "@elora/shared-types";
import { problem } from "@/lib/problem";
import { fileProblem } from "@elora/validation";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Drama, BarChart3, ChevronDown, ChevronLeft, Info, Mic, Paperclip, Phone, Send, Square, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AskTranslation } from "@/components/ask-translation";
import { CallSheet } from "@/components/call";
import { CheckIns } from "@/components/check-ins";
import { ChatDetails } from "@/components/chat-details";
import { Sparkle } from "@/components/marks";
import { Bubble } from "@/components/message";
import { ReportDialog } from "@/components/report";
import { ThemeButton } from "@/components/theme-button";
import { Avatar, Button, Dialog, Empty, Field, IconButton, Input, Loaded, LoadFailed, SkeletonList, Textarea } from "@/components/ui";
import { useRecorder } from "@/lib/audio";
import { cn } from "@/lib/cn";
import { api, failed, ok, useAct, useMe } from "@/lib/data";
import { clock, dayLabel, duration } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { sendLive, useLive } from "@/lib/live";
import { deliver, discard, queue, useOutbox } from "@/lib/outbox";

type MsgPage = components["schemas"]["MessagePage"];
export default function ChatPage() { return <Suspense><Keyed /></Suspense>; }
function Keyed() { const { id } = useParams<{ id: string }>(), seq = Number(useSearchParams().get("seq")) || null; return <Chat key={`${id}:${seq}`} id={id} focus={seq} />; }

function Chat({ id, focus }: { id: string; focus: number | null }) {
  const me = useMe().data!, qc = useQueryClient(), router = useRouter(), at = { params: { path: { conversation_id: id } } };
  const conv = useQuery({ queryKey: ["conversations", id], queryFn: () => ok(api.GET("/api/v1/conversations/{conversation_id}", at)) }), c = conv.data;
  const q = useInfiniteQuery({
    queryKey: ["messages", id, "thread", focus], initialPageParam: focus ? focus + 20 : 0, getNextPageParam: (p: MsgPage) => (p.has_more ? Math.min(...p.items.map((m) => m.seq)) : undefined),
    queryFn: ({ pageParam }): Promise<MsgPage> => ok(api.GET("/api/v1/conversations/{conversation_id}/messages", { params: { path: { conversation_id: id }, query: { before_seq: pageParam || undefined, limit: 40 } } })),
  });
  const list = useMemo(() => (q.data?.pages ?? []).flatMap((p) => p.items).sort((a, b) => a.seq - b.seq), [q.data]);
  const pending = useOutbox((s) => s.items).filter((p) => p.conversation_id === id && !list.some((m) => m.client_id === p.client_id));
  const last = list.at(-1)?.seq ?? 0, behind = !!focus && !!c && last < c.last_seq;
  const box = useRef<HTMLDivElement>(null), stuck = useRef(true), [away, setAway] = useState(false), [lit, setLit] = useState<number | null>(focus);
  const [details, setDetails] = useState(false), [calling, setCalling] = useState(false), [reply, setReply] = useState<Message | null>(null), [edit, setEdit] = useState<Message | null>(null), [report, setReport] = useState<string | null>(null);
  const landed = useCallback(() => Promise.all([qc.invalidateQueries({ queryKey: ["messages", id] }), qc.invalidateQueries({ queryKey: ["conversations"] })]), [qc, id]);

  const jump = useCallback((seq: number) => { const el = document.getElementById(`m${seq}`); if (!el) return router.replace(`/messages/${id}?seq=${seq}`); stuck.current = false; el.scrollIntoView({ block: "center" }); setLit(seq); }, [id, router]);
  useEffect(() => { if (lit === null) return; const t = setTimeout(() => setLit(null), 2200); return () => clearTimeout(t); }, [lit]);
  // Opening at one message: centre it once it is on the page.
  const centred = useRef(false);
  useLayoutEffect(() => { if (focus && !centred.current && list.length) { centred.current = true; stuck.current = false; document.getElementById(`m${focus}`)?.scrollIntoView({ block: "center" }); } }, [focus, list]);
  useLayoutEffect(() => { if (stuck.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, [last, pending.length]);
  // Older messages arrive above: hold the reader's place.
  const height = useRef(0), oldest = list[0]?.seq;
  useLayoutEffect(() => { const el = box.current; if (el && !stuck.current && height.current && centred.current !== null) el.scrollTop += el.scrollHeight - height.current; height.current = 0; }, [oldest]);
  const onScroll = () => { const el = box.current!; stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90 && !behind; setAway(!stuck.current); if (el.scrollTop < 240 && q.hasNextPage && !q.isFetchingNextPage) { height.current = el.scrollHeight; void q.fetchNextPage(); } };

  const read = useRef(0);
  useEffect(() => {
    const mark = () => { if (last > read.current && document.visibilityState === "visible" && document.hasFocus()) { read.current = last; ok(api.POST("/api/v1/conversations/{conversation_id}/read", { params: { path: { conversation_id: id }, query: { seq: last } } })).then(() => qc.invalidateQueries({ queryKey: ["conversations"] })).catch(() => { read.current = 0; }); } };
    mark(); window.addEventListener("focus", mark); return () => window.removeEventListener("focus", mark);
  }, [last, id, qc]);

  const typing = useLive((s) => s.typing[id]), [now, setNow] = useState(0);
  useEffect(() => { if (!typing) return; const a = setTimeout(() => setNow(Date.now()), 0), b = setTimeout(() => setNow(Date.now()), 4200); return () => { clearTimeout(a); clearTimeout(b); }; }, [typing]);
  const typers = Object.entries(typing ?? {}).filter(([, t]) => now > 0 && now - t < 4000).map(([u]) => c?.members.find((m) => m.user.id === u)?.user.name.split(" ")[0]).filter(Boolean);
  const other = c?.type === "DIRECT" ? c.members.find((m) => m.user.id !== me.id) : null;
  if (conv.error && !c) return <div className="p-6"><LoadFailed error={conv.error} retry={() => void conv.refetch()}><Link href="/messages" className="font-semibold underline">Back to messages</Link></LoadFailed></div>;
  return (
    <div className="flex h-dvh flex-col lg:h-[calc(100dvh-var(--top)-var(--dock))]">
      <header className="flex items-center gap-2 border-b border-line px-3 py-2 sm:px-5">
        <Link href="/messages" aria-label="Back to messages" className="-ml-1 grid size-11 place-items-center rounded-full text-muted hover:bg-sunken lg:hidden"><ChevronLeft aria-hidden /></Link>
        <button type="button" onClick={() => setDetails(true)} className="flex min-w-0 flex-1 items-center gap-3 rounded-control py-1 text-left">{other && <Avatar id={other.user.id} name={other.user.name} url={other.user.avatar_url} online={other.online} size={42} />}<span className="min-w-0"><span className="block truncate text-[1.12rem] font-semibold leading-tight">{c?.title}</span><span aria-live="polite" className="block truncate text-[0.93rem] leading-tight text-muted">{typers.length ? `${typers.join(", ")} ${typers.length > 1 ? "are" : "is"} typing` : other ? (other.online ? "Online" : other.user.relationship?.label ?? "") : c ? `${c.members.length} people` : ""}</span></span></button>
        {other && <Link href={`/messages/${id}/rehearse`} aria-label="Rehearse" title={`Rehearse a conversation with ${other.user.name.split(" ")[0]}`} className="flex h-11 shrink-0 items-center gap-2 rounded-control px-3 font-semibold text-primary hover:bg-tint"><Drama className="size-5" aria-hidden /><span className="max-sm:hidden">Rehearse</span></Link>}
        <IconButton label="Call" icon={Phone} onClick={() => setCalling(true)} disabled={!c} /><IconButton label="Chat details" icon={Info} onClick={() => setDetails(true)} disabled={!c} /><ThemeButton className="max-lg:hidden" />
      </header>
      {other?.user.person_id && <CheckIns person={other.user.person_id} />}
      <div ref={box} onScroll={onScroll} className="relative min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6" role="log" aria-label="Messages">
        <Loaded query={{ ...q, data: q.data }} loading={<SkeletonList n={6} />}>{() => <>
          {q.isFetchingNextPage && <p role="status" className="text-center text-muted">Loading earlier messages…</p>}
          {!list.length && !pending.length && <Empty title={`Say hello${other ? ` to ${other.user.name.split(" ")[0]}` : ""}`}>Messages are private to the people in this chat. April can't use them unless you say so.</Empty>}
          {list.map((m, i) => { const prev = list[i - 1], day = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString(); return <div key={m.id}>{day && <p className="mx-auto my-4 w-fit rounded-full bg-sunken px-3.5 py-0.5 text-[0.93rem] text-muted">{dayLabel(m.created_at)}</p>}
            <Bubble m={m} group={c?.type !== "DIRECT"} first={day || prev?.sender?.id !== m.sender?.id || prev?.kind !== m.kind} canPin={c?.type === "DIRECT" || c?.my_role === "ADMIN"} lit={lit === m.seq} onReply={(x) => { setEdit(null); setReply(x); }} onEdit={(x) => { setReply(null); setEdit(x); }} onReport={(x) => setReport(x.id)} onJump={jump} find={(x) => list.find((y) => y.id === x)} /></div>; })}
          {pending.map((p) => <div key={p.client_id} className="mt-1 grid justify-items-end"><div className={cn("max-w-[80%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-fill px-4 py-2.5 text-on-primary", !p.error && "opacity-70")}>{p.body || (p.voice ? "Voice message" : "Attachment")}</div>{p.waiting ? <p className="text-[0.95rem] text-muted">Waiting for a connection</p> : p.error ? <p role="alert" className="flex items-center text-[0.95rem] text-error">Not sent. {p.error}<Button size="sm" tone="quiet" className="text-error" onClick={() => deliver(p, landed)}>Try again</Button><Button size="sm" tone="quiet" onClick={() => discard(p.client_id)}>Discard</Button></p> : <p className="px-2 text-[0.85rem] text-muted">Sending… {clock(p.at)}</p>}</div>)}
        </>}</Loaded>
      </div>
      {(away || behind) && list.length > 0 && <button type="button" onClick={() => { if (behind) return router.replace(`/messages/${id}`); stuck.current = true; box.current!.scrollTo({ top: box.current!.scrollHeight, behavior: "smooth" }); }} className="absolute bottom-24 right-5 z-10 flex min-h-11 items-center gap-1.5 rounded-full bg-surface px-4 font-semibold shadow-lift ring-1 ring-line"><ChevronDown className="size-5" aria-hidden />Latest</button>}
      {c?.ask_translation && <AskTranslation />}
      {c && <Compose key={edit?.id ?? "new"} conversation={id} april={c.type !== "DIRECT" && c.april_enabled} reply={reply} edit={edit} clear={() => { setReply(null); setEdit(null); }} landed={landed} onSent={() => { stuck.current = true; if (behind) router.replace(`/messages/${id}`); }} />}
      {c && <ChatDetails c={c} open={details} onClose={() => setDetails(false)} onJump={jump} />}
      {c && <CallSheet open={calling} onClose={() => setCalling(false)} conversationId={id} title={c.title} user={other ? { id: other.user.id, name: other.user.name, person_id: other.user.person_id } : undefined} />}
      <ReportDialog target={report ? { target_type: "MESSAGE", target_id: report } : null} onClose={() => setReport(null)} />
    </div>
  );
}

function Compose({ conversation, april, reply, edit, clear, landed, onSent }: { conversation: string; april: boolean; reply: Message | null; edit: Message | null; clear: () => void; landed: () => Promise<unknown>; onSent: () => void }) {
  const t = useT(), key = `draft:${conversation}`, input = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(() => edit?.body ?? (typeof window === "undefined" ? "" : sessionStorage.getItem(key) ?? "")), [files, setFiles] = useState<File[]>([]), [busy, setBusy] = useState(false), [poll, setPoll] = useState(false);
  const rec = useRecorder(300), told = useRef(0);
  useEffect(() => { if (edit || reply) input.current?.focus(); }, [edit, reply]);
  const write = (v: string) => { setText(v); if (!edit) sessionStorage.setItem(key, v); if (Date.now() - told.current > 2500 && v) { told.current = Date.now(); sendLive({ type: "typing", conversation_id: conversation }); } };
  const save = useAct(() => ok(api.PATCH("/api/v1/messages/{message_id}", { params: { path: { message_id: edit!.id } }, body: { body: text.trim() } })), { refresh: [["messages", conversation], ["conversations"]], onDone: clear });
  const post = async (body: string, media: File[], voice = false) => {
    setBusy(true);
    try { const up = await Promise.all(media.map((f) => api.upload({ data: f, type: f.type, name: f.name }))); onSent(); void queue({ conversation_id: conversation, body, media_ids: up.map((u) => u.id), voice, reply_to_id: reply?.id ?? null }, landed); write(""); setFiles([]); clear(); return true; }
    catch (e) { failed(e); return false; } finally { setBusy(false); }
  };
  const go = () => { if (edit) { if (text.trim()) save.mutate(); } else if ((text.trim() || files.length) && !busy) void post(text.trim(), files); };
  return (
    <div className="border-t border-line px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-5">
      {(reply || edit) && <div className="mb-1.5 flex items-center gap-3 rounded-control bg-sunken py-1 pl-4"><p className="min-w-0 flex-1 truncate"><span className="font-semibold">{edit ? "Editing" : `Replying to ${reply!.sender?.name ?? "April"}`}</span> <span className="text-muted">{(edit ?? reply)!.body}</span></p><IconButton label="Cancel" icon={X} onClick={clear} /></div>}
      {files.length > 0 && <ul className="mb-2 flex flex-wrap gap-2">{files.map((f, i) => <li key={i} className="flex max-w-52 items-center gap-1 rounded-full bg-tint pl-4 text-on-tint"><span className="truncate">{f.name}</span><IconButton label={`Remove ${f.name}`} icon={X} className="size-9" onClick={() => setFiles(files.filter((_, j) => j !== i))} /></li>)}</ul>}
      {rec.state === "recording" ? <div className="flex items-center gap-3 rounded-card bg-sunken p-1.5"><IconButton label="Discard recording" icon={Trash2} onClick={() => rec.stop(false)} /><span className="size-3 rounded-full bg-error" style={{ transform: `scale(${1 + rec.level})` }} aria-hidden /><span role="timer" className="flex-1 tabular-nums">{duration(rec.seconds)}</span><IconButton label="Send voice message" icon={Send} className="bg-fill text-on-primary hover:bg-fill hover:text-on-primary" onClick={async () => { const b = await rec.stop(); if (b) await post("", [new File([b], "Voice message", { type: b.type })], true); }} /></div>
        : <form className="flex items-end gap-1 rounded-card bg-sunken p-1.5" onSubmit={(e) => { e.preventDefault(); go(); }}>
          {!edit && <><label className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-muted hover:text-text focus-within:outline-2 focus-within:outline-primary"><Paperclip className="size-[1.35rem]" aria-hidden /><span className="sr-only">Attach files</span><input type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,audio/mpeg,audio/mp4,audio/ogg,audio/webm,audio/wav,application/pdf" className="sr-only" onChange={(e) => { for (const f of e.target.files ?? []) { const p = fileProblem(f.type, f.size); if (p) problem(p); else setFiles((x) => [...x, f].slice(0, 10)); } e.target.value = ""; }} /></label>
            <IconButton label="Make a poll" icon={BarChart3} className="max-sm:hidden" onClick={() => setPoll(true)} />
            {april && <button type="button" aria-label="Ask April" title="Ask April" onClick={() => { if (!/@april/i.test(text)) write(`@April ${text}`); input.current?.focus(); }} className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-tint"><Sparkle size={24} /></button>}</>}
          <Textarea ref={input} rows={1} aria-label={t("Write a message")} placeholder={t("Write a message")} value={text} maxLength={5000} onChange={(e) => write(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) { e.preventDefault(); go(); } if (e.key === "Escape") clear(); }} className="max-h-40 min-w-0 border-0 bg-transparent px-2 focus:ring-0" />
          {text.trim() || files.length || edit ? <IconButton label={edit ? "Save" : "Send"} icon={Send} type="submit" disabled={busy || save.isPending} className="bg-fill text-on-primary hover:bg-fill hover:text-on-primary" /> : <IconButton label="Record a voice message" icon={busy ? Square : Mic} disabled={busy} onClick={() => void rec.start()} />}
        </form>}
      <PollDialog open={poll} onClose={() => setPoll(false)} conversation={conversation} />
    </div>
  );
}
function PollDialog({ open, onClose, conversation }: { open: boolean; onClose: () => void; conversation: string }) {
  const [question, setQ] = useState(""), [options, setO] = useState(["", ""]), real = options.map((o) => o.trim()).filter(Boolean);
  const send = useAct(() => ok(api.POST("/api/v1/conversations/{conversation_id}/messages", { params: { path: { conversation_id: conversation } }, body: { client_id: crypto.randomUUID(), body: question.trim(), voice: false, media_ids: [], poll: { question: question.trim(), options: real } } })), { refresh: [["messages", conversation], ["conversations"]], onDone: () => { setQ(""); setO(["", ""]); onClose(); } });
  return <Dialog open={open} onClose={onClose} title="Make a poll"><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}><Field label="Question">{(p) => <Input {...p} value={question} maxLength={200} onChange={(e) => setQ(e.target.value)} placeholder="Lunch on Saturday or Sunday?" />}</Field>{options.map((o, i) => <Input key={i} aria-label={`Option ${i + 1}`} placeholder={`Option ${i + 1}`} value={o} maxLength={80} onChange={(e) => setO(options.map((x, j) => (j === i ? e.target.value : x)))} />)}{options.length < 6 && <Button tone="quiet" onClick={() => setO([...options, ""])}>Add an option</Button>}<Button type="submit" busy={send.isPending} disabled={!question.trim() || real.length < 2}>Send poll</Button></form></Dialog>;
}
