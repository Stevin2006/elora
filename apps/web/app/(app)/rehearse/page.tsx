"use client";
import { useRouter } from "next/navigation";
import { Rehearsals, RehearseForm } from "@/components/rehearse-form";
import { Page } from "@/components/ui";
/** For someone who has no chat to rehearse in: a relative who isn't on Elora, or nobody in particular. */
export default function RehearsePage() {
  const router = useRouter();
  return <Page title="Rehearse" intro="Say the hard thing here first, and hear how it might land. To rehearse with someone on Elora, open your chat with them."><div className="grid gap-9"><RehearseForm onStart={(id) => router.push(`/rehearse/${id}`)} /><Rehearsals href={(id) => `/rehearse/${id}`} /></div></Page>;
}
