"use client";
import { birthDateProblem, identifierProblem, passwordProblem } from "@elora/validation";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { CodeForm, type Sent } from "@/components/code-form";
import { Button, Field, Input, Select } from "@/components/ui";
import { failed } from "@/lib/data";
import { LANGUAGES, SPOKEN_LANGUAGES } from "@/lib/format";
import { anonymous, signIn } from "@/lib/session";
export default function SignUp() {
  const router = useRouter();
  const [f, setF] = useState({ display_name: "", identifier: "", birth_date: "", preferred_language: "en-IN", communication_language: "en-IN", password: "" });
  const [tried, setTried] = useState(false), [busy, setBusy] = useState(false), [sent, setSent] = useState<Sent | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const bad = { display_name: f.display_name.trim() ? null : "Enter the name your family knows you by", identifier: identifierProblem(f.identifier), birth_date: birthDateProblem(f.birth_date), password: passwordProblem(f.password) };
  const show = (k: keyof typeof bad) => (tried ? bad[k] : null);
  const go = async (e: FormEvent) => {
    e.preventDefault(); setTried(true);
    if (Object.values(bad).some(Boolean)) return;
    setBusy(true);
    try { setSent(await anonymous<Sent>("/auth/register", { ...f, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone })); } catch (x) { failed(x); } finally { setBusy(false); }
  };
  if (sent) return <CodeForm sent={sent} purpose="VERIFY" action="Create account" submit={async (code) => { await signIn("verify", { identifier: sent.identifier, code }); router.replace("/onboarding"); }} />;
  return (
    <form onSubmit={go} className="grid gap-4.5" noValidate>
      <h1 className="text-[2.4rem]">Create your account</h1>
      <Field label="Your name" error={show("display_name")}>{(p) => <Input {...p} value={f.display_name} onChange={set("display_name")} autoComplete="name" maxLength={80} />}</Field>
      <Field label="Email or phone" error={show("identifier")}>{(p) => <Input {...p} value={f.identifier} onChange={set("identifier")} autoComplete="username" autoCapitalize="none" />}</Field>
      <div className="grid gap-4.5 sm:grid-cols-2">
        <Field label="Date of birth" error={show("birth_date")}>{(p) => <Input {...p} type="date" value={f.birth_date} onChange={set("birth_date")} autoComplete="bday" />}</Field>
        <Field label="App language">{(p) => <Select {...p} value={f.preferred_language} onChange={(e) => setF({ ...f, preferred_language: e.target.value, communication_language: e.target.value })}>{LANGUAGES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</Select>}</Field>
      </div>
      <Field label="Language for April and chats" hint="Messages in other languages can be translated into this one.">{(p) => <Select {...p} value={f.communication_language} onChange={set("communication_language")}>{SPOKEN_LANGUAGES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</Select>}</Field>
      <Field label="Password" hint="At least 10 characters" error={show("password")}>{(p) => <Input {...p} type="password" value={f.password} onChange={set("password")} autoComplete="new-password" />}</Field>
      <Button type="submit" busy={busy} className="mt-1">Continue</Button>
      <p className="text-center text-muted">Already have an account? <Link href="/signin" className="font-semibold text-primary">Sign in</Link></p>
    </form>
  );
}
