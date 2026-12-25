"use client";
import type { Gender, Privacy } from "@elora/shared-types";
import { usernameProblem } from "@elora/validation";
import { useQuery } from "@tanstack/react-query";
import { Download, LogOut, Monitor, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { UsernameField } from "@/components/friends";
import { LanguageForm } from "@/components/languages";
import { PhotoPicker } from "@/components/photo-picker";
import { Avatar, Badge, Button, Dialog, Field, IconButton, Input, Loaded, Page, Select, Tabs, Textarea, Toggle } from "@/components/ui";
import { api, failed, ok, useAct, useMe } from "@/lib/data";
import { ago } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useView } from "@/lib/nav";
import { signOut } from "@/lib/session";
import { setTheme, useTheme } from "@/lib/theme";
const Section = ({ id, title, intro, children }: { id: string; title: string; intro?: ReactNode; children: ReactNode }) => <section id={id} aria-labelledby={`${id}-t`} className="scroll-mt-6 border-t border-line pt-7 first:border-0 first:pt-0"><h2 id={`${id}-t`} className="text-[1.4rem]">{title}</h2>{intro && <p className="mt-1 text-muted">{intro}</p>}<div className="mt-3">{children}</div></section>;
const HOURS = Array.from({ length: 24 }, (_, h) => [h, new Date(2000, 0, 1, h).toLocaleTimeString("en-IN", { hour: "numeric" })] as const);
export default function SettingsPage() {
  const t = useT(), view = useView(), me = useMe().data!, theme = useTheme();
  const [f, setF] = useState({ display_name: me.display_name, username: me.username, bio: me.bio, gender: me.gender as Gender }), [closing, setClosing] = useState(false);
  const save = useAct((body: Partial<typeof f> & { avatar_media_id?: string }) => ok(api.PATCH("/api/v1/users/me", { body })), { refresh: [["me"], ["tree"], ["feed"]], done: "Saved" });
  const privacy = useQuery({ queryKey: ["privacy"], queryFn: () => ok(api.GET("/api/v1/privacy")) }), sessions = useQuery({ queryKey: ["sessions"], queryFn: () => ok(api.GET("/api/v1/auth/sessions")) }), blocks = useQuery({ queryKey: ["blocks"], queryFn: () => ok(api.GET("/api/v1/privacy/blocks")) });
  const set = useAct((p: Privacy) => ok(api.PUT("/api/v1/privacy", { body: p })), { refresh: [["privacy"], ["briefing"]] });
  const end = useAct((session_id: string) => ok(api.DELETE("/api/v1/auth/sessions/{session_id}", { params: { path: { session_id } } })), { refresh: [["sessions"]], done: "Signed out there" });
  const unblock = useAct((user_id: string) => ok(api.DELETE("/api/v1/privacy/blocks/{user_id}", { params: { path: { user_id } } })), { refresh: [["blocks"], ["tree"], ["feed"], ["conversations"]] });
  const [saving, setSaving] = useState(false);
  const download = async () => { setSaving(true); try { const data = await ok(api.GET("/api/v1/privacy/export")), a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })); a.download = "elora-my-data.json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); } catch (e) { failed(e); } finally { setSaving(false); } };
  return (
    <Page title={t("Settings")}>
      {!view && <div className="grid gap-9">
        <form className="grid gap-4" aria-label="Your profile" onSubmit={(e) => { e.preventDefault(); save.mutate({ display_name: f.display_name, username: f.username, bio: f.bio, gender: f.gender }); }}><PhotoPicker me={me} onPicked={(avatar_media_id) => save.mutate({ avatar_media_id })} />
          <Field label="Name">{(p) => <Input {...p} required value={f.display_name} maxLength={80} onChange={(e) => setF({ ...f, display_name: e.target.value })} />}</Field>
          <UsernameField value={f.username} onChange={(username) => setF({ ...f, username })} />
          <Field label="About you">{(p) => <Textarea {...p} value={f.bio} maxLength={300} onChange={(e) => setF({ ...f, bio: e.target.value })} />}</Field><Field label="Gender" hint="Used only to name relationships.">{(p) => <Select {...p} value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value as Gender })}><option value="UNSPECIFIED">Prefer not to say</option><option value="FEMALE">Female</option><option value="MALE">Male</option><option value="OTHER">Another</option></Select>}</Field><Button type="submit" className="w-fit" busy={save.isPending} disabled={!!usernameProblem(f.username)}>{t("Save")}</Button></form>
        <Section id="look" title={t("Theme")}><Tabs label="Theme" value={theme} onChange={setTheme} options={[["system", "Match my device"], ["light", "Light"], ["dark", "Dark"]]} /></Section>
        <Section id="data" title="Your data"><div className="flex flex-wrap gap-3"><Button tone="soft" icon={Download} busy={saving} onClick={download}>Download my data</Button><Button tone="danger" icon={Trash2} onClick={() => setClosing(true)}>Delete my account</Button></div></Section>
      </div>}
      {["privacy", "consent", "notifications"].includes(view) && <Loaded query={privacy}>{(p) => { const on = (k: keyof Privacy) => ({ checked: !!p[k], disabled: set.isPending, onChange: (v: boolean) => set.mutate({ ...p, [k]: v }) }); return view === "privacy" ? <div className="grid gap-9"><Section id="privacy" title="Privacy"><div className="divide-y divide-line"><Toggle label="Relatives outside my families can find me" hint="Only people with a confirmed path to you in the tree. They see your name, your photo and how you're related, and can ask to be friends." {...on("discoverable")} /><Toggle label="People who aren't relatives can find me" hint="Only with your exact username. They see your name, photo, what you wrote about yourself and the friends you share. Friends, and people you've asked, still see you when this is off." {...on("findable")} /><Toggle label="Show when I'm online" {...on("show_presence")} /><Toggle label="Tell people when I've read their messages" {...on("read_receipts")} /></div></Section>
          <Section id="blocked" title="Blocked people">{blocks.data?.length ? <ul>{blocks.data.map((u) => <li key={u.id} className="flex items-center gap-3 py-2"><Avatar id={u.id} name={u.name} url={u.avatar_url} size={40} /><span className="flex-1 font-medium">{u.name}</span><Button size="sm" tone="soft" onClick={() => unblock.mutate(u.id)}>Unblock</Button></li>)}</ul> : <p className="text-muted">You haven't blocked anyone.</p>}</Section></div>
        : view === "consent" ? <div className="grid gap-9"><Section id="april" title="What April may use" intro="April only ever sees what you can already see. These decide what she may use from you."><div className="divide-y divide-line"><Toggle label="April may use my posts" hint="Relatives who can see a post can ask April about it. Messages are separate: you choose in each chat." {...on("ai_use_posts")} /><Toggle label="Check in after tense chats" hint="Once a one-to-one chat goes quiet, April looks at messages whose authors let her read them, and tells only you. It's always a guess." {...on("conflict_checkins")} /><Toggle label="Adapt her tone to how I sound" hint="When you talk with April, she may slow down or soften. Nothing about your mood is saved." {...on("emotion_adaptation")} /></div></Section>
            <Section id="voice" title="Your voice and your calls" intro="Permission to keep, copy or practise with your voice, and to record or write down calls, is given for one purpose at a time."><p className="flex flex-wrap gap-x-6 gap-y-2 font-semibold text-primary"><Link href="/echo?view=consent">Permissions you've given</Link><Link href="/memories">What April remembers</Link></p></Section></div>
        : <div><Section id="reminders" title="Suggestions from April" intro="Messages, calls and invitations always reach you. This is about the gentle reminders."><div className="divide-y divide-line"><Toggle label="Remind me to stay in touch" hint="Birthdays, promises and long gaps." {...on("reminders_enabled")} /></div>
            <div className="mt-3 grid gap-4 sm:grid-cols-3"><Field label="Suggestions a day">{(x) => <Select {...x} value={p.max_nudges_per_day} onChange={(e) => set.mutate({ ...p, max_nudges_per_day: +e.target.value })}>{[0, 1, 2, 3, 5].map((n) => <option key={n} value={n}>{n === 0 ? "None" : `Up to ${n}`}</option>)}</Select>}</Field><Field label="Quiet from">{(x) => <Select {...x} value={p.quiet_start} onChange={(e) => set.mutate({ ...p, quiet_start: +e.target.value })}>{HOURS.map(([h, n]) => <option key={h} value={h}>{n}</option>)}</Select>}</Field><Field label="Until">{(x) => <Select {...x} value={p.quiet_end} onChange={(e) => set.mutate({ ...p, quiet_end: +e.target.value })}>{HOURS.map(([h, n]) => <option key={h} value={h}>{n}</option>)}</Select>}</Field></div>
            <p className="mt-4 font-semibold text-primary"><Link href="/april/reminders">Reminders you've set yourself</Link></p></Section></div>; }}</Loaded>}
      {view === "security" && <div className="grid gap-9"><Section id="devices" title="Where you're signed in"><Loaded query={sessions}>{(l) => <ul>{l.map((s) => <li key={s.id} className="flex items-center gap-3 py-2"><Monitor className="size-5 text-muted" aria-hidden /><span className="min-w-0 flex-1"><span className="flex items-center gap-2 font-medium">{device(s.user_agent)}{s.current && <Badge>This one</Badge>}</span><span className="text-[0.95rem] text-muted">Active {ago(s.last_used_at)}</span></span>{!s.current && <IconButton label="Sign out this device" icon={LogOut} onClick={() => end.mutate(s.id)} />}</li>)}</ul>}</Loaded><Button tone="soft" icon={LogOut} className="mt-3" onClick={() => signOut()}>Sign out</Button></Section>
        <Section id="password" title="Change your password" intro="You stay signed in here, and every other device is signed out."><ChangePassword onDone={() => void sessions.refetch()} /></Section>
        <Section id="password" title="Password"><p className="text-muted">To change it, sign out and choose Forgot your password. We send a code to your email or phone, and every other device is signed out.</p></Section></div>}
      {view === "language" && <LanguageForm />}
      {closing && <Close onClose={() => setClosing(false)} />}
    </Page>
  );
}
const device = (ua: string) => { const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : null, b = /Edg\//.test(ua) ? "Edge" : /Firefox/.test(ua) ? "Firefox" : /Chrome/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : null; return b && os ? `${b} on ${os}` : b ?? os ?? "Unknown device"; };
function Close({ onClose }: { onClose: () => void }) {
  const [password, setPw] = useState(""), go = useAct(() => ok(api.POST("/api/v1/users/me/delete", { body: { password } })), { onDone: () => signOut() });
  return <Dialog open onClose={onClose} title="Delete your account?" description="This can't be undone."><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); go.mutate(undefined); }}><p>Your posts, messages, recordings, stories, memories and voice permissions are deleted. Your place in the family tree stays as a name without an account, so the tree doesn't break. An admin can remove that too.</p><Field label="Your password">{(p) => <Input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPw(e.target.value)} />}</Field><Button type="submit" tone="danger" busy={go.isPending} disabled={!password}>Delete my account</Button></form></Dialog>;
}
function ChangePassword({ onDone }: { onDone: () => void }) {
  const [now, setNow] = useState(""), [next, setNext] = useState("");
  const go = useAct(() => ok(api.POST("/api/v1/auth/password", { body: { current_password: now, new_password: next } })), { done: "Password changed", onDone: () => { setNow(""); setNext(""); onDone(); } });
  return <form className="grid max-w-md gap-4" onSubmit={(e) => { e.preventDefault(); go.mutate(undefined); }}><Field label="Current password">{(p) => <Input {...p} type="password" autoComplete="current-password" required value={now} onChange={(e) => setNow(e.target.value)} />}</Field><Field label="New password" hint="At least 10 characters.">{(p) => <Input {...p} type="password" autoComplete="new-password" required minLength={10} maxLength={128} value={next} onChange={(e) => setNext(e.target.value)} />}</Field><Button type="submit" className="w-fit" busy={go.isPending} disabled={!now || next.length < 10}>Change password</Button></form>;
}
