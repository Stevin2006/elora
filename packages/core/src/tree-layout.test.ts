import { describe, expect, it } from "vitest";
import { beyond, CARD, generationName, layout } from "./tree-layout";
const n = (id: string, generation: number) => ({ id, generation, name: id });
const p = (a: string, b: string) => ({ from_person_id: a, to_person_id: b, type: "PARENT_OF" as const });
const m = (a: string, b: string) => ({ from_person_id: a, to_person_id: b, type: "SPOUSE_OF" as const });
// gf+gm → dad, aunt; mf+mm → mum; dad+mum → me, sis; aunt+uncle → cousin
const nodes = [n("gf", 2), n("gm", 2), n("mf", 2), n("mm", 2), n("dad", 1), n("mum", 1), n("aunt", 1), n("uncle", 1), n("me", 0), n("sis", 0), n("cousin", 0)];
const edges = [m("gf", "gm"), m("mf", "mm"), m("dad", "mum"), m("aunt", "uncle"), ...["dad", "aunt"].flatMap((c) => [p("gf", c), p("gm", c)]), p("mf", "mum"), p("mm", "mum"), p("dad", "me"), p("mum", "me"), p("dad", "sis"), p("mum", "sis"), p("aunt", "cousin"), p("uncle", "cousin")];
describe("layout", () => {
  const { placed, lines, rows } = layout(nodes, edges), at = Object.fromEntries(placed.map((q) => [q.id, q]));
  it("puts older generations higher", () => { expect(rows.map((r) => r.generation)).toEqual([2, 1, 0]); expect(at.gf!.y).toBeLessThan(at.dad!.y); expect(at.dad!.y).toBeLessThan(at.me!.y); });
  it("never overlaps two people", () => { for (const a of placed) for (const b of placed) if (a.id < b.id && a.y === b.y) expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(CARD.w); });
  it("keeps partners side by side, each nearer their own parents", () => { expect(Math.abs(at.dad!.x - at.mum!.x)).toBeCloseTo(CARD.w + CARD.couple); expect(at.dad!.x < at.mum!.x).toBe(at.gf!.x < at.mf!.x); });
  it("centres parents over their children", () => { expect(Math.abs((at.dad!.x + at.mum!.x) / 2 - (at.me!.x + at.sis!.x) / 2)).toBeLessThan(60); });
  it("draws one line per couple and per child of a couple", () => { expect(lines.filter((l) => l.kind === "couple")).toHaveLength(4); expect(lines.filter((l) => l.kind === "child")).toHaveLength(6); });
  it("handles nobody, and people who aren't linked yet", () => { expect(layout([], []).placed).toEqual([]); expect(layout([n("a", 0), n("b", 0)], []).placed.every((q) => Number.isFinite(q.x))).toBe(true); });
  it("lays out a large family quickly", () => { const big = Array.from({ length: 300 }, (_, i) => n(`x${i}`, -Math.floor(i / 60))), t = performance.now(); layout(big, big.slice(60).map((q, i) => p(`x${i}`, q.id))); expect(performance.now() - t).toBeLessThan(500); });
});
describe("a tree of two families", () => {
  // My wife's mother has a brother and a sister, each with a partner and child; nobody knows their parents.
  const b = (x: string, y: string) => ({ from_person_id: x, to_person_id: y, type: "SIBLING_OF" as const });
  const hers = ["father-in-law", "mother-in-law", "her aunt", "her aunt's husband", "her uncle", "her uncle's wife"], ours = ["mum", "dad", "uncle", "cousin once removed", "his wife"];
  const all = [...["grandfather", "grandmother", "great-aunt"].map((i) => n(i, 2)), ...[...hers, ...ours].map((i) => n(i, 1)), ...["me", "wife", "her sister", "brother", "her cousin", "her other cousin"].map((i) => n(i, 0))];
  const ties = [m("grandfather", "grandmother"), b("grandmother", "great-aunt"), p("grandfather", "mum"), p("grandmother", "mum"), p("grandfather", "uncle"), p("grandmother", "uncle"), p("great-aunt", "cousin once removed"), m("cousin once removed", "his wife"),
    m("mum", "dad"), p("mum", "me"), p("dad", "me"), p("mum", "brother"), p("dad", "brother"), m("me", "wife"), m("father-in-law", "mother-in-law"), p("father-in-law", "wife"), p("mother-in-law", "wife"), p("father-in-law", "her sister"), p("mother-in-law", "her sister"),
    b("mother-in-law", "her aunt"), b("mother-in-law", "her uncle"), m("her aunt", "her aunt's husband"), m("her uncle", "her uncle's wife"), p("her aunt", "her cousin"), p("her aunt's husband", "her cousin"), p("her uncle", "her other cousin"), p("her uncle's wife", "her other cousin")];
  for (const [how, list] of [["", all], [", in any order", [...all].reverse()]] as const) it(`keeps each family together${how}`, () => {
    const x = new Map(layout(list, ties, "me").placed.map((q) => [q.id, q.x])), row = [...hers, ...ours].sort((i, j) => x.get(i)! - x.get(j)!), where = hers.map((i) => row.indexOf(i));
    expect(Math.max(...where) - Math.min(...where)).toBe(hers.length - 1);
    expect(x.get(row.at(-1)!)! - x.get(row[0]!)!).toBeLessThan(row.length * (CARD.w + CARD.gap) * 1.25);
    expect(Math.abs(x.get("me")! - x.get("brother")!)).toBeLessThan(2.5 * CARD.w);
  });
});
describe("beyond", () => {
  it("folds only what hangs off that person", () => { expect([...beyond("aunt", "me", nodes, edges)].sort()).toEqual(["cousin", "uncle"]); expect([...beyond("mum", "me", nodes, edges)].sort()).toEqual(["mf", "mm"]); });
  it("folds nothing for the root or a leaf", () => { expect(beyond("me", "me", nodes, edges).size).toBe(0); expect(beyond("sis", "me", nodes, edges).size).toBe(0); });
});
it("names generations", () => { expect([3, 2, 0, -3].map(generationName)).toEqual(["Great-grandparents", "Grandparents", "Your generation", "Great-grandchildren"]); });

