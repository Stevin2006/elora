"use client";
import type { Language, StoryCategory } from "@elora/shared-types";
import { problem } from "@/lib/problem";
import { fileProblem } from "@elora/validation";
import { useQuery } from "@tanstack/react-query";
import { Camera, ImagePlus, Shuffle, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Recorder } from "@/components/recorder";
import { Button, Field, Input, Page, Select, Tabs, Textarea, Toggle } from "@/components/ui";
import { api, ok, useAct, useAprilStatus, useFamilies, useMe, useTree } from "@/lib/data";
import { LANGUAGES, sentence } from "@/lib/format";
import { useT } from "@/lib/i18n";
const CATEGORIES: StoryCategory[] = ["CHILDHOOD", "FAMILY_HISTORY", "CULTURAL_TRADITION", "LIFE_LESSON", "HISTORICAL_EVENT", "PERSONAL_EXPERIENCE", "FAMILY_RECIPE", "FOLKLORE"];
const pick = "inline-flex min-h-11 w-fit cursor-pointer items-center gap-2 rounded-control bg-sunken px-4 font-semibold focus-within:outline-2 focus-within:outline-primary";
export default function NewStory() {
  const router = useRouter(), t = useT(), me = useMe().data!, families = useFamilies().data ?? [], voice = useAprilStatus().data?.voice;
  const [mode, setMode] = useState<"record" | "write" | "paper">("record"), [audio, setAudio] = useState<Blob | null>(null), [photos, setPhotos] = useState<File[]>([]), [ask, setAsk] = useState(0), [mine, setMine] = useState(false), [tags, setTags] = useState<string[]>([]);
  const [f, setF] = useState({ title: "", category: "CHILDHOOD" as StoryCategory, language: me.preferred_language as Language, family_id: "", narrator: "", text: "", era: "" });
  const tree = useTree(f.family_id || families[0]?.id).data;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const questions = useQuery({ queryKey: ["questions", f.language], queryFn: () => ok(api.GET("/api/v1/stories/questions", { params: { query: { language: f.language } } })) }).data ?? [];
  const save = useAct(async () => {
    const [rec, ...pics] = await Promise.all([mode === "record" && audio ? api.upload({ data: audio, type: audio.type, name: "Story recording" }) : null, ...photos.map((p) => api.upload({ data: p, type: p.type, name: p.name }))]);
    return ok(api.POST("/api/v1/stories", { body: { family_id: f.family_id || families[0]!.id, title: f.title.trim(), category: f.category, language: f.language, text: mode === "write" ? f.text : "", from_paper: mode === "paper", audio_media_id: rec?.id ?? null, photo_ids: pics.map((p) => p!.id), narrator_person_id: f.narrator || me.person_id, tag_person_ids: tags, era_year: f.era ? +f.era : null, visibility: mine ? "PRIVATE" : "FAMILY" } }));
  }, { refresh: [["stories"]], done: "Story saved", onDone: (s) => router.replace(`/heritage/${s.id}`) });
  const pages = (label: string, Icon: typeof Camera) => <div className="flex flex-wrap items-center gap-3"><label className={pick}><Icon className="size-5" aria-hidden />{t(label)}<input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => setPhotos([...photos, ...(e.target.files ?? [])].filter((x) => !fileProblem(x.type, x.size)).slice(0, 10))} /></label>{photos.length > 0 && <span className="text-muted">{photos.length} chosen <Button size="sm" tone="quiet" onClick={() => setPhotos([])}>Clear</Button></span>}</div>;
  return (
    <Page title="Add a story" back="/heritage">
      <form className="grid grid-cols-[minmax(0,1fr)] gap-6" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {me.demo_until && mode !== "write" && <Button tone="soft" onClick={() => { setMode("write"); setF({ ...f, category: "PERSONAL_EXPERIENCE" }); }}>{t("Write a custom moment")}</Button>}
        {(!me.demo_until || mode !== "write") && questions.length > 0 && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-card bg-tint px-6 py-5 text-on-tint"><p className="display min-w-52 flex-1 text-[1.35rem]" lang={f.language} aria-live="polite">{questions[ask % questions.length]}</p><Button tone="quiet" size="sm" icon={Shuffle} className="text-on-tint" onClick={() => setAsk(ask + 1)}>Another question</Button></div>}
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Who is telling it?">{(p) => <Select {...p} value={f.narrator || me.person_id || ""} onChange={set("narrator")}>{tree?.nodes.map((n) => <option key={n.id} value={n.id}>{n.id === me.person_id ? "Me" : n.name}</option>)}</Select>}</Field><Field label="Language spoken">{(p) => <Select {...p} value={f.language} onChange={set("language")}>{LANGUAGES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</Select>}</Field></div>
        <div className="grid gap-3"><Tabs label="How to add it" value={mode} onChange={setMode} options={[["record", "Record"], ["write", "Write"], ["paper", "From paper"]]} />
          {mode === "record" ? <><Recorder value={audio} onChange={setAudio} disabled={save.isPending} />{!audio && <label className={pick}><Upload className="size-5" aria-hidden />Use an existing recording<input type="file" accept="audio/*" className="sr-only" onChange={(e) => { const x = e.target.files?.[0]; if (!x) return; const p = fileProblem(x.type, x.size); if (p) problem(p); else setAudio(x); }} /></label>}<p className="text-muted">{voice ? "We'll write it down automatically. You can correct it afterwards, and the recording never changes." : "This server can't turn speech into text yet, so the recording is kept as it is. You can type the words in later."}</p></>
            : mode === "paper" ? <>{pages("Choose photos of the pages", Camera)}<p className="text-muted">{voice ? "A recipe card, a letter, a diary: choose the pages in order, and we'll type out the words. You can correct them afterwards, and the photos stay with the story." : "This server can't read handwriting yet, so the photos are kept as they are. You can type the words in later."}</p></>
            : <Textarea aria-label="The story" value={f.text} onChange={set("text")} maxLength={50000} rows={9} placeholder="Write it the way they tell it" />}</div>
        <Field label="Title">{(p) => <Input {...p} value={f.title} onChange={set("title")} maxLength={160} placeholder="The night the well overflowed" />}</Field>
        <div className="grid gap-4 sm:grid-cols-3"><Field label="Kind of story">{(p) => <Select {...p} value={f.category} onChange={set("category")}>{CATEGORIES.map((c) => <option key={c} value={c}>{sentence(c)}</option>)}</Select>}</Field><Field label="Around which year">{(p) => <Input {...p} type="number" min={1800} max={2100} value={f.era} onChange={set("era")} placeholder="1968" />}</Field><Field label="Family">{(p) => <Select {...p} value={f.family_id || families[0]?.id} onChange={(e) => { setF({ ...f, family_id: e.target.value, narrator: "" }); setTags([]); }}>{families.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}</Field></div>
        <Field label="Who else is in it?">{(p) => <div className="flex flex-wrap gap-2">{tags.map((id) => <button key={id} type="button" className="min-h-10 rounded-control bg-tint px-4 font-medium text-on-tint" aria-label={`Remove ${tree?.nodes.find((n) => n.id === id)?.name}`} onClick={() => setTags(tags.filter((x) => x !== id))}>{tree?.nodes.find((n) => n.id === id)?.name} ×</button>)}<Select {...p} value="" className="w-auto" onChange={(e) => e.target.value && setTags([...tags, e.target.value])}><option value="">Add a relative</option>{tree?.nodes.filter((n) => !tags.includes(n.id)).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</Select></div>}</Field>
        {mode !== "paper" && pages("Add photos", ImagePlus)}
        <Toggle label="Keep it to myself for now" hint="You can share it with the family later." checked={mine} onChange={setMine} />
        <Button type="submit" busy={save.isPending} disabled={!families.length || !(mode === "record" ? audio : mode === "paper" ? photos.length : f.text.trim())}>Save story</Button>
        {!families.length && <p className="text-muted">Stories belong to a family. Create or join one first.</p>}
      </form>
    </Page>
  );
}
