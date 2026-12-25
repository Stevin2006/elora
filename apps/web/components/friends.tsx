"use client";
import { mutualNames, mutuals } from "@elora/core";
import type { FriendCard, Profile } from "@elora/shared-types";
import { tidyUsername, usernameProblem } from "@elora/validation";
import { Check, Copy, UserPlus, X } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { api, failed, ok, useAct } from "@/lib/data";
import { useT } from "@/lib/i18n";
import { Avatar, Button, Field, IconButton, Input } from "./ui";

type Act = "ask" | "accept" | "decline" | "remove";
export const useFriendAct = () => useAct(async ({ id, act }: { id: string; act: Act }): Promise<unknown> => {
  const at = { params: { path: { user_id: id } } };
  if (act === "ask") return ok(api.PUT("/api/v1/friends/{user_id}", at));
  if (act === "accept") return ok(api.POST("/api/v1/friends/{user_id}/accept", at));
  if (act === "decline") return ok(api.POST("/api/v1/friends/{user_id}/decline", at));
  return ok(api.DELETE("/api/v1/friends/{user_id}", at));
}, { refresh: [["friends"], ["person"], ["search", "people"], ["conversations"], ["notifications"]] });

/** Where the two of us stand, and the one step that comes next. Family members don't need any of this. */
export function FriendStep({ profile }: { profile: Profile }) {
  const act = useFriendAct(), id = profile.person.user_id!, state = profile.friendship, first = profile.person.name.split(" ")[0]!;
  const go = (what: Act) => () => act.mutate({ id, act: what }), related = profile.relationships.length > 0;
  if (state === "INCOMING") return <div className="grid gap-3"><p>{first} wants to be your friend. If you accept, you can message and call each other.</p><div className="flex gap-3"><Button icon={Check} className="flex-1" busy={act.isPending} onClick={go("accept")}>Accept as friend</Button><Button tone="soft" className="flex-1" disabled={act.isPending} onClick={go("decline")}>Decline</Button></div></div>;
  if (profile.in_my_networks || state === "FRIENDS") return null;
  if (state === "REQUESTED") return <div className="grid gap-3"><p>You've asked {first} to be friends. You can message and call once they accept.</p><Button tone="soft" icon={X} className="w-full sm:w-fit" busy={act.isPending} onClick={go("remove")}>Cancel request</Button></div>;
  return <div className="grid gap-3"><p className="text-muted">{related ? "You're related, but not in a family together on Elora. As friends you can message and call each other." : "As friends you can message and call each other."} Neither of you sees the other's family posts or tree.</p>{profile.can_ask && <Button icon={UserPlus} className="w-full sm:w-fit" busy={act.isPending} onClick={go("ask")}>Add friend</Button>}</div>;
}
export function MutualFriends({ people }: { people: Profile["mutual_friends"] }) {
  if (!people.length) return null;
  return <section aria-label="Mutual friends"><h2 className="mb-2 text-[1.2rem]">{mutuals(people.length)}</h2><p className="sr-only">{mutualNames(people.map((p) => p.name))}</p><ul className="flex gap-4 overflow-x-auto pb-1">{people.map((p) => <li key={p.id}><Link href={`/people/${p.person_id}`} className="grid w-16 justify-items-start gap-1 rounded-control text-center"><Avatar id={p.id} name={p.name} url={p.avatar_url} size={56} /><span className="w-14 truncate font-medium">{p.name.split(" ")[0]}</span></Link></li>)}</ul></section>;
}
export function FriendRow({ f, children }: { f: FriendCard; children?: ReactNode }) {
  const about = [f.user.relationship ? `Your ${f.user.relationship.label}` : `@${f.username}`, mutuals(f.mutual_count)].filter(Boolean).join(" · ");
  return <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2"><Link href={`/people/${f.user.person_id}`} className="flex min-w-48 flex-1 items-center gap-3 rounded-control py-0.5"><Avatar id={f.user.id} name={f.user.name} url={f.user.avatar_url} /><span className="min-w-0"><span className="block truncate font-semibold">{f.user.name}</span><span className="block truncate text-muted">{about}</span></span></Link>{children}</li>;
}
export function MyUsername({ name, className }: { name: string; className?: string }) {
  const t = useT(), copy = () => void navigator.clipboard.writeText(`@${name}`).then(() => toast.success("Copied"), failed);
  return <p className={className}><span className="sr-only">{t("Your username")}: </span><span className="inline-flex items-center gap-1"><span className="[overflow-wrap:anywhere]">@{name}</span><IconButton label="Copy your username" icon={Copy} onClick={copy} /></span></p>;
}
/** Says what's wrong only once there's something to say; whether it's taken is for the server to answer. */
export function UsernameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const wrong = value ? usernameProblem(value) : null;
  return <Field label="Username" hint="People outside your family find you by this. Share it with friends." error={wrong ?? undefined}>{(p) => <Input {...p} required value={value} maxLength={31} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => onChange(tidyUsername(e.target.value))} />}</Field>;
}
