import { useState, type ReactNode } from "react";
import { say } from "@/lib/data";
import { anonymous } from "@/lib/session";
import { Button, Field, Input, Notice, T } from "./ui";
export interface Sent { identifier: string; dev_code?: string | null }
export function CodeStep({ sent, purpose, action, submit, extra }: { sent: Sent; purpose: "VERIFY" | "LOGIN" | "RECOVER"; action: string; submit: (code: string) => Promise<void>; extra?: ReactNode }) {
  const [code, setCode] = useState(""), [dev, setDev] = useState(sent.dev_code), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false), [again, setAgain] = useState(false);
  return <><T color="muted">We sent six digits to {sent.identifier}.</T>{!!dev && <Notice title="Development server">{`Codes aren't delivered here. Yours is ${dev}.`}</Notice>}
    <Field label="Six-digit code" error={error}><Input value={code} onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))} keyboardType="number-pad" autoComplete="sms-otp" autoFocus style={{ textAlign: "center", fontSize: 26, letterSpacing: 10 }} /></Field>{extra}
    <Button title={action} busy={busy} disabled={code.length !== 6} onPress={async () => { setBusy(true); setError(null); try { await submit(code); } catch (e) { setError(say(e)); } finally { setBusy(false); } }} />
    <Button tone="quiet" title={again ? "Code sent" : "Send a new code"} disabled={again} onPress={async () => { setAgain(true); setTimeout(() => setAgain(false), 30_000); try { setDev((await anonymous<Sent>("/auth/code", { identifier: sent.identifier, purpose })).dev_code); } catch (e) { setError(say(e)); } }} /></>;
}
