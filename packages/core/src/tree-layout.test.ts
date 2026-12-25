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
describe("beyond", () => {
  it("folds only what hangs off that person", () => { expect([...beyond("aunt", "me", nodes, edges)].sort()).toEqual(["cousin", "uncle"]); expect([...beyond("mum", "me", nodes, edges)].sort()).toEqual(["mf", "mm"]); });
  it("folds nothing for the root or a leaf", () => { expect(beyond("me", "me", nodes, edges).size).toBe(0); expect(beyond("sis", "me", nodes, edges).size).toBe(0); });
});
it("names generations", () => { expect([3, 2, 0, -3].map(generationName)).toEqual(["Great-grandparents", "Grandparents", "Your generation", "Great-grandchildren"]); });
