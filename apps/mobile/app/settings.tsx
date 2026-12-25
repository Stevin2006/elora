import { ago } from "@elora/core";
import type { Gender, Me, Privacy } from "@elora/shared-types";
import { usernameProblem } from "@elora/validation";
import { useQuery } from "@tanstack/react-query";
import { Directory } from "expo-file-system";
import { useRouter } from "expo-router";
import { Download, LogOut, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { GENDERS } from "@/app/onboarding";
import { UsernameField } from "@/components/friends";
import { LanguageForm } from "@/components/languages";
import { PhotoPick } from "@/components/photo";
import { Avatar, Button, Card, Chips, Field, H, IconBtn, Input, Loaded, Pick, Row, Screen, setTheme, Sheet, T, Toggle, useThemeChoice } from "@/components/ui";
import { api, failed, ok, toast, useAct, useMe, useT } from "@/lib/data";
import { signOut } from "@/lib/session";
const HOURS = Array.from({ length: 24 }, (_, h) => [String(h), `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`] as const);
export default function Settings() {
  const q = useMe(), t = useT(), router = useRouter(), theme = useThemeChoice(), [closing, setClosing] = useState(false), [saving, setSaving] = useState(false);
  const privacy = useQuery({ queryKey: ["privacy"], queryFn: () => ok(api.GET("/api/v1/privacy")) }), sessions = useQuery({ queryKey: ["sessions"], queryFn: () => ok(api.GET("/api/v1/auth/sessions")) }), blocks = useQuery({ queryKey: ["blocks"], queryFn: () => ok(api.GET("/api/v1/privacy/blocks")) });
  const set = useAct((p: Privacy) => ok(api.PUT("/api/v1/privacy", { body: p })), { refresh: [["privacy"], ["briefing"]] }), end = useAct((session_id: string) => ok(api.DELETE("/api/v1/auth/sessions/{session_id}", { params: { path: { session_id } } })), { refresh: [["sessions"]], done: "Signed out there" }), unblock = useAct((user_id: string) => ok(api.DELETE("/api/v1/privacy/blocks/{user_id}", { params: { path: { user_id } } })), { refresh: [["blocks"], ["tree"], ["feed"], ["conversations"]] });
  // The person picks the folder, so their data never sits in a place other apps can read.
  const download = async () => {
    const folder = await Directory.pickDirectoryAsync().catch(() => null); // null when they back out
    if (!folder) return;
    setSaving(true);
    try { folder.createFile("elora-my-data.json", "application/json").write(JSON.stringify(await ok(api.GET("/api/v1/privacy/export")), null, 2)); toast("Saved to the folder you chose"); } catch (e) { failed(e); } finally { setSaving(false); }
  };
  return <Screen back title={t("Settings")}><Loaded query={q}>{(me) => <Profile key={me.id} me={me} />}</Loaded>
    <H>{t("Theme")}</H><Chips label="Theme" value={theme} onChange={setTheme} options={[["system", "Match my phone"], ["light", "Light"], ["dark", "Dark"]]} />
    <H>{t("Your languages")}</H><LanguageForm />
    <Loaded query={privacy}>{(p) => { const on = (k: keyof Privacy) => ({ value: !!p[k], disabled: set.isPending, onChange: (v: boolean) => set.mutate({ ...p, [k]: v }) }); return <>
      <H>Privacy</H><Card style={{ gap: 0 }}><Toggle label="Relatives outside my families can find me" hint="Only people with a confirmed path to you in the tree. They see your name, your photo and how you're related, and can ask to be friends." {...on("discoverable")} /><Toggle label="People who aren't relatives can find me" hint="Only with your exact username. They see your name, photo, what you wrote about yourself and the friends you share. Friends, and people you've asked, still see you when this is off." {...on("findable")} /><Toggle label="Show when I'm online" {...on("show_presence")} /><Toggle label="Tell people when I've read their messages" {...on("read_receipts")} /></Card>
      <H>April</H><T color="muted">April only ever sees what you can already see. These settings decide what others' April may use from you, and how she helps you.</T><Card style={{ gap: 0 }}><Toggle label="April may use my posts" hint="Relatives who can see a post can ask April about it. Messages are separate: you choose in each chat." {...on("ai_use_posts")} /><Toggle label="Remind me to stay in touch" hint="Birthdays, promises and long gaps." {...on("reminders_enabled")} /><Toggle label="Adapt her tone to how I sound" hint="When you talk with April, she may slow down or soften. Nothing about your mood is saved." {...on("emotion_adaptation")} /><Toggle label="Check in after tense chats" hint="Once a one-to-one chat goes quiet, April looks at messages whose authors let her read them, and tells only you. It's always a guess." {...on("conflict_checkins")} /></Card>
      <Field label="Suggestions a day"><Pick label="Suggestions a day" value={String(p.max_nudges_per_day)} onChange={(v) => set.mutate({ ...p, max_nudges_per_day: +v })} options={["0", "1", "2", "3", "5"].map((n) => [n, n === "0" ? "None" : `Up to ${n}`] as const)} /></Field><Row style={{ alignItems: "flex-end" }}><View style={{ flex: 1 }}><Field label="Quiet from"><Pick label="Quiet from" value={String(p.quiet_start)} onChange={(v) => set.mutate({ ...p, quiet_start: +v })} options={HOURS} /></Field></View><View style={{ flex: 1 }}><Field label="Until"><Pick label="Quiet until" value={String(p.quiet_end)} onChange={(v) => set.mutate({ ...p, quiet_end: +v })} options={HOURS} /></Field></View></Row>
      <View style={{ gap: 10 }}><Button small tone="soft" title="What April remembers" onPress={() => router.push("/memories")} /><Button small tone="soft" title="Voice and consent" onPress={() => router.push("/echo")} /></View></>; }}</Loaded>
    <H>Blocked people</H>{blocks.data?.length ? blocks.data.map((u) => <Row key={u.id}><Avatar id={u.id} name={u.name} url={u.avatar_url} size={40} /><T style={{ flex: 1 }}>{u.name}</T><Button small tone="soft" title="Unblock" onPress={() => unblock.mutate(u.id)} /></Row>) : <T color="muted">You haven't blocked anyone.</T>}
    <H>Where you're signed in</H><Loaded query={sessions}>{(l) => <View>{l.map((s) => <Row key={s.id} style={{ minHeight: 56 }}><View style={{ flex: 1 }}><T weight={600}>{/okhttp|Expo|Android/i.test(s.user_agent) ? "Android" : /Windows/.test(s.user_agent) ? "Windows" : /Mac/.test(s.user_agent) ? "Mac" : /Linux/.test(s.user_agent) ? "Linux" : "Unknown device"}{s.current ? " · This one" : ""}</T><T size={15} color="muted">Active {ago(s.last_used_at)}</T></View>{!s.current && <IconBtn label="Sign out this device" icon={LogOut} onPress={() => end.mutate(s.id)} />}</Row>)}</View>}</Loaded><Button tone="soft" icon={LogOut} title="Sign out" onPress={() => void signOut()} />
    <H>Change your password</H><T color="muted">You stay signed in here, and every other device is signed out.</T><Password onDone={() => void sessions.refetch()} />
    <H>Your data</H><Button tone="soft" icon={Download} title="Save my data to this phone" busy={saving} onPress={download} /><Button tone="danger" icon={Trash2} title="Delete my account" onPress={() => setClosing(true)} />{closing && <Close onClose={() => setClosing(false)} />}</Screen>;
}
function Profile({ me }: { me: Me }) {
  const t = useT(), [f, setF] = useState({ display_name: me.display_name, username: me.username, bio: me.bio, gender: me.gender as Gender}), save = useAct((body: Partial<typeof f> & { avatar_media_id?: string }) => ok(api.PATCH("/api/v1/users/me", { body })), { refresh: [["me"], ["tree"], ["feed"]], done: "Saved" });
  return <><PhotoPick me={me} onPicked={(avatar_media_id) => save.mutate({ avatar_media_id })} /><Field label="Name"><Input value={f.display_name} maxLength={80} onChangeText={(display_name) => setF({ ...f, display_name })} /></Field><UsernameField value={f.username} onChange={(username) => setF({ ...f, username })} /><Field label="About you"><Input multiline value={f.bio} maxLength={300} onChangeText={(bio) => setF({ ...f, bio })} /></Field><Field label="Gender" hint="Used only to name relationships."><Pick label="Gender" value={f.gender} onChange={(gender) => setF({ ...f, gender })} options={GENDERS} /></Field><Button title={t("Save")} busy={save.isPending} disabled={!f.display_name.trim() || !!usernameProblem(f.username)} onPress={() => save.mutate(f)} /></>;
}
function Password({ onDone }: { onDone: () => void }) {
  const [now, setNow] = useState(""), [next, setNext] = useState(""), go = useAct(() => ok(api.POST("/api/v1/auth/password", { body: { current_password: now, new_password: next } })), { done: "Password changed", onDone: () => { setNow(""); setNext(""); onDone(); } });
  return <><Field label="Current password"><Input secureTextEntry autoComplete="current-password" value={now} onChangeText={setNow} /></Field><Field label="New password" hint="At least 10 characters"><Input secureTextEntry autoComplete="new-password" value={next} onChangeText={setNext} /></Field><Button tone="soft" title="Change password" busy={go.isPending} disabled={!now || next.length < 10} onPress={() => go.mutate(undefined)} /></>;
}
function Close({ onClose }: { onClose: () => void }) {
  const [password, setPw] = useState(""), del = useAct(() => ok(api.POST("/api/v1/users/me/delete", { body: { password } })), { onDone: () => void signOut() });
  return <Sheet open onClose={onClose} title="Delete your account?" intro="This can't be undone."><T>Your posts, messages, recordings, stories, memories and voice permissions are deleted. Your place in the family tree stays as a name without an account, so the tree doesn't break. An admin can remove that too.</T><Field label="Your password"><Input secureTextEntry autoComplete="current-password" value={password} onChangeText={setPw} /></Field><Button tone="danger" title="Delete my account" busy={del.isPending} disabled={!password} onPress={() => del.mutate(undefined)} /></Sheet>;
}