describe("interconnected families", () => {
  for (const hub of ["A", "M", "Z"]) it(`centres partner ${hub} regardless of name order`, () => {
    const plan = layout([n("B", 1), n("Y", 1), n(hub, 1), n("child", 0)],
      [m("B", hub), m(hub, "Y"), p("Y", "child"), p(hub, "child")], "child");
    expect(plan.placed.filter(q => !q.y).sort((a,b) => a.x-b.x)[1]?.id).toBe(hub);
    expect(plan.lines.filter(l => l.kind === "child")).toHaveLength(1);
  });
  it("keeps both top parents together without adding a spouse link", () => {
    const plan = layout([n("A", 1), n("Z", 1), n("M", 1), n("child", 0)], [p("A","child"), p("Z","child")]);
    expect(Math.abs(plan.placed[0]!.x - plan.placed[1]!.x)).toBeCloseTo(CARD.w + CARD.couple);
    expect(plan.lines.map(l => l.kind)).toEqual(["child", "child"]);
  });
  it("keeps cousin marriages and additional partners connected exactly once", () => {
    const plan = layout([...nodes, n("x", 0), n("y", 0)], [...edges, m("me","cousin"), m("cousin","me"), m("me","x"), m("me","y")], "me");
    expect(plan.placed).toHaveLength(nodes.length + 2);
    expect(plan.lines.filter(l => l.kind === "couple")).toHaveLength(7);
    expect(plan.lines.some(l => l.routed)).toBe(true);
    expect(plan.lines.every(l => !/NaN|undefined/.test(l.d))).toBe(true);
  });
});

