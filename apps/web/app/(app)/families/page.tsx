"use client";
import { useQueries } from "@tanstack/react-query";
import { ChevronRight, Link2, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FamilyRequests } from "@/components/family-requests";
import { FamilyForm } from "@/components/create-family";
import { Badge, Button, Empty, Field, Input, Loaded, LoadFailed, Page, SkeletonList } from "@/components/ui";
import { api, ok, useAct, useFamilies } from "@/lib/data";
import { fullDate } from "@/lib/format";
import { useView } from "@/lib/nav";
import { problem } from "@/lib/problem";
export default function FamiliesPage() {
  const q = useFamilies(), router = useRouter(), [open, setOpen] = useState(false), view = useView();
  return (
    <Page title={view === "invitations" ? "Invitations" : "Families"} intro={view === "invitations" ? "Requests to join a family, and the links you've sent." : "You can belong to several families, like your mother's side and your father's. Each keeps its own posts and chat."} actions={view !== "invitations" && <Button icon={Plus} onClick={() => setOpen(true)}>New family</Button>}>
      {view === "invitations" ? <><FamilyRequests /><Invitations /></> : <Loaded query={q}>{(list) => list.length ? <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{list.map((f, i) => <li key={f.id} className="rise" style={{ "--i": i } as React.CSSProperties}><Link href={`/families/${f.id}`} className="card flex items-center gap-4 p-5 transition-colors hover:bg-sunken"><span className="min-w-0 flex-1"><span className="flex items-center gap-2.5"><span className="display text-[1.3rem]">{f.name}</span>{f.role === "ADMIN" && <Badge>Admin</Badge>}</span>{f.description && <span className="block text-muted">{f.description}</span>}<span className="text-muted">{f.member_count} {f.member_count === 1 ? "person" : "people"}</span></span><ChevronRight className="text-muted" aria-hidden /></Link></li>)}</ul> : <Empty title="Start with one family" action={<Button onClick={() => setOpen(true)}>Create a family</Button>}>Create one and invite people, or open an invitation link someone sent you.</Empty>}</Loaded>}
      <FamilyForm open={open || view === "new"} onClose={() => { setOpen(false); if (view === "new") router.replace("/families"); }} onDone={(f) => router.push(`/families/${f.id}`)} />
    </Page>
  );
}
/** Opening an invitation someone sent, and the ones you've handed out as an admin. */
function Invitations() {
  const router = useRouter(), [link, setLink] = useState(""), run = (useFamilies().data ?? []).filter((f) => f.role === "ADMIN");
  const lists = useQueries({ queries: run.map((f) => ({ queryKey: ["family", f.id, "invites"], queryFn: () => ok(api.GET("/api/v1/families/{family_id}/invitations", { params: { path: { family_id: f.id } } })) })) });
  const close = useAct((v: { family_id: string; invitation_id: string }) => ok(api.DELETE("/api/v1/families/{family_id}/invitations/{invitation_id}", { params: { path: v } })), { refresh: run.map((f) => ["family", f.id, "invites"]), done: "Invitation closed" });
  const rows = run.flatMap((f, i) => (lists[i]?.data ?? []).map((x) => ({ ...x, family: f }))), bad = lists.find((l) => l.error);
  const open = () => { const token = link.trim().split("#").pop()!.trim(); if (token.length < 20 || /\s|\//.test(token)) problem("That doesn't look like an Elora invitation. Copy the whole link and paste it again."); else router.push(`/join#${token}`); };
  return (
    <div className="grid gap-9">
      <form className="max-w-[36rem]" onSubmit={(e) => { e.preventDefault(); open(); }}><h2 className="mb-1 text-[1.3rem]">Join a family</h2><Field label="Paste the link you were sent">{(p) => <div className="flex gap-2"><Input {...p} value={link} onChange={(e) => setLink(e.target.value)} autoComplete="off" /><Button type="submit" disabled={!link.trim()}>Open</Button></div>}</Field></form>
      <section aria-label="Invitations you've sent"><h2 className="mb-2 text-[1.3rem]">Invitations you've sent</h2>
        {bad ? <LoadFailed error={bad.error as Error} retry={() => void bad.refetch()} /> : lists.some((l) => l.isLoading) ? <SkeletonList n={2} /> : rows.length ? <ul className="grid gap-x-8 gap-y-1 lg:grid-cols-2">{rows.map((i) => <li key={i.id} className="flex items-center gap-3 rounded-control py-2"><Link2 className="size-5 shrink-0 text-muted" aria-hidden /><span className="min-w-0 flex-1"><span className="block font-semibold">{i.person_name ?? i.contact ?? "Anyone with the link"}</span><span className="text-muted">{i.family.name} · used {i.uses} of {i.max_uses} · closes {fullDate(i.expires_at)}</span></span><Button size="sm" tone="soft" onClick={() => close.mutate({ family_id: i.family.id, invitation_id: i.id })}>Close</Button></li>)}</ul>
          : <p className="text-muted">{run.length ? "None are open. To invite someone, open a family and choose Invite." : "Only a family's admins can see its open invitations."}</p>}</section>
    </div>
  );
}
