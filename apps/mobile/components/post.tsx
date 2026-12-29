import { ago, LANGUAGES, kinName, sentence } from "@elora/core";
import type { Audience, Emoji, Language, Post, PostType } from "@elora/shared-types";
import { useRouter } from "expo-router";
import { Bookmark, BookOpen, Ellipsis, Flag, ImagePlus, MessageCircle, Pencil, Trash2, X } from "lucide-react-native";
import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { api, ok, pickMedia, upload, useAct, useAprilStatus, useFamilies, useLang, useRelatives, useT, type Picked } from "@/lib/data";
import { Marigold } from "./garland";
import { Gallery, go, React_, ReportSheet, Recorder } from "./parts";
import { Actions, Avatar, Button, Chips, Confirm, Field, IconBtn, Input, Pick, Row, Sheet, T, Toggle, useC } from "./ui";
const LISTS = [["feed"], ["post"]];
function Mentions({ value, onChange, existing = [] }: {
  value: string[]; onChange: (ids: string[]) => void; existing?: Post["mentions"];
}) {
  const t = useT(), [open, setOpen] = useState(false), relatives = useRelatives();
  const names = new Map(existing.map((m) => [m.id, m.name]));
  for (const r of relatives) names.set(r.user_id!, r.name);
  if (!names.size) return null;
  return <><Button tone="soft" title={`${t("Tag relatives")} (${value.length}/30)`} onPress={() => setOpen(true)} />
    <Sheet open={open} onClose={() => setOpen(false)} title={t("Tag relatives")}>
      {[...names].map(([id, name]) => <Toggle key={id} label={name} value={value.includes(id)}
        disabled={value.length >= 30 && !value.includes(id)}
        onChange={(on) => onChange(on ? [...value, id] : value.filter((v) => v !== id))} />)}
      <Button title="Done" onPress={() => setOpen(false)} />
    </Sheet></>;
}

