import { identifierProblem, passwordProblem } from "@elora/validation";
import { useState } from "react";
import { CodeStep, type Sent } from "@/components/code";
import { Button, Field, Input, Notice, Screen } from "@/components/ui";
import { say } from "@/lib/data";
import { anonymous, signIn } from "@/lib/session";
export default function SignIn() {
  const [who, setWho] = useState(""), [password, setPw] = useState(""), [fresh, setFresh] = useState(""), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false), [sent, setSent] = useState<(Sent & { purpose: "LOGIN" | "RECOVER" }) | null>(null);
  const run = async (f: () => Promise<void>) => { setBusy(true); setError(null); try { await f(); } catch (e) { setError(say(e)); } finally { setBusy(false); } };
  const code = (purpose: "LOGIN" | "RECOVER") => run(async () => { const p = identifierProblem(who); if (p) return setError(p); setSent({ ...(await anonymous<Sent>("/auth/code", { identifier: who, purpose })), purpose }); });
  if (sent) return <Screen back title={sent.purpose === "RECOVER" ? "Choose a new password" : "Enter your code"}><CodeStep sent={sent} purpose={sent.purpose} action={sent.purpose === "RECOVER" ? "Save and sign in" : "Sign in"}
    extra={sent.purpose === "RECOVER" && <Field label="New password" hint="At least 10 characters"><Input value={fresh} onChangeText={setFresh} secureTextEntry autoComplete="new-password" /></Field>}
    submit={async (c) => { if (sent.purpose === "LOGIN") return signIn("login/code", { identifier: sent.identifier, code: c }); if (passwordProblem(fresh)) throw new Error(); await signIn("recover", { identifier: sent.identifier, code: c, new_password: fresh }); }} /></Screen>;
  return <Screen back title="Welcome back">{error && <Notice error>{error}</Notice>}
    <Field label="Email or phone"><Input value={who} onChangeText={setWho} autoCapitalize="none" autoCorrect={false} autoComplete="username" keyboardType="email-address" /></Field>
    <Field label="Password"><Input value={password} onChangeText={setPw} secureTextEntry autoComplete="current-password" /></Field>
    <Button title="Sign in" busy={busy} disabled={!who.trim() || !password} onPress={() => run(() => signIn("login", { identifier: who, password }))} /><Button tone="soft" title="Sign in with a code" disabled={busy} onPress={() => code("LOGIN")} /><Button tone="quiet" title="I forgot my password" disabled={busy} onPress={() => code("RECOVER")} /></Screen>;
}
