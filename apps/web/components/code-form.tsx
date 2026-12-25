"use client";
import { useState, type FormEvent } from "react";
import { failed } from "@/lib/data";
import { anonymous } from "@/lib/session";
import { Button, Field, Input, Notice } from "./ui";

export interface Sent { identifier: string; dev_code?: string | null }
/** The six-digit step shared by sign-up, code sign-in and password recovery. */
export function CodeForm({ sent, purpose, submit, extra, action }: { sent: Sent; purpose: "VERIFY" | "LOGIN" | "RECOVER"; submit: (code: string) => Promise<void>; extra?: React.ReactNode; action: string }) {
  const [code, setCode] = useState(""), [dev, setDev] = useState(sent.dev_code), [busy, setBusy] = useState(false), [again, setAgain] = useState(false);
  const go = async (e: FormEvent) => { e.preventDefault(); setBusy(true); try { await submit(code); } catch (x) { failed(x); setBusy(false); } };
  return (
    <form onSubmit={go} className="grid gap-5">
      <h1 className="text-[2.2rem]">Enter your code</h1>
      <p className="text-muted">We sent six digits to <strong className="text-text">{sent.identifier}</strong>.</p>
      {dev && <Notice title="Development server">Codes aren't delivered here. Yours is <strong className="tabular-nums">{dev}</strong>.</Notice>}
      <Field label="Six-digit code">{(p) => <Input {...p} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" autoFocus className="text-center text-2xl font-semibold tabular-nums tracking-[0.35em]" />}</Field>
      {extra}
      <Button type="submit" busy={busy} disabled={code.length !== 6}>{action}</Button>
      <Button tone="quiet" disabled={again} onClick={async () => { setAgain(true); try { setDev((await anonymous<Sent>("/auth/code", { identifier: sent.identifier, purpose })).dev_code); } catch (x) { failed(x); } setTimeout(() => setAgain(false), 30_000); }}>{again ? "Code sent" : "Send a new code"}</Button>
    </form>
  );
}
export const next = () => (typeof window !== "undefined" && sessionStorage.getItem("elora-invite") ? "/join" : "/");
