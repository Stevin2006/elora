"use client";
import { Button } from "@/components/ui";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="grid min-h-dvh place-content-center justify-items-center gap-4 p-6 text-center"><h1 className="text-3xl">Something broke on this page</h1><p className="text-muted">Your messages and posts are safe. Loading it again usually helps.</p><Button onClick={reset}>Load again</Button></main>;
}
