"use client";
import { standing } from "@elora/core";
import { tidyUsername } from "@elora/validation";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { FriendRow, MyUsername, useFriendAct } from "@/components/friends";
import { Avatar, Button, Empty, Input, Loaded, Page, Skeleton, SkeletonList } from "@/components/ui";
import { api, ok, useFriends, useMe } from "@/lib/data";
import { useT } from "@/lib/i18n";
export default function FriendsPage() {
  const me = useMe().data!, t = useT(), q = useFriends(), act = useFriendAct(), [text, setText] = useState(""), [who, setWho] = useState("");
  const found = useQuery({ queryKey: ["search", "people", who], enabled: who.length > 1, queryFn: () => ok(api.GET("/api/v1/relationships/search", { params: { query: { q: who } } })) });
  const head = "mb-1 text-[1.3rem]", busy = (id: string) => act.isPending && act.variables?.id === id;
  return (
    <Page title="Friends" intro="People outside your family. Friends can message and call each other, but don't see each other's family posts or tree.">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-9">
        <section aria-label={t("Your username")}><h2 className={head}>{t("Your username")}</h2><MyUsername name={me.username} className="text-[1.15rem] font-semibold" /><p className="text-muted">Give it to someone who wants to find you. <Link href="/settings" className="font-semibold text-primary">Change it</Link> or <Link href="/settings?view=privacy" className="font-semibold text-primary">choose who can find you</Link>.</p></section>
        <section aria-label="Find a friend"><form className="flex max-w-[36rem] gap-2" onSubmit={(e) => { e.preventDefault(); setWho(tidyUsername(text)); }}><Input type="search" aria-label="Their username" placeholder="Their username" value={text} maxLength={40} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setText(e.target.value)} className="flex-1" /><Button type="submit" disabled={tidyUsername(text).length < 2}>Find</Button></form>
          <div aria-live="polite">{who.length > 1 && <Loaded query={found} loading={<Skeleton className="mt-3 h-16" />}>{(l) => l.length ? <ul className="mt-3">{l.map((d) => <li key={d.person.id}><Link href={`/people/${d.person.id}`} className="flex items-center gap-3 rounded-control p-2.5 hover:bg-sunken"><Avatar id={d.person.id} name={d.person.name} url={d.person.avatar_url} /><span className="min-w-0"><span className="block truncate font-semibold">{d.person.name}</span><span className="block truncate text-muted">{standing(d)}</span></span></Link></li>)}</ul> : <p className="mt-3 text-muted">Nobody can be found as "{who}". Check the whole username with them. They may also have chosen not to be found.</p>}</Loaded>}</div></section>
        <Loaded query={q} loading={<SkeletonList n={3} />}>{({ friends, incoming, outgoing }) => <>
          {incoming.length > 0 && <section aria-label={t("Friend requests")}><h2 className={head}>{t("Friend requests")}</h2><ul className="grid gap-x-8 lg:grid-cols-2">{incoming.map((f) => <FriendRow key={f.user.id} f={f}><span className="flex gap-2"><Button size="sm" busy={busy(f.user.id)} onClick={() => act.mutate({ id: f.user.id, act: "accept" })}>Accept</Button><Button size="sm" tone="soft" disabled={busy(f.user.id)} onClick={() => act.mutate({ id: f.user.id, act: "decline" })}>Decline</Button></span></FriendRow>)}</ul></section>}
          <section aria-label={t("Your friends")}><h2 className={head}>{t("Your friends")}</h2>{friends.length ? <ul className="grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3">{friends.map((f) => <FriendRow key={f.user.id} f={f} />)}</ul> : <Empty title="No friends here yet">Find someone by their username, or give them yours.</Empty>}</section>
          {outgoing.length > 0 && <section aria-label={t("Waiting for an answer")}><h2 className={head}>{t("Waiting for an answer")}</h2><ul className="grid gap-x-8 lg:grid-cols-2">{outgoing.map((f) => <FriendRow key={f.user.id} f={f}><Button size="sm" tone="soft" busy={busy(f.user.id)} onClick={() => act.mutate({ id: f.user.id, act: "remove" })}>Cancel request</Button></FriendRow>)}</ul></section>}
        </>}</Loaded>
      </div>
    </Page>
  );
}
