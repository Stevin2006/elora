import type { Edge, TreeNode } from "@elora/shared-types";

type E = Pick<Edge, "from_person_id" | "to_person_id" | "type">;
type N = Pick<TreeNode, "id" | "generation" | "name"> & Partial<TreeNode>;
export interface Placed { id: string; x: number; y: number }
export interface Line { id: string; kind: "couple" | "child" | "sibling"; routed?: boolean; dashed: boolean; people: string[]; d: string }
export const CARD = { w: 148, h: 168, gap: 28, couple: 14, row: 264 };

const DOWN = new Set(["PARENT_OF", "ADOPTIVE_PARENT_OF", "STEP_PARENT_OF", "GUARDIAN_OF"]);

/** Everyone who is only connected to the root through `id`: what folding that person's branch would hide. */
export function beyond(id: string, root: string | null, nodes: N[], edges: E[]): Set<string> {
  if (!root || id === root) return new Set();
  const next = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  for (const e of edges) { next.get(e.from_person_id)?.push(e.to_person_id); next.get(e.to_person_id)?.push(e.from_person_id); }
  const walk = (skip: string | null) => { const seen = new Set([root]), todo = [root]; while (todo.length) for (const m of next.get(todo.pop()!) ?? []) if (m !== skip && !seen.has(m)) { seen.add(m); todo.push(m); } return seen; };
  const all = walk(null), without = walk(id);
  return new Set([...all].filter((n) => n !== id && !without.has(n)));
}

/** Places ordered blocks as close as possible to where they'd like to be without overlapping (pool adjacent violators). */
function settle(want: number[], width: number[], gap: number): number[] {
  const off: number[] = []; let run = 0;
  want.forEach((_, i) => { off.push(run + width[i]! / 2); run += width[i]! + gap; });
  const pools: { sum: number; n: number }[] = [];
  want.forEach((w, i) => { pools.push({ sum: w - off[i]!, n: 1 }); while (pools.length > 1) { const b = pools.at(-1)!, a = pools.at(-2)!; if (a.sum / a.n <= b.sum / b.n) break; a.sum += b.sum; a.n += b.n; pools.pop(); } });
  return pools.flatMap((p) => Array.from({ length: p.n }, () => p.sum / p.n)).map((v, i) => v + off[i]!);
}

