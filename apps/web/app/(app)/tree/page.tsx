"use client";
import { SubNav } from "@/components/sub-nav";
import { useView } from "@/lib/nav";
import { kinLines } from "@elora/core";
import type { TreeNode } from "@elora/shared-types";
import { useQuery } from "@tanstack/react-query";
import { ReactFlow, ReactFlowProvider, useReactFlow, useViewport, ViewportPortal, type Node, type NodeProps } from "@xyflow/react";
import { List, Maximize, Minus, Network, Plus, Search, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddRelative } from "@/components/add-relative";
import { PersonActions } from "@/components/person-actions";
import { RelationshipPath } from "@/components/relationship";
import { Avatar, Badge, Button, buttonClass, Empty, IconButton, Loaded, Select, Skeleton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { api, ok, useAct, useFamilies, useMe, useTree } from "@/lib/data";
import { useLang, useT } from "@/lib/i18n";
import { beyond, CARD, generationName, layout } from "@/lib/tree-layout";

type Data = { p: TreeNode; kin: string[]; me: boolean; selected: boolean; onPath: boolean; dim: boolean; hides: number; folded: boolean; toggle: (id: string) => void };
const PersonNode = memo(({ data: { p, kin, me, selected, onPath, dim, hides, folded, toggle } }: NodeProps<Node<Data>>) => (
  <div className="group grid content-start justify-items-center gap-1 text-center" style={{ width: CARD.w, height: CARD.h }}>
    <span className={cn("grid rounded-full p-1 ring-[3px] ring-transparent transition-[box-shadow,opacity] duration-300", dim && "opacity-35 [&_span]:text-transparent!", onPath && "ring-fill", selected && "ring-fill")}><Avatar id={p.id} name={p.name} url={p.avatar_url} size={76} faded={p.is_deceased} /></span>
    <span className={cn("line-clamp-2 max-w-full text-[1.02rem] leading-tight", dim ? "text-muted" : "font-semibold")}>{p.name}</span>
    {me ? <span className="rounded-md bg-fill px-2 py-1 text-[0.95rem] font-semibold leading-tight text-on-primary">You</span> : kin.length > 0 && <span className="grid max-w-full px-1 text-[0.95rem] leading-tight text-muted">{kin.map((k) => <span key={k}>{k}</span>)}</span>}
    {hides > 0 && <button type="button" aria-expanded={!folded} aria-label={folded ? `Show ${hides} more through ${p.name}` : `Fold ${hides} relatives beyond ${p.name}`} onClick={(e) => { e.stopPropagation(); toggle(p.id); }} className={cn("nodrag absolute right-3 top-0 grid h-8 min-w-8 place-items-center rounded-full px-1.5 text-[0.9rem] font-bold shadow-lift transition-opacity", !folded && !selected && "opacity-0 focus-visible:opacity-100 group-hover:opacity-100", folded ? "bg-turmeric text-[#2a1a00]" : "bg-surface text-muted ring-1 ring-line")}>{folded ? `+${hides}` : "−"}</button>}
  </div>));
PersonNode.displayName = "PersonNode";
const nodeTypes = { person: PersonNode };

export default function TreePage() { return <Suspense><ReactFlowProvider><TreeView /></ReactFlowProvider></Suspense>; }
function TreeView() {
  const t = useT(), lang = useLang(), params = useSearchParams(), router = useRouter(), families = useFamilies().data ?? [];
  const [family, setFamily] = useState(params.get("family") ?? ""), [side, setSide] = useState(""), view = useView() === "members" ? "list" : "tree", [folded, setFolded] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<string | null>(params.get("person")), [find, setFind] = useState(""), [adding, setAdding] = useState<string | true | null>(null);
  const q = useTree(family || undefined), flow = useReactFlow(), pane = useRef<HTMLDivElement>(null);
  const root = q.data?.root_person_id ?? null;
  const detail = useQuery({ queryKey: ["person", picked], enabled: !!picked, queryFn: () => ok(api.GET("/api/v1/relationships/with/{person_id}", { params: { path: { person_id: picked! } } })) });
  const path = useMemo(() => new Set(detail.data?.relationships[0]?.path.map((s) => s.person.id) ?? []), [detail.data]);
  const toggle = useCallback((id: string) => setFolded((f) => { const n = new Set(f); if (!n.delete(id)) n.add(id); return n; }), []);
  const base = useMemo(() => {
    const nodes = (q.data?.nodes ?? []).filter((n) => !side || !n.branch || n.branch === side), ids = new Set(nodes.map((n) => n.id));
    const edges = (q.data?.edges ?? []).filter((e) => ids.has(e.from_person_id) && ids.has(e.to_person_id));
    return { nodes, edges, behind: new Map(nodes.map((n) => [n.id, beyond(n.id, root, nodes, edges)])) };
  }, [q.data, side, root]);
  const shown = useMemo(() => { const gone = new Set([...folded].flatMap((id) => [...(base.behind.get(id) ?? [])])); return base.nodes.filter((n) => !gone.has(n.id)); }, [base, folded]);
  const plan = useMemo(() => layout(shown, base.edges, root), [shown, base, root]);
  const needle = find.trim().toLocaleLowerCase(), hits = useMemo(() => new Set(needle ? shown.filter((n) => `${n.name} ${n.relationship?.label ?? ""} ${n.relationship?.native_label ?? ""}`.toLocaleLowerCase().includes(needle)).map((n) => n.id) : []), [shown, needle]);
  const nodes = useMemo<Node<Data>[]>(() => {
    const by = new Map(shown.map((n) => [n.id, n]));
    return plan.placed.map(({ id, x, y }) => ({ id, type: "person", position: { x: x - CARD.w / 2, y }, draggable: false, connectable: false, ariaLabel: `${by.get(id)!.name}, ${id === root ? "you" : by.get(id)!.relationship?.label ?? "relative"}`,
      data: { p: by.get(id)!, kin: kinLines(by.get(id)!.relationship, lang), me: id === root, selected: id === picked, onPath: path.has(id), dim: needle ? !hits.has(id) : path.size > 0 && !path.has(id), hides: base.behind.get(id)!.size, folded: folded.has(id), toggle } }));
  }, [plan, shown, root, picked, path, needle, hits, base, folded, toggle, lang]);
  useEffect(() => { const p = plan.placed.find((x) => x.id === (picked ?? [...hits][0])); if (p && view === "tree") void flow.setCenter(p.x + (picked && window.innerWidth >= 1024 ? 210 : 0), p.y + (picked && window.innerWidth < 1024 ? 210 : 70), { zoom: Math.max(flow.getZoom(), 0.75), duration: 500 }); }, [picked, hits, plan, flow, view]);
  const left = Math.min(...plan.placed.map((p) => p.x)) - CARD.w / 2;
  const right = Math.max(...plan.placed.map((p) => p.x)) + CARD.w / 2, bottom = (plan.rows.at(-1)?.y ?? 0) + CARD.h;
  const you = plan.placed.find((p) => p.id === root) ?? plan.placed[0], youX = you?.x ?? 0, youY = you?.y ?? 0;
  const fit = useCallback((duration: number) => { if (Number.isFinite(left) && window.innerWidth < 640) { void flow.setCenter(youX, youY - 60, { zoom: 0.72, duration }); } else if (Number.isFinite(left)) { const box = pane.current!.getBoundingClientRect(), w = box.width - GUTTER - 24, zoom = Math.min(1, w / (right - left), (box.height - 32) / (bottom + 10)); void flow.setViewport({ zoom, x: GUTTER + 12 + (w - (right - left) * zoom) / 2 - left * zoom, y: (box.height - bottom * zoom) / 2 }, { duration }); } }, [flow, left, right, bottom, youX, youY]);
  return (
    <div className="relative flex h-[calc(100dvh-var(--top)-var(--dock))] flex-col">
      <header className="z-[9] flex flex-wrap items-center gap-2.5 px-4 py-3 sm:px-6 lg:pr-18 lg:pt-7">
        <h1 className="mr-auto text-[1.9rem] sm:text-[2.2rem]">{t("Family tree")}</h1>
        <div className="relative order-1 w-full sm:order-none sm:w-60"><Search className="absolute left-3.5 top-1/2 size-4.5 -translate-y-1/2 text-muted" aria-hidden /><input type="search" aria-label="Find someone in the tree" placeholder="Find someone" value={find} onChange={(e) => { setFind(e.target.value); setPicked(null); }} onKeyDown={(e) => { if (e.key === "Enter" && hits.size) setPicked([...hits][0]!); }} className="min-h-11 w-full rounded-control bg-sunken pl-10 pr-4 outline-none focus:ring-3 focus:ring-tint" /></div>
        <Select aria-label="Family" value={family} onChange={(e) => { setFamily(e.target.value); setPicked(null); setFolded(new Set()); }} className="w-auto max-w-44 max-sm:order-1 max-sm:min-w-0 max-sm:max-w-none max-sm:flex-1"><option value="">{t("All families")}</option>{families.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select>
        <Select aria-label="Side of the family" value={side} onChange={(e) => { setSide(e.target.value); setPicked(null); setFolded(new Set()); }} className="w-auto max-sm:order-1 max-sm:min-w-0 max-sm:flex-1"><option value="">Both sides</option><option value="MATERNAL">Mother's side</option><option value="PATERNAL">Father's side</option></Select>
        <Button icon={UserPlus} onClick={() => setAdding(true)} className="max-sm:px-3.5"><span className="max-sm:sr-only">Add relative</span></Button>
      </header>
      <SubNav className="shrink-0 px-4 sm:px-6" />
      <div ref={pane} className="relative min-h-0 flex-1">
        <Loaded query={q} loading={<div className="grid h-full place-items-center"><Skeleton className="h-2/3 w-2/3" /></div>}>{(tree) => !tree.nodes.length ? <Empty title="Your tree starts with you" action={<Link href="/families" className={buttonClass()}>Create a family</Link>}>Create a family, then add your parents, siblings and children.</Empty>
          : view === "list" ? <div className="h-full overflow-y-auto px-4 pb-8 pt-4 sm:px-6">{plan.rows.map((r) => <section key={r.generation} className="mb-6"><h2 className="mb-1.5 text-[1.15rem]">{generationName(r.generation)}</h2><ul className="grid gap-1 sm:grid-cols-2 xl:grid-cols-3">{shown.filter((n) => n.generation === r.generation && (!needle || hits.has(n.id))).map((n) => <li key={n.id}><button type="button" onClick={() => setPicked(n.id)} className={cn("flex w-full items-center gap-3 rounded-control p-2.5 text-left hover:bg-sunken", picked === n.id && "bg-tint")}><Avatar id={n.id} name={n.name} url={n.avatar_url} faded={n.is_deceased} /><span className="min-w-0"><span className="block truncate font-semibold">{n.name}</span><span className="block truncate text-muted">{n.id === root ? "You" : n.relationship?.label ?? "Not linked to you yet"}{n.relationship?.native_label && ` · ${n.relationship.native_label}`}</span></span></button></li>)}</ul></section>)}</div>
          : <ReactFlow nodes={nodes} edges={[]} nodeTypes={nodeTypes} onInit={() => { if (!picked) fit(0); }} style={{ background: "transparent" }} minZoom={0.12} maxZoom={1.8} nodesFocusable elementsSelectable={false} onNodeClick={(_, n) => setPicked(n.id)} onPaneClick={() => setPicked(null)} proOptions={{ hideAttribution: false }}
              onKeyDown={(e) => { const id = (e.target as HTMLElement).closest?.(".react-flow__node")?.getAttribute("data-id"); if (id && e.target === e.currentTarget.querySelector(`[data-id="${id}"]`) && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setPicked(id); } if (e.key === "Escape") setPicked(null); }}>
              <ViewportPortal>
                <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width={1} height={1} aria-hidden>{plan.lines.map((l) => { const lit = l.people.filter((x) => path.has(x)).length >= 2; return <path key={l.id} d={l.d} fill="none" stroke={lit ? "var(--fill)" : l.kind === "couple" ? "var(--turmeric)" : "var(--muted)"} strokeOpacity={lit || l.kind === "couple" ? 1 : path.size || needle ? 0.2 : 0.5} strokeWidth={lit ? 4 : l.kind === "couple" ? 3 : 2} strokeDasharray={l.dashed ? "2 7" : undefined} strokeLinecap="round" />; })}{plan.lines.filter((l) => l.kind === "couple" && !l.routed).map((l) => { const [x1, y, x2] = l.d.match(/-?[\d.]+/g)!.map(Number) as [number, number, number]; return <g key={l.id} transform={`translate(${(x1 + x2) / 2} ${y})`} opacity={path.size && !l.people.every((x) => path.has(x)) ? 0.35 : 1}>{[0, 60, 120, 180, 240, 300].map((a) => <circle key={a} cx={6 * Math.cos((a * Math.PI) / 180)} cy={6 * Math.sin((a * Math.PI) / 180)} r={4.6} fill="var(--turmeric)" />)}<circle r={4.6} fill="#D97F06" /></g>; })}</svg>
              </ViewportPortal>
              <Generations rows={plan.rows} />
              <div className="absolute bottom-4 left-4 z-10 flex rounded-full sm:left-[152px] bg-surface shadow-lift ring-1 ring-line"><IconButton label="Zoom out" icon={Minus} onClick={() => flow.zoomOut({ duration: 200 })} /><IconButton label="Zoom in" icon={Plus} onClick={() => flow.zoomIn({ duration: 200 })} /><IconButton label="Fit the whole tree" icon={Maximize} onClick={() => fit(400)} /></div>
            </ReactFlow>}</Loaded>
        {needle && !hits.size && <p role="status" className="absolute inset-x-0 top-3 z-10 mx-auto w-fit rounded-full bg-surface px-5 py-2.5 shadow-lift ring-1 ring-line">No one here called "{find}". <Link href="/tree/discover" className="font-semibold text-primary">Search beyond your families</Link></p>}
        {picked && <aside aria-label="Selected relative" className="rise absolute z-20 overflow-y-auto bg-surface p-5 shadow-lift ring-1 ring-line max-lg:inset-x-0 max-lg:bottom-0 max-lg:max-h-[62%] max-lg:rounded-t-card lg:bottom-5 lg:right-5 lg:top-1 lg:w-[27rem] lg:rounded-card">
          <IconButton label="Close" icon={X} className="absolute right-3 top-3" onClick={() => { setPicked(null); if (params.get("person")) router.replace("/tree"); }} />
          <Loaded query={detail} loading={<Skeleton className="h-52" />}>{({ person: p, relationships }) => <div className="grid grid-cols-[minmax(0,1fr)] gap-5"><div className="flex items-center gap-4 pr-10"><Avatar id={p.id} name={p.name} url={p.avatar_url} size={72} faded={p.is_deceased} /><div className="min-w-0"><h2 className="text-[1.35rem]">{p.name}</h2><p className="text-muted">{p.id === root ? "You" : p.is_deceased ? "In loving memory" : p.claimed ? "" : "Not on Elora yet"}</p></div></div>
            {relationships[0] && <RelationshipPath r={relationships[0]} />}{relationships.length > 1 && <p className="text-muted">You're also connected another way: {relationships.slice(1).map((r) => r.label).join(", ")}.</p>}
            <PersonActions person={p} /><div className="flex flex-wrap gap-2"><Link href={p.id === root ? "/profile" : `/people/${p.id}`} className={buttonClass("soft", "sm")}>Open profile</Link><Button size="sm" tone="soft" onClick={() => setAdding(p.id)}>Add a relative</Button></div><Ties person={p.id} /></div>}</Loaded>
        </aside>}
      </div>
      {adding && <AddRelative open onClose={() => setAdding(null)} familyId={family || undefined} anchor={adding === true ? undefined : adding} />}
    </div>
  );
}
/** Which generation each row is, in a column of its own that stays at the edge while the tree is moved. */
const GUTTER = 136;
function Generations({ rows }: { rows: { generation: number; y: number }[] }) {
  const { y, zoom } = useViewport();
  if (zoom < 0.3) return null;
  return <div className="pointer-events-none absolute inset-y-0 left-0 z-[4] hidden overflow-hidden border-r border-line bg-bg sm:block" style={{ width: GUTTER }}>{rows.map((r) => <p key={r.generation} className="absolute left-4 right-2 -translate-y-1/2 text-[0.9rem] font-semibold leading-tight text-muted sm:left-6" style={{ top: y + (r.y + 46) * zoom }}>{generationName(r.generation)}</p>)}</div>;
}
/** Direct ties of one person: what each is based on, and a way to confirm or question it. */
function Ties({ person }: { person: string }) {
  const tree = useTree().data, me = useMe().data;
  const verify = useAct((v: { id: string; agree: boolean }) => ok(api.POST("/api/v1/relationships/{claim_id}/verify", { params: { path: { claim_id: v.id }, query: { agree: v.agree } } })), { refresh: [["tree"], ["person"]], done: "Thank you" });
  const remove = useAct((claim_id: string) => ok(api.DELETE("/api/v1/relationships/{claim_id}", { params: { path: { claim_id } } })), { refresh: [["tree"], ["person"]], done: "Link removed" });
  const name = (id: string) => tree?.nodes.find((n) => n.id === id)?.name ?? "someone";
  const ties = (tree?.edges ?? []).filter((e) => e.verification_status !== "VERIFIED" && (e.from_person_id === person || e.to_person_id === person));
  if (!ties.length || !me) return null;
  return <div className="grid gap-3 border-t border-line pt-4"><h3 className="text-[1.05rem]">Not confirmed yet</h3>{ties.map((e) => <div key={e.id}><p>{name(e.from_person_id)} is {name(e.to_person_id)}'s {TIE[e.type]} {e.verification_status === "DISPUTED" && <Badge>Questioned</Badge>}</p><div className="-ml-2 flex"><Button size="sm" tone="quiet" className="text-primary" onClick={() => verify.mutate({ id: e.id, agree: true })}>That's right</Button><Button size="sm" tone="quiet" onClick={() => verify.mutate({ id: e.id, agree: false })}>That's wrong</Button><Button size="sm" tone="quiet" className="text-error" onClick={() => remove.mutate(e.id)}>Remove</Button></div></div>)}</div>;
}
const TIE = { PARENT_OF: "parent", ADOPTIVE_PARENT_OF: "adoptive parent", STEP_PARENT_OF: "step-parent", GUARDIAN_OF: "guardian", SPOUSE_OF: "spouse", SIBLING_OF: "sibling", HALF_SIBLING_OF: "half-sibling" };
