"use client";
import { ThemeButton } from "@/components/theme-button";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Rehearsal } from "@/components/rehearsal";
import { Rehearsals, RehearseForm } from "@/components/rehearse-form";
import { Avatar, Empty, Loaded } from "@/components/ui";
import { api, ok, useMe } from "@/lib/data";
export default function ChatRehearsePage() { return <Suspense><ChatRehearse /></Suspense>; }
/** Rehearsing lives beside the real chat with the same person, and looks different so the two are never confused. */
function ChatRehearse() {
  const { id } = useParams<{ id: string }>(), session = useSearchParams().get("session"), router = useRouter(), me = useMe().data!, base = `/messages/${id}/rehearse`;
  const q = useQuery({ queryKey: ["conversations", id], queryFn: () => ok(api.GET("/api/v1/conversations/{conversation_id}", { params: { path: { conversation_id: id } } })) });
  const other = q.data?.type === "DIRECT" ? q.data.members.find((m) => m.user.id !== me.id)?.user : undefined, first = other?.name.split(" ")[0];
  return (
    <div className="flex h-dvh min-w-0 flex-col lg:h-[calc(100dvh-var(--top)-var(--dock))]">
      <header className="flex items-center gap-3 border-b border-line px-3 py-2 sm:px-5"><Link href={session ? base : `/messages/${id}`} aria-label={session ? "Back to rehearsals" : "Back to the chat"} className="-ml-1 grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken"><ChevronLeft aria-hidden /></Link>{other && <Avatar id={other.id} name={other.name} url={other.avatar_url} size={42} />}<div className="min-w-0 py-1"><h1 className="truncate text-[1.25rem] leading-tight">Rehearse{first && ` for ${first}`}</h1><p className="truncate text-[0.93rem] leading-tight text-muted">{first ? `Only you see this. Nothing is sent to ${first}.` : "Only you see this."}</p></div><ThemeButton className="ml-auto max-lg:hidden" /></header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6"><div className="mx-auto max-w-2xl lg:mx-0">
        <Loaded query={q}>{() => !other ? <Empty title="Rehearse in a one-to-one chat">Open your chat with the person you want to talk to.</Empty> : session ? <Rehearsal key={session} id={session} again={base} pane /> : <div className="grid gap-9"><RehearseForm person={other.person_id} name={other.name} onStart={(s) => router.push(`${base}?session=${s}`)} /><Rehearsals person={other.person_id} href={(s) => `${base}?session=${s}`} /></div>}</Loaded>
      </div></div>
    </div>
  );
}
