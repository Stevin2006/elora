import Link from "next/link";
import { Kolam } from "@/components/kolam";
export default function NotFound() {
  return <main className="grid min-h-dvh place-content-center justify-items-center gap-4 p-6 text-center"><Kolam size={80} weight={3.5} /><h1 className="text-3xl">This page isn't here</h1><p className="text-muted">It may have been deleted, or it was never shared with you.</p><Link href="/" className="font-semibold text-primary underline underline-offset-4">Go home</Link></main>;
}