describe("a husband's and a wife's relatives in one tree", () => {
  // Both of the wife's parents have brothers and sisters with children, so her cousins compete for the room beside her.
  const g = (id: string, generation: number) => n(id, generation), s = (x: string, y: string) => ({ from_person_id: x, to_person_id: y, type: "SIBLING_OF" as const });
  const couple = (a: string, b: string, ...children: string[]) => [m(a, b), ...children.flatMap((c) => [p(a, c), p(b, c)])];
  const people = [g("g1", 3), g("g2", 3), g("h1", 2), g("h2", 2), g("w1", 2), g("w2", 2), g("w3", 2), g("w4", 2), g("great-aunt", 2), ...["his dad", "his mum", "his uncle", "his mum's cousin", "cousin's wife", "her dad", "her dad's sister", "sister's husband", "her dad's brother", "her mum", "her mum's sister", "mum's sister's husband", "her mum's brother", "brother's wife"].map((i) => g(i, 1)),
    ...["me", "my brother", "wife", "her sister", "cousin 1", "cousin 2", "cousin 3"].map((i) => g(i, 0)), g("stranger", 1), g("stranger's child", 0)];
  const ties = [...couple("g1", "g2", "h1"), ...couple("h1", "h2", "his mum", "his uncle"), s("h2", "great-aunt"), p("great-aunt", "his mum's cousin"), m("his mum's cousin", "cousin's wife"), ...couple("his dad", "his mum", "me", "my brother"), m("me", "wife"),
    ...couple("w1", "w2", "her dad", "her dad's sister", "her dad's brother"), ...couple("w3", "w4", "her mum", "her mum's sister", "her mum's brother"), ...couple("her dad", "her mum", "wife", "her sister"), ...couple("her dad's sister", "sister's husband", "cousin 1"),
    ...couple("her mum's sister", "mum's sister's husband", "cousin 2"), ...couple("her mum's brother", "brother's wife", "cousin 3"), p("stranger", "stranger's child")];
  const mixed = [...people].sort((a, b) => a.name.slice(-2).localeCompare(b.name.slice(-2)));
  for (const [how, list] of [["as entered", people], ["in another order", mixed], ["backwards", [...people].reverse()]] as const) it(`keeps brothers and sisters together and lines short, ${how}`, () => {
    const plan = layout(list, ties, "me"), x = new Map(plan.placed.map((q) => [q.id, q.x])), row = (y: number) => plan.placed.filter((q) => q.y === y).sort((a, b) => a.x - b.x).map((q) => q.id), y = new Map(plan.placed.map((q) => [q.id, q.y]));
    const between = (...ids: string[]) => { const r = row(y.get(ids[0]!)!), at = ids.map((i) => r.indexOf(i)); return r.slice(Math.min(...at), Math.max(...at) + 1).filter((i) => !ids.includes(i)); };
    expect(between("me", "wife")).toEqual([]);
    expect(between("me", "wife", "my brother", "her sister").length).toBeLessThanOrEqual(1);
    expect(between("her mum", "her mum's sister", "mum's sister's husband", "her mum's brother", "brother's wife", "her dad")).toEqual([]);
    for (const [child, a, b] of [["cousin 1", "her dad's sister", "sister's husband"], ["cousin 3", "her mum's brother", "brother's wife"]] as const) expect(Math.abs(x.get(child)! - (x.get(a)! + x.get(b)!) / 2)).toBeLessThan(2 * CARD.w);
    for (const a of plan.placed) for (const b of plan.placed) if (a.id < b.id && a.y === b.y) expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(CARD.w);
  });
  it("puts people who aren't linked to me beside the tree, not in it", () => {
    const plan = layout(people, ties, "me"), mine = plan.placed.filter((q) => !q.id.startsWith("stranger"));
    for (const q of plan.placed) if (q.id.startsWith("stranger")) expect(q.x - Math.max(...mine.map((o) => o.x))).toBeGreaterThan(CARD.w);
  });
});
