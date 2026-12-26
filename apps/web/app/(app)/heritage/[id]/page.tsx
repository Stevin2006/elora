"use client";
import { ApiFailure } from "@elora/api-client";
import type { Language } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { AudioLines, Bookmark, Ellipsis, Eye, EyeOff, Pencil, Share2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PostDialog } from "@/components/composer";
import { Gallery } from "@/components/media";
import { Confirm } from "@/components/post";
import { Avatar, Badge, Button, Dialog, Field, IconButton, Input, Loaded, Menu, Notice, Page, Tabs, Textarea } from "@/components/ui";
import { playBlob, stopAudio } from "@/lib/audio";
import { api, failed, ok, useAct, useAprilStatus } from "@/lib/data";
import { fullDate, LANGUAGES, sentence } from "@/lib/format";
export default function StoryPage() {
  const { id } = useParams<{ id: string }>(), router = useRouter(), voice = useAprilStatus().data?.voice, at = { params: { path: { story_id: id } } }, refresh = [["story", id], ["stories"]];
  const q = useQuery({ queryKey: ["story", id], queryFn: () => ok(api.GET("/api/v1/stories/{story_id}", at)) }), shared = useQuery({ queryKey: ["voices"], queryFn: () => ok(api.GET("/api/v1/voice-profiles/shared-with-me")) }).data;
  const [lang, setLang] = useState<string | null>(null), [edit, setEdit] = useState<{ title: string; text: string } | null>(null), [removing, setRemoving] = useState(false), [sharing, setSharing] = useState(false), [reading, setReading] = useState(false);
  const patch = useAct((body: { title?: string; text?: string; visibility?: "FAMILY" | "PRIVATE" }) => ok(api.PATCH("/api/v1/stories/{story_id}", { ...at, body })), { refresh, onDone: () => setEdit(null) });
  const translate = useAct((language: Language) => ok(api.POST("/api/v1/stories/{story_id}/translate", { ...at, body: { language } })), { refresh, onDone: (_, l) => setLang(l) });
  const save = useAct((saved: boolean) => ok(api.PUT("/api/v1/stories/{story_id}/saved", { params: { ...at.params, query: { saved } } })), { refresh });
  const remove = useAct(() => ok(api.DELETE("/api/v1/stories/{story_id}", at)), { refresh: [["stories"]], done: "Story deleted", onDone: () => router.replace("/heritage") });
  const on = useRef(false);
  const stop = () => { on.current = false; stopAudio(); };
  useEffect(() => () => { on.current = false; stopAudio(); }, []);
  // The server splits long stories into parts; a 404 after the first one means that was the last.
  const readOut = async () => {
    setReading(true); on.current = true;
    try { for (let part = 0; on.current; part++) await playBlob(await api.audio(`/api/v1/voice-profiles/stories/${id}/speak?part=${part}`).catch((e) => { if (part && e instanceof ApiFailure && e.status === 404) on.current = false; else throw e; return new Blob(); })); }
    catch (e) { if (on.current) failed(e); } finally { on.current = false; setReading(false); }
  };
  return (
    <Loaded query={q} loading={<Page title="Story" back="/heritage"><></></Page>}>{(s) => {
      const paper = s.text_origin === "READ", now = lang ?? s.language, text = now === s.language ? s.text : s.translations[now], legacy = shared?.some((v) => v.purpose === "VOICE_LEGACY" && v.owner.id === s.narrator?.user_id);
      return (
        <Page title={s.title} back="/heritage" actions={<Menu trigger={<IconButton label="Story options" icon={Ellipsis} />} items={[{ label: s.saved ? "Remove from saved" : "Save story", icon: Bookmark, onSelect: () => save.mutate(!s.saved) }, s.mine && { label: "Correct the words", icon: Pencil, onSelect: () => setEdit({ title: s.title, text: s.text }) }, s.mine && { label: s.visibility === "PRIVATE" ? "Share with the family" : "Make it private", icon: s.visibility === "PRIVATE" ? Eye : EyeOff, onSelect: () => patch.mutate({ visibility: s.visibility === "PRIVATE" ? "FAMILY" : "PRIVATE" }) }, s.mine && { label: "Delete", icon: Trash2, danger: true, onSelect: () => setRemoving(true) }]} />}>
          <div className="grid gap-6"><div className="flex flex-wrap items-center gap-3">{s.narrator && <Link href={`/people/${s.narrator.id}`} className="flex items-center gap-3 font-semibold"><Avatar id={s.narrator.id} name={s.narrator.name} url={s.narrator.avatar_url} faded={s.narrator.is_deceased} />Told by {s.narrator.name}</Link>}<Badge>{sentence(s.category)}</Badge>{s.era_year && <span className="text-muted">Around {s.era_year}</span>}{s.visibility === "PRIVATE" && <Badge>Only you</Badge>}</div>
            {s.recording?.url && <section aria-label="Original recording" className="rounded-card bg-tint p-4"><p className="mb-2 px-1 font-semibold text-on-tint">The original recording</p><audio src={s.recording.url} controls className="w-full" /></section>}
            {s.photos.length > 0 && <Gallery media={s.photos} />}
            {s.transcription_status === "PENDING" && <Notice>{paper ? "We're typing out the pages." : "We're writing down the recording."} This page updates when it's ready.</Notice>}
            {["FAILED", "UNAVAILABLE"].includes(s.transcription_status) && !s.text && <Notice>We couldn't write this one down automatically. {paper ? "The photos are" : "The recording is"} safe{s.mine && ", and you can type the words in yourself"}.</Notice>}
            {(s.text || Object.keys(s.translations).length > 0) && <article>{(voice || Object.keys(s.translations).length > 0) && <div className="mb-3"><Tabs label="Language" value={now} onChange={(l) => (l === s.language || s.translations[l] ? setLang(l) : translate.mutate(l as Language))} options={LANGUAGES.filter(([l]) => voice || l === s.language || s.translations[l])} /></div>}
              {translate.isPending ? <p role="status" className="text-muted">Translating…</p> : <p lang={now} className="max-w-[62ch] whitespace-pre-wrap text-[1.2rem] leading-[1.75]">{text}</p>}
              <p className="mt-4 text-[0.95rem] text-muted">{now !== s.language ? "Translated by a computer. The original is what counts." : s.text_origin === "TRANSCRIBED" ? "Written down by a computer from the recording." : paper ? "Typed out by a computer from the photos. It can misread handwriting." : `Written down by ${s.mine ? "you" : s.created_by?.name ?? "a relative"}.`} Added {fullDate(s.created_at)}.</p></article>}
            {s.summary && <section aria-label="Summary" className="border-l-3 border-turmeric pl-5"><h2 className="text-[1.05rem]">In short, by April</h2><p>{s.summary}</p></section>}
            {s.tagged.length > 0 && <p className="text-muted">Also in this story: {s.tagged.map((p, i) => <span key={p.id}>{i > 0 && ", "}<Link href={`/people/${p.id}`} className="font-semibold text-primary">{p.name}</Link></span>)}</p>}
            {legacy && s.text && <div className="grid gap-2"><Button tone="soft" icon={AudioLines} className="w-fit" onClick={() => (reading ? stop() : void readOut())}>{reading ? "Stop" : `Hear it in ${s.narrator!.name.split(" ")[0]}'s AI voice`}</Button><p className="text-[0.95rem] text-muted">A computer-made copy of their voice, used with their recorded permission. It isn't a recording of them.</p></div>}
            {s.visibility === "FAMILY" && <Button tone="soft" icon={Share2} className="w-fit" onClick={() => setSharing(true)}>Share as a post</Button>}</div>
          <PostDialog open={sharing} onClose={() => setSharing(false)} storyId={s.id} />
          <Confirm open={removing} onClose={() => setRemoving(false)} title="Delete this story?" text="The recording, words, photos and translations are removed for everyone. This can't be undone." action="Delete story" busy={remove.isPending} onYes={() => remove.mutate()} />
          {edit && <Dialog open wide onClose={() => setEdit(null)} title="Correct the words" description="This changes the written story, never the recording or the photos."><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); patch.mutate(edit); }}><Field label="Title">{(p) => <Input {...p} value={edit.title} maxLength={160} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />}</Field><Field label="Story">{(p) => <Textarea {...p} value={edit.text} rows={10} maxLength={50000} onChange={(e) => setEdit({ ...edit, text: e.target.value })} />}</Field><Button type="submit" busy={patch.isPending} disabled={!edit.title.trim()}>Save</Button></form></Dialog>}
        </Page>
      );
    }}</Loaded>
  );
}
