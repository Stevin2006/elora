import type { Tree } from "@elora/shared-types";
import { expect, it } from "vitest";
import { byCloseness } from "./near";
it("puts the closest relatives first and leaves the viewer out", () => {
  const node = (id: string, generation: number) => ({ id, name: id, generation }), edge = (a: string, b: string) => ({ from_person_id: a, to_person_id: b });
  const tree = { root_person_id: "me", nodes: [node("cousin", 0), node("me", 0), node("amma", 1), node("stranger", 0), node("thatha", 2)], edges: [edge("amma", "me"), edge("thatha", "amma"), edge("aunt", "cousin"), edge("thatha", "aunt")] } as unknown as Tree;
  expect(byCloseness(tree).map((n) => n.id)).toEqual(["amma", "thatha", "cousin", "stranger"]);
  expect(byCloseness(undefined)).toEqual([]);
});
