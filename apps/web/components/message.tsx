"use client";
import type { Emoji, Message } from "@elora/shared-types";
import { useState } from "react";
import { Check, CheckCheck, Copy, CornerUpLeft, Ellipsis, Flag, Languages, Pencil, Phone, PhoneMissed, Pin, Trash2 } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { api, ok, useAct } from "@/lib/data";
import { clock, languageName } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { Sparkle } from "./marks";
import { Gallery } from "./media";
import { ReactionPicker } from "./reactions";
import { RehearsalRequest } from "./rehearsal-request";
import { SourceList } from "./sources";
import type { Source } from "@elora/shared-types";
import { Avatar, IconButton, Menu } from "./ui";
interface Props { m: Message; group: boolean; first: boolean; canPin: boolean; lit: boolean; onReply: (m: Message) => void; onEdit: (m: Message) => void; onReport: (m: Message) => void; onJump: (seq: number) => void; find: (id: string) => Message | undefined }
export function Bubble({ m, group, first, canPin, lit, onReply, onEdit, onReport, onJump, find }: Props) {
  const at = { params: { path: { message_id: m.id } } }, refresh = [["messages", m.conversation_id], ["conversations"]], april = m.kind === "APRIL";
  const react = useAct((emoji: Emoji | null) => ok(api.PUT("/api/v1/messages/{message_id}/reaction", { ...at, body: { emoji } })), { refresh });
  const pin = useAct((pinned: boolean) => ok(api.PUT("/api/v1/messages/{message_id}/pinned", { params: { ...at.params, query: { pinned } } })), { refresh });
  const remove = useAct(() => ok(api.DELETE("/api/v1/messages/{message_id}", at)), { refresh });
  const translate = useAct(() => ok(api.POST("/api/v1/messages/{message_id}/translate", at)), { refresh });
  const vote = useAct((option: number) => ok(api.PUT("/api/v1/messages/{message_id}/vote", { ...at, body: { option } })), { refresh });
  const t = useT(), [original, setOriginal] = useState(false), said = original ? null : m.translation, words = said?.text ?? m.body;
  if (m.kind === "SYSTEM") return <p className="mx-auto my-2 w-fit max-w-[85%] text-center text-[0.95rem] text-muted">{m.body}</p>;
  if (m.kind === "CALL") { const missed = (m.data as { status?: string }).status !== "ENDED", Icon = missed ? PhoneMissed : Phone; return <Link href={`/calls/${(m.data as { call_id: string }).call_id}`} className="mx-auto my-2 flex w-fit items-center gap-2.5 rounded-full bg-sunken px-4 py-2 text-[0.98rem] hover:bg-tint"><Icon className={cn("size-4", missed ? "text-error" : "text-primary")} aria-hidden />{m.body}<time className="text-muted">{clock(m.created_at)}</time></Link>; }
  if (m.kind === "REHEARSAL" && !m.deleted) return <RehearsalRequest m={m} onDelete={() => remove.mutate()} />;
  const photo = m.media.some((x) => x.kind === "IMAGE" || x.kind === "VIDEO"), total = m.poll?.votes.reduce((a, b) => a + b, 0) ?? 0;
  return (
    <div id={`m${m.seq}`} className={cn("group flex items-end gap-2 rounded-2xl transition-colors duration-700", m.mine && "flex-row-reverse", first ? "mt-3" : "mt-0.5", lit && "bg-turmeric/25")}>
      {!m.mine && (group || april) && <span className="w-9 shrink-0 self-start">{first && (april ? <span className="grid size-9 place-items-center rounded-full bg-tint"><Sparkle size={24} /></span> : m.sender && <Avatar id={m.sender.id} name={m.sender.name} url={m.sender.avatar_url} size={36} />)}</span>}
      <div className={cn("grid max-w-[min(80%,34rem)]", m.mine ? "justify-items-end" : "justify-items-start")}>
        {first && !m.mine && (group || april) && <p className="mb-0.5 px-3 text-[0.93rem] font-semibold text-muted">{april ? "April" : m.sender?.name}</p>}
        <div className={cn("min-w-0 max-w-full rounded-2xl px-4 py-2.5", m.mine ? "rounded-br-md bg-fill text-on-primary" : april ? "rounded-bl-md bg-tint text-on-tint" : "rounded-bl-md bg-sunken", photo && "p-1.5", m.deleted && "bg-transparent text-muted ring-1 ring-line")}>
          {m.reply_to && <button type="button" onClick={() => { const r = find(m.reply_to!.id); if (r) onJump(r.seq); }} className="mb-1.5 block w-full rounded-xl border-l-3 border-current bg-black/8 px-3 py-1.5 text-left text-[0.95rem] dark:bg-white/10"><span className="block font-semibold">{m.reply_to.sender_name}</span><span className="line-clamp-2 opacity-85">{m.reply_to.body}</span></button>}
          {m.deleted ? <p className="italic">Message deleted</p> : <>
            {said?.audio?.url ? <audio src={said.audio.url} controls preload="metadata" aria-label={t(said.copied_voice ? "AI copy of their voice" : "AI voice")} className="w-full min-w-60" /> : m.media.length > 0 && <Gallery media={m.media} className={photo ? "min-w-52" : "min-w-60"} />}
            {m.poll ? <div className="grid min-w-60 gap-2"><p className="font-semibold">{m.poll.question}</p>{m.poll.options.map((o, i) => { const n = m.poll!.votes[i] ?? 0, on = m.poll!.my_vote === i; return <button key={i} type="button" aria-pressed={on} onClick={() => vote.mutate(i)} className="relative flex min-h-10 items-center gap-2 overflow-hidden rounded-xl bg-black/8 px-3 text-left dark:bg-white/10"><span aria-hidden className="absolute inset-y-0 left-0 bg-current opacity-20 transition-[width] duration-300" style={{ width: `${total ? (n / total) * 100 : 0}%` }} /><span className="relative flex-1">{o}</span>{on && <Check className="relative size-4" aria-label="Your vote" />}<span className="relative tabular-nums">{n}</span></button>; })}</div>
              : words ? <p lang={said?.language} className={cn("whitespace-pre-wrap break-words", photo && "px-2.5 pb-1 pt-2", said?.audio && "mt-1.5")}>{words}</p> : original && m.translation?.transcript && <p lang={m.translation.source_language} className="mt-1.5 whitespace-pre-wrap break-words">{m.translation.transcript}</p>}
            {m.translation && <p className={cn("mt-1 flex flex-wrap items-center gap-x-1.5 text-[0.88rem] text-muted", photo && "px-2.5 pb-1")}>{said ? <><span>{t("Translated from")} {languageName(m.translation.source_language)}</span>{said.audio && <span>· {t(said.copied_voice ? "AI copy of their voice" : "AI voice")}</span>}</> : null}<button type="button" onClick={() => setOriginal(!original)} className="py-1 font-semibold text-primary hover:underline">{t(original ? "Show translation" : "Show original")}</button></p>}
            {translate.isPending && <p role="status" className="mt-1 text-[0.88rem] text-muted">{t("Translating")}…</p>}
            {april && <SourceList sources={((m.data as { sources?: Source[] }).sources ?? [])} />}</>}
        </div>
        {m.reactions.length > 0 && <div className="-mt-2 flex gap-1 px-2">{m.reactions.map((r) => <button key={r.emoji} type="button" aria-label={`${r.emoji} ${r.count}`} onClick={() => react.mutate(m.my_reaction === r.emoji ? null : (r.emoji as Emoji))} className={cn("rounded-full px-2 text-[0.95rem] shadow-lift ring-1", m.my_reaction === r.emoji ? "bg-tint ring-turmeric" : "bg-surface ring-line")}>{r.emoji}{r.count > 1 && ` ${r.count}`}</button>)}</div>}
        <p className="flex items-center gap-1 px-2 text-[0.85rem] text-muted">{m.pinned && <Pin className="size-3.5" aria-label="Pinned" />}{m.edited && "Edited · "}<time dateTime={m.created_at}>{clock(m.created_at)}</time>{m.status && (m.status === "sent" ? <Check className="size-4" aria-label="Sent" /> : <CheckCheck className={cn("size-4", m.status === "read" && "text-primary")} aria-label={m.status === "read" ? "Read" : "Delivered"} />)}</p>
      </div>
      {!m.deleted && <div className="flex self-center opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 max-lg:opacity-60"><span className="max-lg:hidden"><ReactionPicker mine={m.my_reaction} onPick={(e) => react.mutate(e)} /></span>
        <Menu trigger={<IconButton label="Message options" icon={Ellipsis} className="size-9" />} items={[{ label: "Reply", icon: CornerUpLeft, onSelect: () => onReply(m) }, { label: m.my_reaction === "❤️" ? "Take back ❤️" : "Send ❤️", onSelect: () => react.mutate(m.my_reaction === "❤️" ? null : "❤️") }, !!words && { label: "Copy", icon: Copy, onSelect: () => void navigator.clipboard.writeText(words) }, !m.mine && !m.translation && (m.kind === "VOICE" || (["TEXT", "MEDIA"].includes(m.kind) && !!m.body)) && { label: t("Translate"), icon: Languages, onSelect: () => { if (!translate.isPending) translate.mutate(undefined); } }, canPin && { label: m.pinned ? "Unpin" : "Pin", icon: Pin, onSelect: () => pin.mutate(!m.pinned) }, m.mine && m.kind === "TEXT" && { label: "Edit", icon: Pencil, onSelect: () => onEdit(m) }, m.mine && { label: "Delete for everyone", icon: Trash2, danger: true, onSelect: () => remove.mutate() }, !m.mine && !april && { label: "Report", icon: Flag, onSelect: () => onReport(m) }]} /></div>}
    </div>
  );
}
