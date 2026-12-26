"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { TryDemo } from "@/components/demo";
import { buttonClass } from "@/components/ui";
import { accessToken } from "@/lib/session";
export default function Welcome() {
  const router = useRouter();
  useEffect(() => { accessToken().then((t) => { if (t) router.replace("/"); }).catch(() => null); }, [router]);
  return (
    <div className="grid gap-5">
      <h1 className="rise text-[2.9rem]">Closer hearts. Timeless bonds.</h1>
      <p className="rise text-lg text-muted" style={{ "--i": 1 } as React.CSSProperties}>A private home for your family: the tree, the news, the calls, and the stories worth keeping. April helps you remember what matters to them.</p>
      <div className="rise mt-4 grid gap-3" style={{ "--i": 2 } as React.CSSProperties}><Link href="/signup" className={buttonClass()}>Create your account</Link><Link href="/signin" className={buttonClass("soft")}>Sign in</Link></div>
      <TryDemo />
      <p className="text-muted">Got an invitation link? Open it and we'll bring you straight to your family.</p>
    </div>
  );
}
