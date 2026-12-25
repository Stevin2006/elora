"use client";
import { ApiFailure } from "@elora/api-client";
import { identifierProblem } from "@elora/validation";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { CodeForm, next, type Sent } from "@/components/code-form";
import { Button, Field, Input } from "@/components/ui";
import { say } from "@/lib/data";
import { anonymous, signIn } from "@/lib/session";
export default function SignIn() {
  const router = useRouter();
  const [identifier, setId] = useState(""), [password, setPw] = useState(""), [error, setError] = useState<{ id?: string | null; pw?: string }>({}), [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<(Sent & { purpose: "LOGIN" | "VERIFY" }) | null>(null);
  const code = async (purpose: "LOGIN" | "VERIFY") => {
    const p = identifierProblem(identifier);
    if (p) return setError({ id: p });
    setBusy(true);
    try { setSent({ ...(await anonymous<Sent>("/auth/code", { identifier, purpose })), purpose }); } catch (e) { setError({ pw: say(e) }); } finally { setBusy(false); }
  };
  const go = async (e: FormEvent) => {
    e.preventDefault();
    const p = identifierProblem(identifier);
    if (p) return setError({ id: p });
    setBusy(true); setError({});
    try { await signIn("login", { identifier, password }); router.replace(next()); }
    catch (x) { setBusy(false); if (x instanceof ApiFailure && x.code === "not_verified") return code("VERIFY"); setError({ pw: say(x) }); }
  };
  if (sent) return <CodeForm sent={sent} purpose={sent.purpose} action="Sign in" submit={async (c) => { await signIn(sent.purpose === "LOGIN" ? "login-code" : "verify", { identifier: sent.identifier, code: c }); router.replace(next()); }} />;
  return (
    <form onSubmit={go} className="grid gap-5" noValidate>
      <h1 className="text-[2.4rem]">Welcome back</h1>
      <Field label="Email or phone" error={error.id}>{(p) => <Input {...p} value={identifier} onChange={(e) => setId(e.target.value)} autoComplete="username" autoCapitalize="none" autoFocus />}</Field>
      <Field label="Password" error={error.pw}>{(p) => <Input {...p} type="password" value={password} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />}</Field>
      <Button type="submit" busy={busy} disabled={!identifier || !password}>Sign in</Button>
      <Button tone="soft" disabled={busy} onClick={() => code("LOGIN")}>Send me a code instead</Button>
      <p className="flex justify-between text-muted"><Link href="/recover" className="underline underline-offset-4">Forgot password?</Link><Link href="/signup" className="font-semibold text-primary">Create an account</Link></p>
    </form>
  );
}
