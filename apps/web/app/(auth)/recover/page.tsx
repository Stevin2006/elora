"use client";
import { identifierProblem, passwordProblem } from "@elora/validation";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { CodeForm, type Sent } from "@/components/code-form";
import { Button, Field, Input } from "@/components/ui";
import { say } from "@/lib/data";
import { anonymous, signIn } from "@/lib/session";
export default function Recover() {
  const router = useRouter();
  const [id, setId] = useState(""), [pw, setPw] = useState(""), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false), [sent, setSent] = useState<Sent | null>(null);
  const go = async (e: FormEvent) => {
    e.preventDefault();
    const p = identifierProblem(id); setError(p); if (p) return;
    setBusy(true);
    try { setSent(await anonymous<Sent>("/auth/code", { identifier: id, purpose: "RECOVER" })); } catch (x) { setError(say(x)); } finally { setBusy(false); }
  };
  if (sent) return <CodeForm sent={sent} purpose="RECOVER" action="Save and sign in" extra={<Field label="New password" hint="At least 10 characters. Other devices will be signed out.">{(p) => <Input {...p} type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />}</Field>}
    submit={async (code) => { const p = passwordProblem(pw); if (p) throw new (await import("@elora/api-client")).ApiFailure(422, "password", p); await signIn("recover", { identifier: sent.identifier, code, new_password: pw }); router.replace("/"); }} />;
  return (
    <form onSubmit={go} className="grid gap-5" noValidate>
      <h1 className="text-[2.2rem]">Reset your password</h1><p className="text-muted">We'll send a code to the email or phone on your account.</p>
      <Field label="Email or phone" error={error}>{(p) => <Input {...p} value={id} onChange={(e) => setId(e.target.value)} autoComplete="username" autoCapitalize="none" autoFocus />}</Field>
      <Button type="submit" busy={busy} disabled={!id}>Send code</Button><Button tone="quiet" onClick={() => router.back()}>Back</Button>
    </form>
  );
}
