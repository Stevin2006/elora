"use client";
import type { Audience, PostType } from "@elora/shared-types";
import { fileProblem } from "@elora/validation";
import { CalendarDays, Image as ImageIcon, ImagePlus, Mic, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, ok, useAct, useFamilies, useMe, useTree } from "@/lib/data";
import { sentence } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { problem } from "@/lib/problem";
import { AddEvent } from "./add-event";
import { PostMentions } from "./post-mentions";
import { Recorder } from "./recorder";
import { Avatar, Button, Dialog, IconButton, Select, Textarea } from "./ui";

const NOONE: Audience = { family_ids: [], user_ids: [], only_me: false, hide_branches: [] };
const TYPES: PostType[] = ["UPDATE", "ANNOUNCEMENT", "MILESTONE", "BIRTHDAY", "ANNIVERSARY"];
const PICTURES = "image/jpeg,image/png,image/webp", FILMS = "video/mp4,video/webm,video/quicktime";

/** What has been picked for a post but not shared yet. */
function useDraft() {
  const [files, setFiles] = useState<{ file: File; url: string }[]>([]), [voice, setVoice] = useState<Blob | null>(null), [speaking, setSpeaking] = useState(false);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const add = (list: FileList | null) => { let n = 0; for (const file of list ?? []) { const p = fileProblem(file.type, file.size); if (p) { problem(p); continue; } const url = URL.createObjectURL(file); urls.current.push(url); n++; setFiles((f) => [...f, { file, url }].slice(0, 10)); } return n > 0; };
  return { files, voice, speaking, add, setVoice, setSpeaking, remove: (i: number) => setFiles((f) => f.filter((_, j) => j !== i)), clear: () => { setFiles([]); setVoice(null); setSpeaking(false); } };
}
type Draft = ReturnType<typeof useDraft>;

