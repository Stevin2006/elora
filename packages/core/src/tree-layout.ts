import type { Edge, TreeNode } from "@elora/shared-types";

type E = Pick<Edge, "from_person_id" | "to_person_id" | "type">;
type N = Pick<TreeNode, "id" | "generation" | "name"> & Partial<TreeNode>;
export interface Placed { id: string; x: number; y: number }
export interface Line { id: string; kind: "couple" | "child" | "sibling"; routed?: boolean; dashed: boolean; people: string[]; d: string }
export const CARD = { w: 148, h: 182, gap: 28, couple: 14, row: 276, apart: 120 };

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

type Ties = { parents: Map<string, string[]>; kids: Map<string, string[]>; sibs: Map<string, string[]>; orphans: (id: string) => string[]; wide: (u: string[]) => number };
type Family = { up: [number, number][]; down: [number, number][]; row: number };

/** Where everyone in one connected family stands: `rows` of couples and single people, eldest generation first.
 * An order is good when brothers and sisters stand together, lines are short and few of them cross. It starts from the
 * root outwards, then moves one couple (with everybody below or above it) at a time for as long as that helps. */
function arrange(rows: string[][][], root: string, { parents, kids, sibs, orphans, wide }: Ties): Map<string, number> {
  const all = rows.flat(), rowOf = rows.flatMap((r, i) => r.map(() => i)), at = new Map(all.flatMap((u, i) => u.map((id, k) => [id, [i, k] as [number, number]] as const)));
  const width = all.map(wide), step = CARD.w + CARD.couple, flipped = all.map(() => false);
  const off = (u: number, k: number) => ((flipped[u] ? all[u]!.length - 1 - k : k) - (all[u]!.length - 1) / 2) * step;
  const fams = new Map<string, Family>();
  for (const [child, ps] of parents) {
    if (!at.has(child)) continue;
    const key = [...ps].sort().join(), f = fams.get(key) ?? { up: ps.map((p) => at.get(p)!), down: [], row: rowOf[at.get(child)![0]]! };
    f.down.push(at.get(child)!); fams.set(key, f);
  }
  const tied = new Set<string>();
  for (const u of all) for (const id of u) {
    const group = [id, ...orphans(id)].sort(), key = `s${group.join()}`;
    if (group.length > 1 && !tied.has(key)) { tied.add(key); fams.set(key, { up: [], down: group.map((i) => at.get(i)!), row: rowOf[at.get(id)![0]]! }); }
  }
  const list = [...fams.values()], mine = all.map(() => [] as [Family, number, boolean][]);
  for (const f of list) { for (const [u, k] of f.up) mine[u]!.push([f, k, true]); for (const [u, k] of f.down) mine[u]!.push([f, k, false]); }

  const c = all.map(() => 0);
  const avg = (l: [number, number][]) => { let s = 0; for (const [u, k] of l) s += c[u]! + off(u, k); return s / l.length; };
  const pull = (u: number, up = true, down = true) => {
    let sum = 0, n = 0; const did = new Set<Family>();
    for (const [f, k, above] of mine[u]!) {
      if (above) { if (down && !did.has(f)) { did.add(f); const own = f.up.filter(([v]) => v === u); sum += avg(f.down) - own.reduce((s, [, i]) => s + off(u, i), 0) / own.length; n++; } }
      else if (f.up.length ? up : true) { sum += (f.up.length ? avg(f.up) : avg(f.down)) - off(u, k); n++; }
    }
    return n ? sum / n : c[u]!;
  };
  const place = (order: number[][], passes: number) => {
    for (const row of order) { let run = -row.reduce((s, u) => s + width[u]! + CARD.gap, 0) / 2; for (const u of row) { c[u] = run + width[u]! / 2; run += width[u]! + CARD.gap; } }
    for (let p = 0; p < passes; p++) for (let i = 0; i < order.length; i++) {
      const row = order[p % 2 ? order.length - 1 - i : i]!;
      settle(row.map((u) => pull(u)), row.map((u) => width[u]!), CARD.gap).forEach((v, j) => { c[row[j]!] = v; });
    }
  };
  /** Long lines, strangers standing between brothers and sisters, and lines that cross or run beside each other. */
  const cost = (order: number[][], passes: number) => {
    place(order, passes);
    let sum = 0; const spans: [Family, number, number, number, number][] = [];
    for (const f of list) {
      const xs = f.down.map(([u, k]) => c[u]! + off(u, k)), lo = Math.min(...xs), hi = Math.max(...xs), from = f.up.length ? avg(f.up) : (lo + hi) / 2, own = new Set(f.down.map(([u]) => u));
      sum += (Math.max(hi, from) - Math.min(lo, from)) + Math.abs(from - (lo + hi) / 2);
      if (f.down.length > 1) for (const u of order[f.row]!) if (!own.has(u) && c[u]! > lo && c[u]! < hi) sum += CARD.w * 4 * all[u]!.length;
      if (f.up.length) for (const [g, a, b, l, h] of spans) if (g.row === f.row) {
        if (Math.min(b, Math.max(hi, from)) - Math.max(a, Math.min(lo, from)) > 1) sum += CARD.w;
        const other = avg(g.up);
        if (from < other ? hi > l : from > other && h > lo) sum += CARD.w * 3;
      }
      if (f.up.length) spans.push([f, Math.min(lo, from), Math.max(hi, from), lo, hi]);
    }
    return sum;
  };

  /** Rows filled outwards from the root, one branch after another, so that each branch stays in one piece. */
  const branches = (split: boolean): number[][] => {
    const out = rows.map(() => [] as number[]), done = new Set<number>();
    const near = (id: string) => [...(parents.get(id) ?? []).flatMap((p) => kids.get(p) ?? []), ...(sibs.get(id) ?? [])].filter((s) => s !== id);
    const visit = (id: string, right: boolean, halves = false) => {
      const i = at.get(id)![0], u = all[i]!;
      if (done.has(i)) return;
      done.add(i);
      if (right) out[rowOf[i]!]!.push(i); else out[rowOf[i]!]!.unshift(i);
      for (const m of u) for (const k of kids.get(m) ?? []) visit(k, right);
      const kin = (m: string, r: boolean) => { for (const s of near(m)) visit(s, r); for (const p of parents.get(m) ?? []) visit(p, r, halves); };
      kin(id, right);
      for (const m of u) if (m !== id) kin(m, halves ? !right : right);
    };
    visit(root, true, split);
    for (const u of all) visit(u[0]!, true);
    return out;
  };
  /** Each partner on the side their own family is on. */
  const turn = (order: number[][]) => { for (const row of order) for (const u of row) if (all[u]!.length === 2) {
    const own = (k: number) => { const l = mine[u]!.filter(([, m, above]) => m === k && !above).map(([f]) => avg(f.up.length ? f.up : f.down.filter(([v]) => v !== u))); return l.length ? l.reduce((a, b) => a + b, 0) / l.length : null; };
    const a = own(0), b = own(1), mid = c[u]!;
    if (a !== null || b !== null) flipped[u] = (a ?? mid) > (b ?? mid);
  } };
  const follow = (order: number[][], from: number, dir: 1 | -1) => { for (let r = from + dir; r >= 0 && r < order.length; r += dir) {
    const want = new Map(order[r]!.map((u) => [u, pull(u, dir === 1, dir === -1)])); order[r]!.sort((a, b) => want.get(a)! - want.get(b)!);
    settle(order[r]!.map((u) => want.get(u)!), order[r]!.map((u) => width[u]!), CARD.gap).forEach((v, j) => { c[order[r]![j]!] = v; });
  } };

  const quick = 6, slow = 60;
  let best: number[][] = [], low = Infinity, turned: boolean[] = [];
  const consider = (order: number[][]) => { const v = cost(order, quick); if (v < low - 1) { low = v; best = order.map((r) => [...r]); turned = [...flipped]; return true; } return false; };
  for (const first of [rows.map((_, r) => all.flatMap((_, u) => (rowOf[u] === r ? [u] : []))), branches(false), branches(true)]) {
    flipped.fill(false); place(first, quick); turn(first); consider(first);
    for (let i = 0; i < 4; i++) { const o = first.map((r) => [...r]); follow(o, 0, 1); turn(o); follow(o, o.length - 1, -1); turn(o); consider(o); first.forEach((_, r) => { first[r] = o[r]!; }); }
  }
  let left = Math.min(400, Math.floor(16_000 / all.length));
  for (let better = true; better && left > 0;) {
    better = false;
    for (let r = 0; r < best.length; r++) for (const u of [...best[r]!]) for (let j = 0; j < best[r]!.length && left > 0; j++) {
      const i = best[r]!.indexOf(u);
      if (i === j) continue;
      for (const way of [0, 1, 2] as const) {
        const o = best.map((l) => [...l]); o[r]!.splice(i, 1); o[r]!.splice(j, 0, u); turned.forEach((v, k) => { flipped[k] = v; });
        if (way) { place(o, 1); if (way === 1) follow(o, r, 1); else { follow(o, r, -1); follow(o, 0, 1); } }
        place(o, 2); turn(o); left--;
        if (consider(o)) { better = true; break; }
      }
      if (best[r]!.indexOf(u) !== i) break;
    }
  }
  turned.forEach((v, k) => { flipped[k] = v; });
  place(best, slow);
  // A line with a small sideways step looks like a mistake: where there is room, one of its ends moves under or over the other.
  for (const f of list) if (f.up.length && f.down.length === 1) {
    const [u, k] = f.down[0]!, slip = avg(f.up) - c[u]! - off(u, k);
    if (Math.abs(slip) < 0.5 || Math.abs(slip) > 60) continue;
    const free = (v: number, by: number) => { const row = best[rowOf[v]!]!, n = row[row.indexOf(v) + Math.sign(by)]; return n === undefined || Math.abs(c[n]! - c[v]! - by) >= (width[n]! + width[v]!) / 2 + CARD.gap; };
    const only = f.up.every(([v]) => v === f.up[0]![0]) && mine[f.up[0]![0]]!.every(([g, , above]) => !above || g === f) ? f.up[0]![0] : null;
    if (!mine[u]!.some(([g, , above]) => above && g.down.length === 1) && free(u, slip)) c[u]! += slip; else if (only !== null && free(only, -slip)) c[only]! -= slip;
  }
  return new Map([...at].map(([id, [u, k]]) => [id, c[u]! + off(u, k)]));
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
  // Brothers and sisters whose parents aren't in the tree have nothing else to hold them together.
  const orphans = (id: string) => (sibs.get(id) ?? []).filter((s) => by.get(s)!.generation === by.get(id)!.generation && !(parents.get(id) ?? []).some((p) => parents.get(s)?.includes(p)));

  // People with no link to each other are arranged apart, the root's own family first.
  const x = new Map<string, number>(), placed = new Set<string>(); let edge = 0;
  for (const start of [...(root && by.has(root) ? [root] : []), ...nodes.map((n) => n.id).sort((a, b) => a.localeCompare(b))]) {
    if (placed.has(start)) continue;
    const group = new Set([start]), todo = [start];
    while (todo.length) { const id = todo.pop()!; for (const m of [parents, kids, partner, sibs]) for (const o of m.get(id) ?? []) if (!group.has(o)) { group.add(o); todo.push(o); } for (const o of unitOf.get(id)!) if (!group.has(o)) { group.add(o); todo.push(o); } }
    const part = arrange(gens.map((g) => units.get(g)!.filter((u) => group.has(u[0]!))).filter((r) => r.length), start, { parents, kids, sibs, orphans, wide });
    const left = Math.min(...[...part.values()]) - CARD.w / 2, shift = placed.size ? edge + CARD.apart - left : 0;
    for (const [id, v] of part) { x.set(id, v + shift); placed.add(id); }
    edge = Math.max(edge, ...[...part.values()].map((v) => v + shift + CARD.w / 2));
  }
  const rows = gens.map((generation, i) => ({ generation, y: i * CARD.row })), y = new Map(rows.map((r) => [r.generation, r.y]));
  const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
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
  // Lines that would run over each other get a level of their own. A child a few pixels to the side still gets a straight line.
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
      const lane = Math.max(...g.map(top)) + CARD.h + 72 - (lanes.get([...g].sort().join())! % 5) * 13, near = Math.abs(X(child) - from) <= 8, to = near ? from : X(child), r = Math.min(14, Math.abs(to - from) / 2), s = Math.sign(to - from);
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