/** Generations are rows, partners sit side by side, and parents are centred over their children where space allows. */
export function layout(nodes: N[], edges: E[], root: string | null = null): { placed: Placed[]; lines: Line[]; rows: { generation: number; y: number }[] } {
  if (!nodes.length) return { placed: [], lines: [], rows: [] };
  const by = new Map(nodes.map((n) => [n.id, n]));
  const links = edges.filter((e) => by.has(e.from_person_id) && by.has(e.to_person_id));
  const parents = new Map<string, string[]>(), kids = new Map<string, string[]>(), partner = new Map<string, string[]>(), sibs = new Map<string, string[]>();
  const push = (m: Map<string, string[]>, a: string, b: string) => { const l = m.get(a); if (l) { if (!l.includes(b)) l.push(b); } else m.set(a, [b]); };
  for (const e of links) {
    if (DOWN.has(e.type)) { push(parents, e.to_person_id, e.from_person_id); push(kids, e.from_person_id, e.to_person_id); }
    else if (e.type === "SPOUSE_OF") { push(partner, e.from_person_id, e.to_person_id); push(partner, e.to_person_id, e.from_person_id); }
    else { push(sibs, e.from_person_id, e.to_person_id); push(sibs, e.to_person_id, e.from_person_id); }
  }
  // Keep unpaired co-parents together without implying a marriage.
  const pairs = new Map<string, string>();
  for (const ps of parents.values()) {
    if (ps.length !== 2 || ps.some((id) => partner.has(id) || pairs.has(id))) continue;
    const [a, b] = ps as [string, string];
    if (by.get(a)!.generation === by.get(b)!.generation) { pairs.set(a, b); pairs.set(b, a); }
  }
  // A unit is a chain of partners in one generation; it moves as one block.
  const seen = new Set<string>(), units = new Map<number, string[][]>();
  for (const n of [...nodes].sort((a, b) => (a.birth_date ?? "").localeCompare(b.birth_date ?? "") || a.name.localeCompare(b.name))) {
    if (seen.has(n.id)) continue;
    const unit: string[] = [], todo = [n.id]; seen.add(n.id);
    while (todo.length) { const id = todo.shift()!; unit.push(id); for (const p of partner.get(id) ?? []) if (!seen.has(p) && by.get(p)!.generation === n.generation) { seen.add(p); todo.push(p); } }
    const other = pairs.get(n.id);
    if (other) { unit.push(other); seen.add(other); }
    if (unit.length >= 3) {
      const hub = unit.find((id) => unit.every((p) => p === id || partner.get(id)?.includes(p)));
      if (hub) { unit.splice(unit.indexOf(hub), 1); unit.splice(Math.floor(unit.length / 2), 0, hub); }
    }
    const row = units.get(n.generation); if (row) row.push(unit); else units.set(n.generation, [unit]);
  }
  const gens = [...units.keys()].sort((a, b) => b - a), unitOf = new Map([...units.values()].flat().flatMap((u) => u.map((id) => [id, u] as const)));
  const wide = (u: string[]) => u.length * CARD.w + (u.length - 1) * CARD.couple;
  const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
  // Brothers and sisters whose parents aren't in the tree have nothing else to hold them together.
  const orphans = (id: string) => (sibs.get(id) ?? []).filter((s) => !(parents.get(id) ?? []).some((p) => parents.get(s)?.includes(p)));

  /** Rows filled outwards from the root, one branch after another, so that each branch stays in one piece. */
  const branches = (split: boolean): Map<number, string[][]> => {
    const out = new Map(gens.map((g) => [g, [] as string[][]])), done = new Set<string[]>();
    const near = (id: string) => [...(parents.get(id) ?? []).flatMap((p) => kids.get(p) ?? []), ...(sibs.get(id) ?? [])].filter((s) => s !== id);
    const visit = (id: string, right: boolean, halves = false) => {
      const u = unitOf.get(id)!;
      if (done.has(u)) return;
      done.add(u);
      const row = out.get(by.get(id)!.generation)!; if (right) row.push(u); else row.unshift(u);
      for (const m of u) for (const k of kids.get(m) ?? []) visit(k, right);
      const kin = (m: string, r: boolean) => { for (const s of near(m)) visit(s, r); for (const p of parents.get(m) ?? []) visit(p, r, halves); };
      kin(id, right);
      for (const m of u) if (m !== id) kin(m, halves ? !right : right);
    };
    if (root && by.has(root)) visit(root, true, split);
    for (const row of units.values()) for (const u of row) visit(u[0]!, true);
    return out;
  };

  const arrange = (start: Map<number, string[][]>, sorting: boolean) => {
    const order = new Map([...start].map(([g, row]) => [g, row.map((u) => [...u])])), x = new Map<string, number>();
    const put = (u: string[], centre: number) => u.forEach((id, i) => x.set(id, centre - wide(u) / 2 + CARD.w / 2 + i * (CARD.w + CARD.couple)));
    const at = (ids: string[] | undefined) => (ids ?? []).flatMap((i) => (x.has(i) ? [x.get(i)!] : []));
    const middle = (u: string[]) => mean(at(u))!;
    for (const g of gens) { const row = order.get(g)!, total = row.reduce((s, u) => s + wide(u) + CARD.gap, 0); let run = -total / 2; for (const u of row) { put(u, run + wide(u) / 2); run += wide(u) + CARD.gap; } }
    for (let pass = 0; pass < 24; pass++) {
      const down = pass % 2 === 0;
      for (const g of down ? gens : [...gens].reverse()) {
        const row = order.get(g)!;
        const pull = (u: string[]) => {
          const up = u.flatMap((id) => { const m = mean(at(parents.get(id))); return m === null ? [] : [m]; });
          const dn = [...new Set(u.flatMap((id) => kids.get(id) ?? []))];
          const near = down ? up : at(dn), other = down ? at(dn) : up, side = mean(u.flatMap((id) => at(orphans(id)))), own = mean(near) ?? mean(other);
          return own === null ? side ?? middle(u) : side === null ? own : (own + side) / 2;
        };
        const want = new Map(row.map((u) => [u, pull(u)]));
        if (pass < 18) {
          if (sorting) row.sort((a, b) => want.get(a)! - want.get(b)! || middle(a) - middle(b));
          for (const u of row) if (u.length === 2) { const [a, b] = u.map((id) => mean(at(parents.get(id))) ?? mean(at(orphans(id)))) as [number | null, number | null], c = middle(u); // each partner on the side their own family is on
            if ((a !== null && b !== null && a > b) || (a !== null && b === null && a > c + 1) || (a === null && b !== null && b < c - 1)) u.reverse(); }
        }
        settle(row.map((u) => want.get(u)!), row.map(wide), CARD.gap).forEach((c, i) => put(row[i]!, c));
      }
    }
    return x;
  };
  /** How far apart relatives stand, and how often their lines cross. */
  const cost = (x: Map<string, number>) => {
    const spans = new Map<number, Map<string, [number, number]>>(); let far = 0, crossed = 0;
    for (const [child, ps] of parents) {
      const from = mean(ps.map((p) => x.get(p)!))!, to = x.get(child)!, g = by.get(child)!.generation, l = spans.get(g) ?? new Map<string, [number, number]>();
      far += Math.abs(from - to); l.set(child, [from, to]); spans.set(g, l);
    }
    for (const m of spans.values()) { const l = [...m.values()]; const pairs = new Set<string>(); for (let i = 0; i < l.length; i++) for (let j = 0; j < i; j++) if ((l[i]![0] - l[j]![0]) * (l[i]![1] - l[j]![1]) < -1) pairs.add(`${l[i]![0]} ${l[j]![0]}`); crossed += pairs.size; }
    for (const id of sibs.keys()) for (const s of orphans(id)) far += Math.abs(x.get(id)! - x.get(s)!) / 2;
    return far + crossed * 4 * CARD.w;
  };
  // No single order suits every family, so a few are tried and the one that keeps relatives closest wins.
  const tries = [units, branches(false), branches(true)].flatMap((o) => [arrange(o, true), arrange(o, false)]);
  const x = tries.map((t) => [cost(t), t] as const).reduce((a, b) => (b[0] < a[0] - 1 ? b : a))[1];
  const rows = gens.map((generation, i) => ({ generation, y: i * CARD.row })), y = new Map(rows.map((r) => [r.generation, r.y]));
  const top = (id: string) => y.get(by.get(id)!.generation)!, X = (id: string) => x.get(id)!, FACE = 46;
  const adjacent = (a: string, b: string) => top(a) === top(b) && Math.abs(X(a) - X(b)) <= CARD.w + CARD.couple + 0.01;
  const lines: Line[] = [];
  const done = new Set<string>();
  for (const e of links) if (e.type === "SPOUSE_OF") {
    const [a, b] = X(e.from_person_id) < X(e.to_person_id) ? [e.from_person_id, e.to_person_id] : [e.to_person_id, e.from_person_id];
    const key = [a, b].sort().join();
    if (done.has(key)) continue;
    done.add(key);
    if (!adjacent(a, b)) {
      // Route around intervening partners. A midpoint here would sit on someone else's card.
      const lane = Math.min(top(a), top(b)) - 16 - 10 * Math.round(Math.abs(X(a) - X(b)) / (CARD.w + CARD.couple));
      lines.push({ id: `c${key}`, kind: "couple", routed: true, dashed: false, people: [a, b],
        d: `M${X(a)},${top(a)} V${lane} H${X(b)} V${top(b)}` });
      continue;
    }
    lines.push({ id: `c${a}${b}`, kind: "couple", dashed: false, people: [a, b], d: `M${X(a) + 36},${top(a) + FACE} L${X(b) - 36},${top(b) + FACE}` });
  }
  // One line per parent-set and child, leaving from between the parents, so siblings share a trunk.
  // Lines that would run over each other get a level of their own.
  const spans = new Map<string, { g: number; from: number; to: number }>(), lanes = new Map<string, number>();
  for (const [child, ps] of parents) {
    const married = ps.length === 2 && adjacent(ps[0]!, ps[1]!) && partner.get(ps[0]!)?.includes(ps[1]!);
    for (const g of married ? [ps] : ps.map((p) => [p])) {
      const key = [...g].sort().join(), a = mean(g.map(X))!, b = X(child), s = spans.get(key) ?? { g: Math.max(...g.map(top)), from: a, to: a };
      spans.set(key, { g: s.g, from: Math.min(s.from, b), to: Math.max(s.to, b) });
    }
  }
  for (const [key, s] of [...spans].sort((a, b) => a[1].to - a[1].from - (b[1].to - b[1].from))) {
    const taken = new Set([...spans].filter(([k, o]) => lanes.has(k) && o.g === s.g && o.from <= s.to + 8 && s.from <= o.to + 8).map(([k]) => lanes.get(k)!));
    let n = 0; while (taken.has(n)) n++; lanes.set(key, n);
  }
  for (const [child, ps] of parents) {
    const married = ps.length === 2 && adjacent(ps[0]!, ps[1]!) && partner.get(ps[0]!)?.includes(ps[1]!), groups = married ? [ps] : ps.map((p) => [p]);
    for (const g of groups) {
      const from = mean(g.map(X))!, y0 = Math.max(...g.map(top)) + (g.length === 2 ? FACE : CARD.h - 6), y1 = top(child) - 6;
      const lane = Math.max(...g.map(top)) + CARD.h + 72 - (lanes.get([...g].sort().join())! % 5) * 13, to = X(child), r = Math.min(14, Math.abs(to - from) / 2), s = Math.sign(to - from);
      const kind = links.find((e) => e.to_person_id === child && e.from_person_id === g[0] && DOWN.has(e.type))!.type;
      lines.push({ id: `p${g.join()}${child}`, kind: "child", dashed: kind !== "PARENT_OF", people: [...g, child], d: r < 1 ? `M${from},${y0} L${to},${y1}` : `M${from},${y0} L${from},${lane - r} Q${from},${lane} ${from + s * r},${lane} L${to - s * r},${lane} Q${to},${lane} ${to},${lane + r} L${to},${y1}` });
    }
  }
  done.clear();
  for (const [a, l] of sibs) for (const b of l) { // drawn only when there are no shared parents to show it
    const key = [a, b].sort().join();
    if (done.has(key) || (parents.get(a) ?? []).some((p) => parents.get(b)?.includes(p))) continue;
    done.add(key); lines.push({ id: `s${key}`, kind: "sibling", dashed: true, people: [a, b], d: `M${X(a)},${top(a) - 6} C${X(a)},${top(a) - 44} ${X(b)},${top(b) - 44} ${X(b)},${top(b) - 6}` });
  }
  return { placed: nodes.map((n) => ({ id: n.id, x: X(n.id), y: top(n.id) })), lines, rows };
}
export const generationName = (g: number) => g === 0 ? "Your generation" : g === 1 ? "Parents, aunts and uncles" : g === 2 ? "Grandparents" : g > 2 ? `${"Great-".repeat(g - 2)}grandparents` : g === -1 ? "Children, nieces and nephews" : g === -2 ? "Grandchildren" : `${"Great-".repeat(-g - 2)}grandchildren`;
