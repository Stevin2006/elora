"use client";
import type { FamilyMember } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { Copy, Ellipsis, Link2, MessageCircle, Network, Pencil, Shield, Trash2, UserMinus, UserPlus } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AddRelative } from "@/components/add-relative";
import { FamilyForm } from "@/components/create-family";
import { EditPerson } from "@/components/edit-person";
import { Confirm } from "@/components/post";
import { Avatar, Badge, Button, buttonClass, Dialog, Field, IconButton, Input, Loaded, Menu, Page, Select } from "@/components/ui";
import { api, ok, useAct, useFamilies, useMe } from "@/lib/data";
import { fullDate } from "@/lib/format";
export default function FamilyPage() {
  const { id } = useParams<{ id: string }>(), router = useRouter(), me = useMe().data!, at = { params: { path: { family_id: id } } };
  const fam = useFamilies().data?.find((f) => f.id === id), admin = fam?.role === "ADMIN";
  const members = useQuery({ queryKey: ["family", id, "members"], queryFn: () => ok(api.GET("/api/v1/families/{family_id}/members", at)) });
  const invites = useQuery({ queryKey: ["family", id, "invites"], enabled: admin, queryFn: () => ok(api.GET("/api/v1/families/{family_id}/invitations", at)) });
  const [invite, setInvite] = useState<{ person?: FamilyMember["person"] } | null>(null), [edit, setEdit] = useState(false), [adding, setAdding] = useState(false), [leaving, setLeaving] = useState<FamilyMember | null>(null), [editing, setEditing] = useState<FamilyMember | null>(null);
  const role = useAct((v: { p: string; role: "ADMIN" | "MEMBER" }) => ok(api.PUT("/api/v1/families/{family_id}/members/{person_id}/role", { params: { path: { family_id: id, person_id: v.p } }, body: { role: v.role } })), { refresh: [["family", id]] });
  const remove = useAct((p: string) => ok(api.DELETE("/api/v1/families/{family_id}/members/{person_id}", { params: { path: { family_id: id, person_id: p } } })), { refresh: [["family", id], ["families"], ["tree"], ["conversations"]], onDone: () => { if (leaving?.person.user_id === me.id) router.push("/families"); setLeaving(null); } });
  const close = useAct((invitation_id: string) => ok(api.DELETE("/api/v1/families/{family_id}/invitations/{invitation_id}", { params: { path: { family_id: id, invitation_id } } })), { refresh: [["family", id, "invites"]], done: "Invitation closed" });
  const mine = members.data?.find((m) => m.person.user_id === me.id);
  return (
    <Page title={fam?.name ?? "Family"} back="/families" intro={fam?.description} actions={<Menu trigger={<IconButton label="Family options" icon={Ellipsis} />} items={[admin && { label: "Edit family", icon: Pencil, onSelect: () => setEdit(true) }, mine && { label: "Leave family", icon: UserMinus, danger: true, onSelect: () => setLeaving(mine) }]} />}>
      <div className="mb-7 flex flex-wrap gap-3"><Button icon={UserPlus} onClick={() => setInvite({})}>Invite</Button><Button tone="soft" icon={UserPlus} onClick={() => setAdding(true)}>Add a relative</Button><Link href={`/tree?family=${id}`} className={buttonClass("soft")}><Network className="size-5" aria-hidden />Tree</Link>{fam && <Link href={`/messages/${fam.conversation_id}`} className={buttonClass("soft")}><MessageCircle className="size-5" aria-hidden />Family chat</Link>}</div>
      <Loaded query={members}>{(list) => <ul className="grid gap-x-8 gap-y-1 lg:grid-cols-2 2xl:grid-cols-3" aria-label="Members">{list.map((m) => <li key={m.person.id} className="flex items-center gap-3 rounded-control p-2 hover:bg-sunken">
        <Link href={`/people/${m.person.id}`} className="flex min-w-0 flex-1 items-center gap-3"><Avatar id={m.person.id} name={m.person.name} url={m.person.avatar_url} size={48} faded={m.person.is_deceased} /><span className="min-w-0"><span className="flex items-center gap-2 font-semibold"><span className="truncate">{m.person.name}</span>{m.role === "ADMIN" && <Badge>Admin</Badge>}</span><span className="block text-muted">{m.person.user_id === me.id ? "You" : m.person.relationship ? `Your ${m.person.relationship.label}` : m.person.is_deceased ? "In loving memory" : "Not linked to you in the tree yet"}</span></span></Link>
        {!m.person.claimed && !m.person.is_deceased && <Button size="sm" tone="soft" onClick={() => setInvite({ person: m.person })}>Invite</Button>}
        {admin && m.person.user_id !== me.id && <Menu trigger={<IconButton label={`Options for ${m.person.name}`} icon={Ellipsis} />} items={[m.person.claimed && { label: m.role === "ADMIN" ? "Make a regular member" : "Make an admin", icon: Shield, onSelect: () => role.mutate({ p: m.person.id, role: m.role === "ADMIN" ? "MEMBER" : "ADMIN" }) }, !m.person.claimed && { label: "Edit details", icon: Pencil, onSelect: () => setEditing(m) }, { label: "Remove from family", icon: Trash2, danger: true, onSelect: () => setLeaving(m) }]} />}</li>)}</ul>}</Loaded>
      {admin && !!invites.data?.length && <section aria-label="Open invitations" className="mt-8"><h2 className="mb-2 text-[1.2rem]">Open invitations</h2><ul className="grid gap-x-8 gap-y-1 lg:grid-cols-2">{invites.data.map((i) => <li key={i.id} className="flex items-center gap-3 rounded-control p-2"><Link2 className="size-5 text-muted" aria-hidden /><span className="min-w-0 flex-1">{i.person_name ?? i.contact ?? "Anyone with the link"}<span className="block text-[0.95rem] text-muted">Used {i.uses} of {i.max_uses}. Closes {fullDate(i.expires_at)}</span></span><Button size="sm" tone="danger" onClick={() => close.mutate(i.id)}>Close</Button></li>)}</ul></section>}
      {invite && <Invite family={id} person={invite.person} onClose={() => { setInvite(null); void invites.refetch(); }} />}
      {editing && <EditPerson family={id} person={editing.person} onClose={() => setEditing(null)} />}
      {fam && edit && <FamilyForm open family={fam} onClose={() => setEdit(false)} />}<AddRelative open={adding} onClose={() => setAdding(false)} familyId={id} />
      <Confirm open={!!leaving} onClose={() => setLeaving(null)} title={leaving?.person.user_id === me.id ? `Leave ${fam?.name}?` : `Remove ${leaving?.person.name}?`} text={leaving?.person.user_id === me.id ? "You'll lose access to this family's posts, chat and stories right away. Someone can invite you back." : "They lose access to this family's posts, chat and stories right away."} action={leaving?.person.user_id === me.id ? "Leave family" : "Remove"} busy={remove.isPending} onYes={() => remove.mutate(leaving!.person.id)} />
    </Page>
  );
}
function Invite({ family, person, onClose }: { family: string; person?: FamilyMember["person"]; onClose: () => void }) {
  const [contact, setContact] = useState(""), [uses, setUses] = useState(1), [made, setMade] = useState<{ link: string; until: string } | null>(null);
  const make = useAct(() => ok(api.POST("/api/v1/families/{family_id}/invitations", { params: { path: { family_id: family } }, body: { person_id: person?.id ?? null, contact: contact.trim() || null, max_uses: person || contact ? 1 : uses, expires_in_days: 7 } })), { onDone: (r) => setMade({ link: `${location.origin}/join#${r.token}`, until: r.expires_at }) });
  return (
    <Dialog open onClose={onClose} title={person ? `Invite ${person.name}` : "Invite someone"} description={person ? "When they join, they take over this place in the tree." : undefined}>
      {made ? <div className="grid gap-4"><p>Send this link to them. It works until {fullDate(made.until)}.</p><Input readOnly aria-label="Invitation link" value={made.link} onFocus={(e) => e.target.select()} /><Button icon={Copy} onClick={async () => { if (navigator.share) return void navigator.share({ title: "Join our family on Elora", url: made.link }).catch(() => null); await navigator.clipboard.writeText(made.link); toast.success("Link copied"); }}>Share link</Button><p className="text-muted">Only send it to the person you mean. Anyone who has it can use it.</p></div>
        : <div className="grid gap-4"><Field label="Lock it to an email or phone" hint="Optional. Then only that verified account can use the link.">{(p) => <Input {...p} value={contact} onChange={(e) => setContact(e.target.value)} />}</Field>{!person && !contact && <Field label="How many people can use it">{(p) => <Select {...p} value={uses} onChange={(e) => setUses(+e.target.value)}>{[1, 5, 10, 25].map((n) => <option key={n}>{n}</option>)}</Select>}</Field>}<Button busy={make.isPending} onClick={() => make.mutate()}>Create link</Button></div>}
    </Dialog>
  );
}
