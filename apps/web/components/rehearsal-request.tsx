"use client";
import type { Message } from "@elora/shared-types";
import { AudioLines } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api, ok, useAct } from "@/lib/data";
import { clock, fullDate } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { ReadAloud } from "./read-aloud";
import { Button, buttonClass } from "./ui";
interface Asked { consent_id?: string; status?: string; expires_at?: string }
/** The question "may I use a copy of your voice?", and its answer, where both people can see them. */
export function RehearsalRequest({ m, onDelete }: { m: Message; onDelete: () => void }) {
  const t = useT(), d = m.data as Asked, id = d.consent_id ?? "", at = { params: { path: { consent_id: id } } }, refresh = [["messages", m.conversation_id], ["rehearsal-voice"], ["consents"]], name = m.sender?.name.split(" ")[0] ?? "They", [answering, setAnswering] = useState(false);
  const no = useAct(() => ok(api.POST("/api/v1/rehearsal-voice/{consent_id}/decline", at)), { refresh }), stop = useAct(() => ok(api.POST("/api/v1/rehearsal-voice/{consent_id}/stop", at)), { refresh });
  const open = d.status === "PENDING", yes = d.status === "ACTIVE";
  const said = m.mine
    ? open ? "You asked to rehearse with an AI copy of their voice. Waiting for their answer." : yes ? `They said yes. You can rehearse in their voice until ${fullDate(d.expires_at!)}.` : d.status === "REJECTED" ? "They'd rather not share their voice right now." : d.status === "REVOKED" ? "Their voice is no longer shared with you." : "This request has ended."
    : open ? t("{name} would like to rehearse a talk with you, and asks to use an AI copy of your voice for it.").replaceAll("{name}", name) : yes ? `${name} can rehearse with an AI copy of your voice until ${fullDate(d.expires_at!)}.` : d.status === "REJECTED" ? "You said no to this." : d.status === "REVOKED" ? "You stopped sharing your voice." : "This request has ended.";
  return (
    <div id={`m${m.seq}`} role="group" aria-label="Rehearsal request" className="mx-auto my-3 grid w-full max-w-md gap-3 rounded-card border border-line bg-surface p-4">
      <div className="flex items-start gap-3"><AudioLines className="mt-0.5 size-5.5 shrink-0 text-primary" aria-hidden /><div className="min-w-0"><p className="font-semibold leading-snug">{t("Rehearsal request")}</p><p>{said}</p></div><time className="ml-auto shrink-0 text-[0.85rem] text-muted" dateTime={m.created_at}>{clock(m.created_at)}</time></div>
      {(open || yes) && <div className="flex flex-wrap gap-2 pl-8.5">
        {!m.mine && open && <><Button size="sm" onClick={() => setAnswering(true)}>See what this means</Button><Button size="sm" tone="quiet" busy={no.isPending} onClick={() => no.mutate()}>Not now</Button></>}
        {!m.mine && yes && <Button size="sm" tone="soft" busy={stop.isPending} onClick={() => stop.mutate()}>Stop sharing my voice</Button>}
        {m.mine && yes && <Link href={`/messages/${m.conversation_id}/rehearse`} className={buttonClass("primary", "sm")}>Rehearse</Link>}
        {m.mine && open && <Button size="sm" tone="quiet" onClick={onDelete}>Take back the request</Button>}</div>}
      {answering && <ReadAloud title="Let {name} rehearse with your voice?" points={POINTS} note="You won't see what {name} rehearses. Saying no is fine too." action="Share my voice" done="Your voice is shared" name={name} refresh={refresh} onClose={() => setAnswering(false)}
        sentence={(language) => ok(api.POST("/api/v1/rehearsal-voice/{consent_id}/phrase", { ...at, body: { language } }))} accept={(media_id) => ok(api.POST("/api/v1/rehearsal-voice/{consent_id}/accept", { ...at, body: { media_id, i_consent: true } }))} />}
    </div>
  );
}
const POINTS = ["{name} practises a talk with a computer that plays you, and hears it in a copy of your voice.", "It is always marked as simulated, and only {name} can use it. It can't be used in calls or messages.", "To make it, your recording is sent to Sarvam AI each time a line is spoken. Elora keeps the recording encrypted.", "It ends after 90 days, or as soon as you tap Stop sharing my voice in this chat."];
