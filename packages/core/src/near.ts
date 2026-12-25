import type { Tree, TreeNode } from "@elora/shared-types";

/** Everyone else on the tree, fewest steps away from the viewer first: parents and siblings before cousins. */
export function byCloseness(tree?: Pick<Tree, "root_person_id" | "nodes" | "edges">): TreeNode[] {
  if (!tree) return [];
  const steps = new Map<string, number>(), queue: string[] = [];
  if (tree.root_person_id) { steps.set(tree.root_person_id, 0); queue.push(tree.root_person_id); }
  for (let at = queue.shift(); at; at = queue.shift()) for (const e of tree.edges) {
    const next = e.from_person_id === at ? e.to_person_id : e.to_person_id === at ? e.from_person_id : null;
    if (next && !steps.has(next)) { steps.set(next, steps.get(at)! + 1); queue.push(next); }
  }
  const far = (n: TreeNode) => steps.get(n.id) ?? 99;
  return tree.nodes.filter((n) => n.id !== tree.root_person_id).sort((a, b) => far(a) - far(b) || Math.abs(a.generation) - Math.abs(b.generation) || a.name.localeCompare(b.name));
}
