"use client";
import type { Audience, PostType } from "@elora/shared-types";
import { fileProblem } from "@elora/validation";
import { ImagePlus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { api, ok, useAct, useFamilies, useMe, useTree } from "@/lib/data";
import { sentence } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { Avatar, Button, Dialog, Field, IconButton, Select, Textarea } from "./ui";

const NOONE: Audience = { family_ids: [], user_ids: [], only_me: false };
const TYPES: PostType[] = ["UPDATE", "ANNOUNCEMENT", "MILESTONE", "BIRTHDAY", "ANNIVERSARY"];
export function Composer() {
  const [open, setOpen] = useState(false), me = useMe().data, t = useT();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="card flex w-full items-center gap-3 p-3 text-left text-muted transition-colors hover:bg-sunken">
        {me && <Avatar id={me.id} name={me.display_name} url={me.avatar_url} />}<span className="flex-1 text-[1.1rem]">{t("Share something")}</span><ImagePlus className="mr-2 size-6 text-primary" aria-hidden />
      </button>
      <PostDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}
export function PostDialog({ open, onClose, storyId, initial = "" }: { open: boolean; onClose: () => void; storyId?: string; initial?: string }) {
  const families = useFamilies().data, tree = useTree().data, me = useMe().data, t = useT();
  const [body, setBody] = useState(initial), [type, setType] = useState<PostType>(storyId ? "STORY" : "UPDATE"), [files, setFiles] = useState<{ file: File; url: string }[]>([]);
  const [off, setOff] = useState<Set<string>>(new Set()), [mode, setMode] = useState<"families" | "people" | "me">("families"), [people, setPeople] = useState<Set<string>>(new Set()), [mentions, setMentions] = useState<Set<string>>(new Set());
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const relatives = useMemo(() => (tree?.nodes ?? []).filter((n) => n.user_id && n.user_id !== me?.id), [tree, me]);
  const chosen = (families ?? []).filter((f) => !off.has(f.id));
  const audience: Audience = mode === "me" ? { ...NOONE, only_me: true } : mode === "people" ? { ...NOONE, user_ids: [...people] } : { ...NOONE, family_ids: chosen.map((f) => f.id) };
  const nobody = mode === "people" ? !people.size : mode === "families" && !chosen.length;
  const flip = (s: Set<string>, id: string) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; };
  const post = useAct(async () => {
    const media = await Promise.all(files.map(({ file }) => api.upload({ data: file, type: file.type, name: file.name })));
    return ok(api.POST("/api/v1/posts", { body: { type, body: body.trim(), media_ids: media.map((m) => m.id), mention_ids: [...mentions], story_id: storyId ?? null, audience } }));
  }, { refresh: [["feed"]], done: "Shared", onDone: () => { setBody(""); setFiles([]); setType("UPDATE"); setMentions(new Set()); onClose(); } });
  const add = (list: FileList | null) => { for (const file of list ?? []) { const p = fileProblem(file.type, file.size); if (p) { toast.error(p); continue; } const url = URL.createObjectURL(file); urls.current.push(url); setFiles((f) => [...f, { file, url }].slice(0, 10)); } };
  const chip = (on: boolean) => `min-h-10 rounded-full px-4 font-medium transition-colors ${on ? "bg-tint text-on-tint" : "bg-sunken text-muted"}`;
  return (
    <Dialog open={open} onClose={onClose} title={storyId ? "Share this story" : t("Share something")} wide>
      <div className="grid gap-5">
        <Textarea aria-label="What's happening?" value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} rows={4} placeholder="What's happening?" className="border-0 bg-sunken text-[1.15rem]" autoFocus />
        {files.length > 0 && <ul className="flex flex-wrap gap-2">{files.map(({ file, url }, i) => <li key={url} className="relative size-24 overflow-hidden rounded-control bg-sunken">{file.type.startsWith("image/") ? <img src={url} alt={file.name} className="size-full object-cover" /> : <video src={url} className="size-full object-cover" />}<IconButton label={`Remove ${file.name}`} icon={X} onClick={() => setFiles(files.filter((_, j) => j !== i))} className="absolute right-1 top-1 size-7 bg-black/60 text-white hover:bg-black/80 hover:text-white" /></li>)}</ul>}
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control bg-tint px-4 font-semibold text-on-tint focus-within:outline-2 focus-within:outline-violet"><ImagePlus className="size-5" aria-hidden />Add photos or video<input type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ""; }} /></label>
          {!storyId && <Select aria-label="Kind of post" value={type} onChange={(e) => setType(e.target.value as PostType)} className="w-auto">{TYPES.map((x) => <option key={x} value={x}>{sentence(x)}</option>)}</Select>}
        </div>
        <fieldset className="grid gap-3"><legend className="mb-2 font-semibold">Who can see this</legend>
          <div className="flex flex-wrap gap-2">{([["families", "Families"], ["people", "Certain people"], ["me", "Only me"]] as const).map(([m, n]) => <button key={m} type="button" aria-pressed={mode === m} className={chip(mode === m)} onClick={() => setMode(m)}>{n}</button>)}</div>
          {mode === "families" && <div className="flex flex-wrap gap-x-6 gap-y-1">{families?.map((f) => <label key={f.id} className="flex min-h-10 cursor-pointer items-center gap-2.5"><input type="checkbox" className="size-5 accent-primary" checked={!off.has(f.id)} onChange={() => setOff(flip(off, f.id))} />{f.name}</label>)}{families?.length === 0 && <p className="text-muted">You're not in a family yet. You can post for yourself, or create a family first.</p>}</div>}
          {mode === "people" && <div className="flex max-h-52 flex-wrap gap-2 overflow-y-auto">{relatives.map((r) => <button key={r.id} type="button" aria-pressed={people.has(r.user_id!)} className={chip(people.has(r.user_id!))} onClick={() => setPeople(flip(people, r.user_id!))}>{r.name}</button>)}</div>}
        </fieldset>
        {mode !== "me" && relatives.length > 0 && <Field label="Mention someone">{(p) => <div className="flex flex-wrap items-center gap-2">{[...mentions].map((id) => <button type="button" key={id} className={chip(true)} onClick={() => setMentions(flip(mentions, id))} aria-label={`Remove ${relatives.find((r) => r.user_id === id)?.name}`}>{relatives.find((r) => r.user_id === id)?.name} ×</button>)}<Select {...p} value="" onChange={(e) => e.target.value && setMentions(flip(mentions, e.target.value))} className="w-auto"><option value="">Choose a relative</option>{relatives.filter((r) => !mentions.has(r.user_id!)).map((r) => <option key={r.id} value={r.user_id!}>{r.name}</option>)}</Select></div>}</Field>}
        <Button busy={post.isPending} disabled={(!body.trim() && !files.length && !storyId) || nobody} onClick={() => post.mutate()}>{t("Share")}</Button>
      </div>
    </Dialog>
  );
}
