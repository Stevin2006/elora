import type { Discovery, FamilyRequest, JoinSuggestion, Kin, Tree } from "@elora/shared-types";

/** Sizes for the small tree that shows how two people connect. `top` is where each photo's middle sits. */
export const LINK = { w: 96, min: 62, h: 116, top: 40, face: 46 };
type Step = { step?: string | null };
const RISE: Record<string, number> = { parent: -1, child: 1 };

/** Places a path of relatives like a family tree: parents a row up, children a row down, brothers, sisters and couples side by side. */
export function connection(path: readonly Step[], room = Infinity) {
  const w = Math.max(LINK.min, Math.min(LINK.w, Math.floor(room / path.length))); // narrower columns before it has to scroll
  let row = 0;
  const rows = path.map((s, i) => (i ? (row += RISE[s.step ?? ""] ?? 0) : 0)), first = Math.min(0, ...rows);
  const at = rows.map((r, i) => ({ x: i * w + w / 2, y: (r - first) * LINK.h + LINK.top }));
  const lines = path.slice(1).map(({ step }, i) => {
    const a = at[i]!, b = at[i + 1]!, roof = a.y - LINK.face / 2 - 12;
    const d = step === "parent" ? `M${a.x} ${a.y}V${b.y}H${b.x}` : step === "child" ? `M${a.x} ${a.y}H${b.x}V${b.y}`
      : step === "sibling" ? `M${a.x} ${a.y}V${roof}H${b.x}V${b.y}` : `M${a.x} ${a.y}H${b.x}`;
    return { d, couple: step === "spouse" ? { x: (a.x + b.x) / 2, y: a.y } : null };
  });
  return { column: w, width: path.length * w, height: (Math.max(0, ...rows) - first + 1) * LINK.h, at, lines };
}

/** One line on who someone is to me, for lists of people. */
export function standing(d: Pick<Discovery, "relationships" | "in_my_networks" | "friendship" | "username">): string {
  if (d.relationships[0]) return `Your ${d.relationships[0].label}`;
  if (d.in_my_networks) return "In your family";
  return `${d.username ? `@${d.username}` : ""}${d.friendship === "FRIENDS" ? " · Your friend" : ""}`;
}
export const mutuals = (n: number) => (n ? `${n} mutual friend${n === 1 ? "" : "s"}` : "");
/** Names a few shared friends: "Asha, Bala and 3 others". */
export function mutualNames(names: readonly string[]): string {
  const few = names.slice(0, names.length > 3 ? 2 : 3).map((n) => n.split(" ")[0]!), rest = names.length - few.length;
  if (rest) return `${few.join(", ")} and ${rest} others`;
  return few.length > 1 ? `${few.slice(0, -1).join(", ")} and ${few.at(-1)}` : few[0] ?? "";
}

/** What someone is asked, in one sentence, such as "Kumar asks you to join Our family as Kumar's wife." */
export const askedToJoin = (r: FamilyRequest) =>
  `${r.person.name} asks you to join ${r.family_name}${r.relation ? ` as ${r.anchor_name}'s ${r.relation}` : ""}.`;
export const joiningMeans = (n: number) =>
  `${n} ${n === 1 ? "person is" : "people are"} in it. If you accept, you see its posts, stories and chat, and its members can message and call you.`;
export const notInYet = (s: JoinSuggestion) =>
  `${s.person.name} is your ${s.person.relationship?.label ?? "husband or wife"}, but isn't in ${s.family_name}.`;

/** What I call a relative. With English menus, the word from my own language stands beside the English one. */
export const kinName = (k: Kin | null | undefined, menus: string, short = false) =>
  !k ? "" : menus !== "en-IN" ? k.native_label ?? k.label : k.native_label && !short ? `${k.label} · ${k.native_label}` : k.label;

/** The same in the tree, one word to a line. The side is left out there: where somebody stands already shows it. */
export function kinLines(k: Kin | null | undefined, menus: string): string[] {
  if (!k) return [];
  const label = k.label.replace(/^(maternal|paternal) /, "");
  return menus !== "en-IN" ? [k.native_label ?? label] : k.native_label ? [label, k.native_label] : [label];
}

/** The children of `id` who have no second parent in the tree: a new husband or wife may be theirs too. */
export function childrenOfOne(tree: Tree | undefined, id: string): string[] {
  const up = (tree?.edges ?? []).filter((e) => e.type === "PARENT_OF");
  return up.filter((e) => e.from_person_id === id && up.filter((x) => x.to_person_id === e.to_person_id).length === 1).map((e) => tree!.nodes.find((n) => n.id === e.to_person_id)?.name ?? "").filter(Boolean);
}
export const alsoParentOf = (names: readonly string[]) => `Also the parent of ${mutualNames(names)}`;
