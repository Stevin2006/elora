import { describe, expect, it } from "vitest";
import { alsoParentOf, askedToJoin, childrenOfOne, connection, kinName, joiningMeans, LINK, mutualNames, mutuals, standing } from "./connection";
const path = (...steps: string[]) => [{ step: null }, ...steps.map((step) => ({ step }))];
describe("connection", () => {
  it("puts parents above, children below and siblings and couples level", () => {
    const { at, width, height } = connection(path("parent", "sibling", "child", "spouse")), y = at.map((p) => p.y);
    expect(y[1]).toBe(y[0]! - LINK.h); expect(y[2]).toBe(y[1]); expect(y[3]).toBe(y[0]); expect(y[4]).toBe(y[3]);
    expect([width, height]).toEqual([5 * LINK.w, 2 * LINK.h]);
  });
  it("keeps everyone inside and gives each their own column", () => {
    for (const p of [path(), path("parent", "parent", "parent"), path("child", "child", "parent"), path("parent", "child", "child", "child")]) {
      const { at, width, height } = connection(p);
      expect(new Set(at.map((q) => q.x)).size).toBe(p.length);
      for (const q of at) { expect(q.x).toBeGreaterThan(0); expect(q.x).toBeLessThan(width); expect(q.y).toBeGreaterThan(0); expect(q.y).toBeLessThan(height); }
    }
  });
  it("narrows its columns to fit a phone, but never too far", () => {
    const five = path("parent", "parent", "sibling", "child");
    expect(connection(five, 330).width).toBeLessThanOrEqual(330); expect(connection(five, 100).column).toBe(LINK.min); expect(connection(five, 2000).column).toBe(LINK.w);
  });
  it("marks only couples", () => { expect(connection(path("spouse", "parent")).lines.map((l) => !!l.couple)).toEqual([true, false]); });
});
it("describes someone in a list", () => {
  const d = { relationships: [], in_my_networks: false, friendship: "NONE", username: "asha.1" } as const;
  expect(standing(d as never)).toBe("@asha.1"); expect(standing({ ...d, friendship: "FRIENDS" } as never)).toBe("@asha.1 · Your friend");
  expect(standing({ ...d, in_my_networks: true } as never)).toBe("In your family"); expect(standing({ ...d, relationships: [{ label: "aunt" }] } as never)).toBe("Your aunt");
});
it("counts and names mutual friends", () => {
  expect([0, 1, 2].map(mutuals)).toEqual(["", "1 mutual friend", "2 mutual friends"]);
  expect([[], ["Asha Rao"], ["Asha", "Bala"], ["A", "B", "C"], ["A", "B", "C", "D"]].map(mutualNames)).toEqual(["", "Asha", "Asha and Bala", "A, B and C", "A, B and 2 others"]);
});

it("a request to join a family says who asks, which family and as whom", () => {
  const r = { person: { name: "Kumar" }, family_name: "Our family", anchor_name: "Kumar", relation: "wife" } as Parameters<typeof askedToJoin>[0];
  expect(askedToJoin(r)).toBe("Kumar asks you to join Our family as Kumar's wife.");
  expect(askedToJoin({ ...r, relation: null })).toBe("Kumar asks you to join Our family.");
  expect(joiningMeans(1)).toMatch(/^1 person is in it/);
});

it("names a relative in the reader's language, or beside the English word", () => {
  const k = { label: "maternal aunt", native_label: "மாமி" };
  expect([kinName(k, "en-IN"), kinName(k, "en-IN", true), kinName(k, "ta-IN"), kinName({ label: "second cousin", native_label: null }, "ta-IN"), kinName(null, "en-IN")]).toEqual(["maternal aunt · மாமி", "maternal aunt", "மாமி", "second cousin", ""]);
});
it("finds the children a new husband or wife may also be the parent of", () => {
  const e = (from_person_id: string, to_person_id: string) => ({ from_person_id, to_person_id, type: "PARENT_OF" }), nodes = ["Leela", "Dhruv", "Mala"].map((name) => ({ id: name, name }));
  const tree = { nodes, edges: [e("mum", "Leela"), e("mum", "Dhruv"), e("mum", "Mala"), e("dad", "Mala")] } as never;
  expect(childrenOfOne(tree, "mum")).toEqual(["Leela", "Dhruv"]); expect(childrenOfOne(undefined, "mum")).toEqual([]); expect(alsoParentOf(["Leela", "Dhruv"])).toBe("Also the parent of Leela and Dhruv");
});
it("says who somebody is in the tree without the side, one word to a line", async () => {
  const { kinLines } = await import("./connection");
  const k = { label: "maternal great-grandfather", native_label: "கொள்ளுத்தாத்தா" };
  expect(kinLines(k, "en-IN")).toEqual(["great-grandfather", "கொள்ளுத்தாத்தா"]); expect(kinLines(k, "ta-IN")).toEqual(["கொள்ளுத்தாத்தா"]);
  expect(kinLines({ label: "paternal uncle", native_label: null }, "ta-IN")).toEqual(["uncle"]); expect(kinLines(null, "en-IN")).toEqual([]);
});
