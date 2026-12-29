"use client";
import { byCloseness } from "@elora/core";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { RelationshipPath } from "@/components/relationship";
import { Avatar, Badge, buttonClass, Dialog, Empty, Input, Loaded, Page, Skeleton, SkeletonList } from "@/components/ui";
import { api, ok, useMe, useTree } from "@/lib/data";
/** Finds out how someone is related to you, including people outside your families who agreed to be found. */
export default function DiscoverPage() {
  const me = useMe().data!, tree = useTree().data, [text, setText] = useState(""), [q, setQ] = useState(""), [who, setWho] = useState<string | null>(null);
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 250); return () => clearTimeout(t); }, [text]);
  const on = q.length > 1, found = useQuery({ queryKey: ["search", "people", q], enabled: on, placeholderData: keepPreviousData, queryFn: () => ok(api.GET("/api/v1/relationships/search", { params: { query: { q } } })) });
  const detail = useQuery({ queryKey: ["person", who], enabled: !!who, queryFn: () => ok(api.GET("/api/v1/relationships/with/{person_id}", { params: { path: { person_id: who! } } })) });
  const wider = byCloseness(tree).filter((n) => n.id !== me.person_id && n.relationship).reverse().slice(0, 12);
  const row = (p: { id: string; name: string; avatar_url?: string | null; is_deceased: boolean }, how: string, outside = false) => <li key={p.id}><button type="button" onClick={() => setWho(p.id)} className="flex w-full items-center gap-3 rounded-control p-2.5 text-left hover:bg-sunken"><Avatar id={p.id} name={p.name} url={p.avatar_url} faded={p.is_deceased} /><span className="min-w-0 flex-1"><span className="flex items-center gap-2"><span className="truncate font-semibold">{p.name}</span>{outside && <Badge>Outside your families</Badge>}</span><span className="block truncate text-muted">{how}</span></span></button></li>;
  return (
    <Page title="Discover relations" intro="See how you're related to someone, one step at a time. You can also find relatives outside your families, if they've agreed to be found.">
      <div className="relative max-w-[36rem]"><Search className="absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden /><Input type="search" aria-label="Find a relative by name" placeholder="A relative's name" value={text} maxLength={60} onChange={(e) => setText(e.target.value)} className="min-h-13 pl-12 text-[1.1rem]" /></div>
      <div className="mt-6" aria-live="polite">
        {on ? <Loaded query={found} loading={<SkeletonList n={3} />}>{(all) => { const l = all.filter((d) => d.in_my_networks || d.relationships.length); return l.length ? <ul className="grid gap-0.5 sm:grid-cols-2 xl:grid-cols-3">{l.map((d) => row(d.person, d.relationships[0]?.explanation ?? "In your families, but not linked to you on the tree yet", !d.in_my_networks))}</ul> : <Empty title={`No relative called "${q}"`}>Someone outside your families only appears if they've allowed it and the tree connects you.</Empty>; }}</Loaded>
          : !tree ? <SkeletonList n={4} /> : wider.length ? <section aria-label="Your relatives"><h2 className="mb-2 text-[1.25rem]">Your relatives</h2><ul className="grid gap-0.5 sm:grid-cols-2 xl:grid-cols-3">{wider.map((n) => row(n, n.relationship!.label))}</ul></section>
          : <Empty title="No one to discover yet" action={<Link href="/tree" className={buttonClass()}>Open the tree</Link>}>Add your parents, siblings and children to the tree, and Elora works out how everyone else is related.</Empty>}
      </div>
      {who && <Dialog open onClose={() => setWho(null)} title={detail.data?.person.name ?? "How you're related"}><Loaded query={detail} loading={<Skeleton className="h-40" />}>{({ person: p, relationships }) => <div className="grid grid-cols-[minmax(0,1fr)] gap-5">{relationships.length ? relationships.map((r, i) => <RelationshipPath key={i} r={r} />) : <p>There's no link between you on the tree yet.</p>}
        <div className="flex flex-wrap gap-2"><Link href={`/people/${p.id}`} className={buttonClass()}>Open profile</Link>{tree?.nodes.some((n) => n.id === p.id) && <Link href={`/tree?person=${p.id}`} className={buttonClass("soft")}>Show on the tree</Link>}</div></div>}</Loaded></Dialog>}
    </Page>
  );
}
