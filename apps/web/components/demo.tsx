"use client";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { handOver } from "@/lib/ask";
import { failed, useMe } from "@/lib/data";
import { useT } from "@/lib/i18n";
import { demoOpen, signIn, signOut } from "@/lib/session";

/** Opens a private copy of the invented family. Shown only when the server offers it. */
export function TryDemo() {
  const router = useRouter(), t = useT(), [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => { void demoOpen().then(setOpen); }, []);
  if (!open) return null;
  return (
    <div className="grid gap-2 border-t border-line pt-5">
      <p className="text-muted">Just looking? Step into an invented family for a day. No account needed.</p>
      <Button tone="soft" busy={busy} onClick={async () => { setBusy(true); try { await signIn("demo", {}); router.replace("/"); } catch (e) { setBusy(false); failed(e); } }}>{t("Try the demo")}</Button>
    </div>
  );
}
const ASK = "What did I promise Kamala Paatti?";
const TRY: [title: string, about: string, href: string][] = [
  [`Ask April: ${ASK}`, "She answers from a call you both agreed to record, and shows where she found it.", "/april"],
  ["Talk through the tense chat with Suresh", "Only you see it. Then rehearse what you'd say to him.", "/reconnect"],
  ["Read Kamala's Tamil recipe", "April can translate it for you or read it aloud.", "/heritage"],
  ["See how everyone is related", "Three families meet in one tree.", "/tree"],
];
/** What this place is, and where to start. */
export function DemoGuide() {
  const me = useMe().data, t = useT(), [leaving, setLeaving] = useState(false);
  if (!me?.demo_until) return null;
  return (
    <section aria-label={t("Things to try")} className="mt-10 rounded-card bg-sunken p-5">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="min-w-60 flex-1"><h2 className="text-[1.2rem]">{t("Things to try")}</h2><p className="text-muted">You're Ananya, in a family we made up. Nobody will answer your messages or calls. This copy is yours alone and is deleted after a day, or when you leave.</p></div>
        <Button size="sm" tone="quiet" busy={leaving} onClick={() => { setLeaving(true); void signOut(); }}>{t("Leave the demo")}</Button>
      </div>
      <ul className="mt-3 grid gap-x-8 sm:grid-cols-2">{TRY.map(([title, about, href]) => (
        <li key={href}><Link href={href} onClick={() => { if (href === "/april") handOver(ASK); }} className="flex min-h-11 items-center gap-2 rounded-control py-2"><span className="min-w-0 flex-1"><span className="block font-semibold leading-snug">{title}</span><span className="block text-[0.95rem] text-muted">{about}</span></span><ChevronRight className="size-5 shrink-0 text-muted" aria-hidden /></Link></li>
      ))}</ul>
    </section>
  );
}
