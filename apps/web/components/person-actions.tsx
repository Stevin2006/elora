"use client";
import type { PersonCard } from "@elora/shared-types";
import { MessageCircle, Phone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { openDirect, useAct, useMe } from "@/lib/data";
import { CallSheet } from "./call";
import { Button } from "./ui";
export function PersonActions({ person, className }: { person: PersonCard; className?: string }) {
  const router = useRouter(), me = useMe().data, [calling, setCalling] = useState(false);
  const chat = useAct(() => openDirect(person.user_id!), { refresh: [["conversations"]], onDone: (c) => router.push(`/messages/${c.id}`) });
  if (!person.user_id || person.user_id === me?.id) return null;
  return <div className={`flex gap-3 ${className ?? ""}`}><Button icon={Phone} className="flex-1" onClick={() => setCalling(true)}>Call</Button><Button icon={MessageCircle} tone="soft" className="flex-1" busy={chat.isPending} onClick={() => chat.mutate()}>Message</Button><CallSheet open={calling} onClose={() => setCalling(false)} user={{ id: person.user_id, name: person.name, person_id: person.id }} /></div>;
}
