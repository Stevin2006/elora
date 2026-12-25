"use client";
import type { InvitePreview } from "@elora/shared-types";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, buttonClass, Notice, Skeleton } from "@/components/ui";
import { api, ok, say } from "@/lib/data";
import { accessToken } from "@/lib/session";
/** The invitation token sits after "#", which browsers never send to a server. */
export default function Join() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null), [info, setInfo] = useState<InvitePreview | null>(null), [signedOut, setSignedOut] = useState(false), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = location.hash.slice(1) || sessionStorage.getItem("elora-invite");
    if (location.hash) history.replaceState(null, "", "/join");
    (async () => {
      if (!t) return setError("This invitation link is incomplete. Ask for it again.");
      setToken(t);
      sessionStorage.setItem("elora-invite", t);
      // Whose family it is stays hidden until sign-in, so a leaked link alone reveals nothing.
      if (!(await accessToken().catch(() => null))) return setSignedOut(true);
      try { setInfo(await ok(api.POST("/api/v1/families/invitations/preview", { body: { token: t } }))); }
      catch (e) { sessionStorage.removeItem("elora-invite"); setError(say(e)); }
    })();
  }, []);
  if (error) return <div className="grid gap-4"><h1 className="text-[2.2rem]">We couldn't open this invitation</h1><Notice tone="error">{error}</Notice><Link href="/" className={buttonClass("soft")}>Go to Elora</Link></div>;
  if (signedOut) return (
    <div className="grid gap-5"><h1 className="text-[2.4rem]">Someone in your family invited you</h1><p className="text-lg text-muted">Sign in or create an account to see who, and to join them.</p>
      <Link href="/signup" className={buttonClass()}>Create your account</Link><Link href="/signin" className={buttonClass("soft")}>I already have one</Link></div>
  );
  if (!info) return <div className="grid gap-4"><Skeleton className="h-12" /><Skeleton className="h-24" /></div>;
  return (
    <div className="grid gap-5">
      <h1 className="text-[2.4rem]">Join {info.family_name}</h1>
      <p className="text-lg text-muted">{info.invited_by} invited you. {info.member_count === 1 ? "You'd be the second person here." : `${info.member_count} people are already in the tree.`}</p>
      {info.claim_name && <Notice>You're already in the tree as <strong>{info.claim_name}</strong>. Joining connects that place to your account.</Notice>}
      <Button busy={busy} onClick={async () => { setBusy(true); try { await ok(api.POST("/api/v1/families/invitations/accept", { body: { token: token! } })); sessionStorage.removeItem("elora-invite"); router.replace("/tree"); } catch (e) { sessionStorage.removeItem("elora-invite"); setError(say(e)); } }}>Join family</Button>
      <Button tone="quiet" onClick={() => { sessionStorage.removeItem("elora-invite"); router.replace("/"); }}>Not now</Button>
    </div>
  );
}