export function Composer() {
  const [open, setOpen] = useState(false), [planning, setPlanning] = useState(false), me = useMe().data, t = useT(), draft = useDraft();
  const act = "grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-primary transition-colors hover:bg-tint focus-within:outline-2 focus-within:outline-primary";
  const pick = (accept: string) => <input type="file" multiple accept={accept} className="sr-only" onChange={(e) => { if (draft.add(e.target.files)) setOpen(true); e.target.value = ""; }} />;
  return (
    <section aria-label="New post" className="flex items-center gap-1 rounded-card bg-sunken p-1.5">
      <button type="button" onClick={() => setOpen(true)} className="flex min-w-0 flex-1 items-center gap-3 rounded-control text-left text-muted">{me && <Avatar id={me.id} name={me.display_name} url={me.avatar_url} size={40} />}<span className="truncate text-[1.08rem]">{t("Share something")}</span></button>
      <label className={act} title="Photo or video"><ImageIcon className="size-[1.35rem]" aria-hidden /><span className="sr-only">Photo or video</span>{pick(`${PICTURES},${FILMS}`)}</label>
      <button type="button" className={act} aria-label="Voice" title="Voice" onClick={() => { draft.setSpeaking(true); setOpen(true); }}><Mic className="size-[1.35rem]" aria-hidden /></button>
      <button type="button" className={act} aria-label="Event" title="Event" onClick={() => setPlanning(true)}><CalendarDays className="size-[1.35rem]" aria-hidden /></button>
      <PostDialog open={open} onClose={() => setOpen(false)} picked={draft} /><AddEvent open={planning} onClose={() => setPlanning(false)} />
    </section>
  );
}
export function PostDialog({ open, onClose, storyId, initial = "", picked }: { open: boolean; onClose: () => void; storyId?: string; initial?: string; picked?: Draft }) {
  const families = useFamilies().data, tree = useTree().data, me = useMe().data, t = useT(), own = useDraft(), { files, voice, speaking, add, setVoice, setSpeaking, remove, clear } = picked ?? own;
  const [body, setBody] = useState(initial), [type, setType] = useState<PostType>(storyId ? "STORY" : "UPDATE");
  const [off, setOff] = useState<Set<string>>(new Set()), [mode, setMode] = useState<"families" | "people" | "me">("families"), [people, setPeople] = useState<Set<string>>(new Set()), [mentions, setMentions] = useState<string[]>([]);
  const [hidden, setHidden] = useState<Audience["hide_branches"]>([]);
  const relatives = useMemo(() => (tree?.nodes ?? []).filter((n) => n.user_id && n.user_id !== me?.id), [tree, me]);
  const chosen = (families ?? []).filter((f) => !off.has(f.id));
  const audience: Audience = mode === "me" ? { ...NOONE, only_me: true } : mode === "people" ? { ...NOONE, user_ids: [...people] } : { ...NOONE, family_ids: chosen.map((f) => f.id), hide_branches: storyId ? [] : hidden };
  const nobody = mode === "people" ? !people.size : mode === "families" && !chosen.length;
  const flip = (s: Set<string>, id: string) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; };
  const post = useAct(async () => {
    const media = await Promise.all(files.map(({ file }) => api.upload({ data: file, type: file.type, name: file.name })));
    if (voice) media.push(await api.upload({ data: voice, type: voice.type, name: "Voice message" }));
    return ok(api.POST("/api/v1/posts", { body: { type, body: body.trim(), media_ids: media.map((m) => m.id), mention_ids: mode === "me" ? [] : mentions, story_id: storyId ?? null, audience } }));
  }, { refresh: [["feed"]], done: "Shared", onDone: () => { setBody(""); clear(); setType("UPDATE"); setMentions([]); onClose(); } });
  const chip = (on: boolean) => `min-h-10 rounded-control px-4 font-medium transition-colors ${on ? "bg-tint text-on-tint" : "bg-sunken text-muted"}`;
  return (
    <Dialog open={open} onClose={onClose} title={storyId ? "Share this story" : t("Share something")} wide>
      <div className="grid gap-5">
        <Textarea aria-label="What's happening?" value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} rows={4} placeholder="What's happening?" className="border-0 bg-sunken text-[1.15rem]" autoFocus />
        {files.length > 0 && <ul className="flex flex-wrap gap-2">{files.map(({ file, url }, i) => <li key={url} className="relative size-24 overflow-hidden rounded-control bg-sunken">{file.type.startsWith("image/") ? <img src={url} alt={file.name} className="size-full object-cover" /> : <video src={url} className="size-full object-cover" />}<IconButton label={`Remove ${file.name}`} icon={X} onClick={() => remove(i)} className="absolute right-1 top-1 size-7 bg-black/60 text-white hover:bg-black/80 hover:text-white" /></li>)}</ul>}
        {speaking && <Recorder value={voice} onChange={setVoice} max={300} disabled={post.isPending} />}
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control bg-tint px-4 font-semibold text-on-tint focus-within:outline-2 focus-within:outline-primary"><ImagePlus className="size-5" aria-hidden />Add photos or video<input type="file" multiple accept={`${PICTURES},${FILMS}`} className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ""; }} /></label>
          {!storyId && !speaking && <Button tone="soft" icon={Mic} onClick={() => setSpeaking(true)}>Add your voice</Button>}
          {!storyId && <Select aria-label="Kind of post" value={type} onChange={(e) => setType(e.target.value as PostType)} className="w-auto">{TYPES.map((x) => <option key={x} value={x}>{sentence(x)}</option>)}</Select>}
        </div>
        <fieldset className="grid gap-3"><legend className="mb-2 font-semibold">Who can see this</legend>
          <div className="flex flex-wrap gap-2">{([["families", "Families"], ["people", "Certain people"], ["me", "Only me"]] as const).map(([m, n]) => <button key={m} type="button" aria-pressed={mode === m} className={chip(mode === m)} onClick={() => setMode(m)}>{n}</button>)}</div>
          {mode === "families" && <div className="flex flex-wrap gap-x-6 gap-y-1">{families?.map((f) => <label key={f.id} className="flex min-h-10 cursor-pointer items-center gap-2.5"><input type="checkbox" className="size-5 accent-primary" checked={!off.has(f.id)} onChange={() => setOff(flip(off, f.id))} />{f.name}</label>)}{families?.length === 0 && <p className="text-muted">You're not in a family yet. You can post for yourself, or create a family first.</p>}</div>}
          {mode === "people" && <div className="flex max-h-52 flex-wrap gap-2 overflow-y-auto">{relatives.map((r) => <button key={r.id} type="button" aria-pressed={people.has(r.user_id!)} className={chip(people.has(r.user_id!))} onClick={() => setPeople(flip(people, r.user_id!))}>{r.name}</button>)}</div>}
          {mode === "families" && !storyId && <fieldset>
            <legend className="font-semibold">{t("Hide from branches")}</legend>
            <div className="flex flex-wrap gap-x-6">{([["MATERNAL", "Mother’s side"], ["PATERNAL", "Father’s side"]] as const).map(([side, label]) =>
              <label key={side} className="flex min-h-10 cursor-pointer items-center gap-2">
                <input type="checkbox" className="size-5 accent-primary" checked={hidden.includes(side)}
                  onChange={(e) => setHidden(e.target.checked ? [...hidden, side] : hidden.filter((v) => v !== side))} />{t(label)}
              </label>)}</div>
            {!!hidden.length && <p className="text-muted">Only current members of the selected families outside the hidden branches can see this. People without a known branch are included.</p>}
          </fieldset>}
        </fieldset>
        {mode !== "me" && <PostMentions value={mentions} onChange={setMentions} />}
        <Button busy={post.isPending} disabled={(!body.trim() && !files.length && !voice && !storyId) || nobody} onClick={() => post.mutate()}>{t("Share")}</Button>
      </div>
    </Dialog>
  );
}