export function PostCard({ post, detail, onDeleted }: { post: Post; detail?: boolean; onDeleted?: () => void }) {
  const at = { params: { path: { post_id: post.id } } }, router = useRouter(), c = useC(), lang = useLang(), [menu, setMenu] = useState(false), [edit, setEdit] = useState(false), [body, setBody] = useState(post.body), [report, setReport] = useState(false), [gone, setGone] = useState(false);
  const [mentions, setMentions] = useState<string[]>([]);
  const t = useT(), available = useAprilStatus().data?.voice;
  const translate = useAct(async (language: Language) => ({
    original: post.body, language,
    text: await ok(api.POST("/api/v1/posts/{post_id}/translate", { ...at, body: { language } })),
  }));
  const translation = translate.data?.original === post.body ? translate.data : undefined;
  const react = useAct((emoji: Emoji | null) => ok(api.PUT("/api/v1/posts/{post_id}/reaction", { ...at, body: { emoji } })), { refresh: LISTS }), save = useAct((saved: boolean) => ok(api.PUT("/api/v1/posts/{post_id}/saved", { params: { ...at.params, query: { saved } } })), { refresh: LISTS });
  const change = useAct(() => ok(api.PATCH("/api/v1/posts/{post_id}", { ...at, body: { body, mention_ids: mentions } })), { refresh: LISTS, onDone: () => setEdit(false) }), remove = useAct(() => ok(api.DELETE("/api/v1/posts/{post_id}", at)), { refresh: [["feed"]], done: "Post deleted", onDone: () => { setGone(false); onDeleted?.(); } });
  const total = post.reactions.reduce((n, r) => n + r.count, 0), open = () => router.push(go(`/posts/${post.id}`)), kin = post.author.relationship;
  return <View style={{ gap: 10 }}>
    <Row><Pressable accessibilityRole="link" accessibilityLabel={`${post.author.name}'s profile`} disabled={!post.author.person_id} onPress={() => router.push(go(`/people/${post.author.person_id}`))}><Avatar id={post.author.id} name={post.author.name} url={post.author.avatar_url} /></Pressable><Pressable style={{ flex: 1 }} onPress={detail ? undefined : open}><T weight={600} lines={1}>{post.author.name}</T>{!!kin && <T size={15} color="muted" lines={1}>{kinName(kin, lang, true)}</T>}<T size={15} color="muted" lines={1}>{ago(post.created_at)} · {post.audience_label}{post.edited_at ? " · Edited" : ""}</T></Pressable><IconBtn label="Post options" icon={Ellipsis} onPress={() => setMenu(true)} /></Row>
    {post.type !== "UPDATE" && <Row gap={6}><Marigold size={13} /><T size={15} weight={600} color="muted">{sentence(post.type)}</T></Row>}{!!post.body && <Pressable onPress={detail ? undefined : open}><T size={18} selectable={detail} lines={detail ? undefined : 8}>{translation?.text ?? post.body}</T></Pressable>}{post.mentions.length > 0 && <T size={16} color="muted">With {post.mentions.map((m) => m.name).join(", ")}</T>}
    {!!post.body && available && <Pick<Language | ""> label={t("Translate post")} value={translation?.language ?? ""}
      options={[["", t(translate.isPending ? "Translating…" : translation ? "Show original" : "Translate")], ...LANGUAGES]}
      onChange={(code) => code ? translate.mutate(code) : translate.reset()} />}
    {!!post.story_id && <Button small tone="soft" icon={BookOpen} title="Read the story" onPress={() => router.push(go(`/heritage/${post.story_id}`))} style={{ alignSelf: "flex-start" }} />}{post.media.length > 0 && <Gallery media={post.media} />}
    <Row gap={2} style={{ marginBottom: -8, marginLeft: -8 }}><React_ mine={post.my_reaction} onPick={(e) => react.mutate(e)} />{total > 0 && <T size={16} color="muted" style={{ marginRight: 10 }}>{total}</T>}<IconBtn label={`${post.comment_count} comments`} icon={MessageCircle} onPress={detail ? undefined : open} />{post.comment_count > 0 && <T size={16} color="muted">{post.comment_count}</T>}<View style={{ flex: 1 }} />{post.saved && <Bookmark size={19} color={c.primary} fill={c.primary} style={{ marginRight: 8 }} accessibilityLabel="Saved" />}</Row>
    <Actions open={menu} onClose={() => setMenu(false)} title="Post" items={[{ label: post.saved ? "Remove from saved" : "Save post", icon: Bookmark, onPress: () => save.mutate(!post.saved) }, post.mine && { label: "Edit", icon: Pencil, onPress: () => { setBody(post.body); setMentions(post.mentions.map((m) => m.id)); setEdit(true); } }, post.mine && { label: "Delete", icon: Trash2, danger: true, onPress: () => setGone(true) }, !post.mine && { label: "Report", icon: Flag, onPress: () => setReport(true) }]} />
    <Sheet open={edit} onClose={() => setEdit(false)} title="Edit post"><Input multiline accessibilityLabel="Post" value={body} onChangeText={setBody} maxLength={5000} />{edit && <Mentions value={mentions} onChange={setMentions} existing={post.mentions} />}<Button title="Save" busy={change.isPending} onPress={() => change.mutate(undefined)} /></Sheet>
    <Confirm open={gone} onClose={() => setGone(false)} title="Delete this post?" text="It disappears for everyone, along with its comments and photos. April forgets it too." action="Delete post" busy={remove.isPending} onYes={() => remove.mutate(undefined)} /><ReportSheet target={report ? { target_type: "POST", target_id: post.id } : null} onClose={() => setReport(false)} /></View>;
}
const TYPES: PostType[] = ["UPDATE", "ANNOUNCEMENT", "MILESTONE", "BIRTHDAY", "ANNIVERSARY", "STORY"];
/** `draft` lets the home page add photos or start a recording before the sheet opens. */
export interface Draft { files: Picked[]; setFiles: (f: Picked[]) => void; speaking: boolean; setSpeaking: (on: boolean) => void }
export function useDraft(): Draft { const [files, setFiles] = useState<Picked[]>([]), [speaking, setSpeaking] = useState(false); return { files, setFiles, speaking, setSpeaking }; }
export function Composer({ open, onClose, storyId, draft }: { open: boolean; onClose: () => void; storyId?: string; draft?: Draft }) {
  const t = useT(), families = useFamilies().data ?? [], relatives = useRelatives(), [body, setBody] = useState(""), own = useDraft(), { files, setFiles, speaking, setSpeaking } = draft ?? own, [voice, setVoice] = useState<Picked | null>(null), [type, setType] = useState<PostType>("UPDATE"), [mode, setMode] = useState<"families" | "people" | "me">("families"), [off, setOff] = useState<string[]>([]), [people, setPeople] = useState<string[]>([]);
  const [mentions, setMentions] = useState<string[]>([]), [hidden, setHidden] = useState<Audience["hide_branches"]>([]);
  const flip = (l: string[], x: string) => (l.includes(x) ? l.filter((i) => i !== x) : [...l, x]), on = families.filter((f) => !off.includes(f.id)).map((f) => f.id), nobody = mode === "families" ? !on.length : mode === "people" ? !people.length : false;
  const post = useAct(async () => { const media = await Promise.all([...files, ...(voice ? [voice] : [])].map(upload)); return ok(api.POST("/api/v1/posts", { body: { type: storyId ? "STORY" : type, body: body.trim(), media_ids: media.map((m) => m.id), mention_ids: mode === "me" ? [] : mentions, story_id: storyId ?? null, audience: { family_ids: mode === "families" ? on : [], user_ids: mode === "people" ? people : [], only_me: mode === "me", hide_branches: mode === "families" && !storyId ? hidden : [] } } })); }, { refresh: [["feed"]], done: "Shared", onDone: () => { setBody(""); setMentions([]); setFiles([]); setVoice(null); setSpeaking(false); setType("UPDATE"); onClose(); } });
  return <Sheet open={open} onClose={onClose} title={storyId ? "Share this story" : t("Share something")}><Input multiline accessibilityLabel="What's happening?" placeholder="What's happening?" value={body} onChangeText={setBody} maxLength={5000} />
    {files.length > 0 && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{files.map((f, i) => <Pressable key={f.uri} accessibilityRole="button" accessibilityLabel={`Remove ${f.name}`} onPress={() => setFiles(files.filter((_, j) => j !== i))}><Image source={{ uri: f.uri }} style={{ width: 88, height: 88, borderRadius: 12 }} /><View style={{ position: "absolute", right: 5, top: 5, backgroundColor: "rgba(0,0,0,.6)", borderRadius: 13, padding: 4 }}><X size={16} color="#fff" /></View></Pressable>)}</View>}
    {speaking && <Recorder value={voice} onChange={setVoice} max={300} />}
    <Row><Button small tone="soft" icon={ImagePlus} title="Add photos" onPress={async () => setFiles([...files, ...(await pickMedia(true, 10 - files.length))].slice(0, 10))} />{!storyId && <View style={{ flex: 1 }}><Pick label="Kind of post" value={type} onChange={setType} options={TYPES.map((x) => [x, sentence(x)] as const)} /></View>}</Row>
    <Field label="Who can see this"><Chips label="Who can see this" value={mode} onChange={setMode} options={[["families", "Families"], ["people", "Certain people"], ["me", "Only me"]]} /></Field>
    {mode === "families" && families.map((f) => <Toggle key={f.id} label={f.name} value={!off.includes(f.id)} onChange={() => setOff(flip(off, f.id))} />)}{mode === "people" && relatives.map((r) => <Toggle key={r.id} label={r.name} hint={r.relationship?.label} value={people.includes(r.user_id!)} onChange={() => setPeople(flip(people, r.user_id!))} />)}
    {mode === "families" && !storyId && <Field label={t("Hide from branches")}>
      {([["MATERNAL", "Mother’s side"], ["PATERNAL", "Father’s side"]] as const).map(([side, label]) =>
        <Toggle key={side} label={t(label)} value={hidden.includes(side)}
          onChange={(v) => setHidden(v ? [...hidden, side] : hidden.filter((s) => s !== side))} />)}
      {!!hidden.length && <T color="muted">Only current members outside the hidden branches can see this. People without a known branch are included.</T>}
    </Field>}
    {mode !== "me" && <Mentions value={mentions} onChange={setMentions} />}
    <Button title={t("Share")} busy={post.isPending} disabled={(!body.trim() && !files.length && !voice && !storyId) || nobody} onPress={() => post.mutate(undefined)} /></Sheet>;
}
