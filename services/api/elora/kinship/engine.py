"""Deterministic kinship. No LLM, no I/O: edges in, classified relationship paths out.

A path is a string of steps from the viewer: U (to a parent), D (to a child), S (to a sibling),
P (to a spouse). Collateral kinship reduces to (up, down) generation counts, where S counts as one
up and one down. So mother -> sister -> daughter is U S D = (2, 2) = first cousin.
"""
from collections import defaultdict, deque
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date
from uuid import UUID

PARENTAL = {"PARENT_OF": "BIOLOGICAL", "ADOPTIVE_PARENT_OF": "ADOPTIVE", "STEP_PARENT_OF": "STEP",
            "GUARDIAN_OF": "GUARDIAN"}
SYMMETRIC = {"SPOUSE_OF", "SIBLING_OF", "HALF_SIBLING_OF"}
EDGE_TYPES = {*PARENTAL, *SYMMETRIC}
MAX_DEPTH = 8


@dataclass(frozen=True)
class Edge:
    source: UUID
    target: UUID
    type: str
    verified: bool = False


@dataclass(frozen=True)
class Node:
    id: UUID
    name: str = ""
    gender: str = "UNSPECIFIED"
    birth_date: date | None = None


@dataclass(frozen=True)
class Step:
    kind: str  # U D S P
    link: str  # BIOLOGICAL ADOPTIVE STEP GUARDIAN FULL HALF MARRIAGE
    to: UUID
    verified: bool = False


@dataclass
class Relationship:
    code: str  # base term, e.g. COUSIN, AUNT_UNCLE, PARENT_IN_LAW
    path: list[UUID]
    steps: str
    side: str | None = None  # MATERNAL | PATERNAL
    qualifier: str | None = None  # STEP ADOPTIVE GUARDIAN HALF BY_MARRIAGE
    greats: int = 0
    cousin_degree: int | None = None
    removed: int = 0
    generation: int = 0  # positive: older generation than the viewer
    gender: str = "UNSPECIFIED"
    elder: bool | None = None  # elder or younger than the linking parent / viewer, when dates are known
    verified: bool = False
    names: list[str] = field(default_factory=list)
    genders: list[str] = field(default_factory=list)  # of everyone on the path, starting with the viewer


class FamilyGraph:
    def __init__(self, nodes: Iterable[Node], edges: Iterable[Edge]):
        self.nodes = {n.id: n for n in nodes}
        self.adj: dict[UUID, list[Step]] = defaultdict(list)
        self.parents: dict[UUID, dict[UUID, str]] = defaultdict(dict)
        self.children: dict[UUID, dict[UUID, str]] = defaultdict(dict)
        self._seen: set[tuple] = set()
        for e in edges:
            self.add(e)

    def add(self, e: Edge) -> None:
        if e.source not in self.nodes or e.target not in self.nodes:
            return
        key = (e.type, *(sorted((e.source, e.target), key=str) if e.type in SYMMETRIC else (e.source, e.target)))
        if key in self._seen:  # the same fact may be stated in two networks
            return
        self._seen.add(key)
        if e.type in PARENTAL:
            link = PARENTAL[e.type]
            self.adj[e.source].append(Step("D", link, e.target, e.verified))
            self.adj[e.target].append(Step("U", link, e.source, e.verified))
            self.parents[e.target][e.source] = link
            self.children[e.source][e.target] = link
        else:
            kind, link = {"SPOUSE_OF": ("P", "MARRIAGE"), "SIBLING_OF": ("S", "FULL"),
                          "HALF_SIBLING_OF": ("S", "HALF")}[e.type]
            self.adj[e.source].append(Step(kind, link, e.target, e.verified))
            self.adj[e.target].append(Step(kind, link, e.source, e.verified))

    # ---------------------------------------------------------------- what one new link brings with it
    def linked(self, a: UUID, b: UUID, kind: str | None = None) -> bool:
        """Whether they are tied directly, in either direction: at all, or by this kind of link."""
        return any({a, b} == {x, y} and kind in (None, k) for k, x, y in self._seen)

    def _birth_parents(self, x: UUID) -> list[UUID]:
        return [p for p, link in self.parents[x].items() if link == "BIOLOGICAL"]

    def _spouses(self, x: UUID) -> list[UUID]:
        return [s.to for s in self.adj[x] if s.kind == "P"]

    def children_of_one(self, x: UUID) -> list[UUID]:
        """The birth children whose other parent isn't recorded."""
        return [c for c, link in self.children[x].items() if link == "BIOLOGICAL" and len(self._birth_parents(c)) == 1]

    def follows(self, e: Edge, *, child_added: bool = False) -> list[Edge]:
        """The links a family expects along with a new one: full brothers and sisters have the same two parents, someone's
        child is also their only partner's, and two parents who have no other partner are a couple. Half-siblings,
        step-parents and adoption have their own links, so nothing is assumed from those."""
        if e.type not in ("PARENT_OF", "SIBLING_OF"):
            return []
        group = self._full_siblings(e.target)
        parents = list(dict.fromkeys(p for x in sorted(group, key=str) for p in self._birth_parents(x)))
        if child_added and len(parents) == 1 and len(partners := self._spouses(e.source)) == 1:
            parents += partners
        if len(parents) > 2:  # they can't all be right, so leave it to the family
            return []
        out = [Edge(p, x, "PARENT_OF") for p in parents for x in sorted(group, key=str) if p not in self.parents[x]]
        if len(parents) == 2 and not any(self._spouses(p) for p in parents):
            out.append(Edge(parents[0], parents[1], "SPOUSE_OF"))
        return out

    # ---------------------------------------------------------------- path discovery
    def paths(self, start: UUID, end: UUID, limit: int = 5, depth: int = MAX_DEPTH) -> list[list[Step]]:
        """Shortest simple paths that describe a meaningful kinship, breadth first and bounded."""
        if start == end or start not in self.nodes or end not in self.nodes:
            return []
        found: list[list[Step]] = []
        queue: deque[tuple[UUID, tuple[Step, ...], str]] = deque([(start, (), "START")])
        expanded = 0
        while queue and len(found) < limit and expanded < 20_000:
            at, steps, state = queue.popleft()
            expanded += 1
            if len(steps) >= depth:
                continue
            visited = {start, *(x.to for x in steps)}
            for step in self.adj[at]:
                nxt = _next_state(state, step.kind)
                if nxt is None or step.to in visited or self._detour(start, steps, step):
                    continue
                path = (*steps, step)
                if step.to == end:
                    found.append(list(path))
                else:
                    queue.append((step.to, path, nxt))
        return found

    def _detour(self, start: UUID, steps: tuple[Step, ...], step: Step) -> bool:
        """"Father's wife" isn't a second relationship when she is simply the mother."""
        if not steps:
            return False
        before = steps[-2].to if len(steps) > 1 else start
        turn = steps[-1].kind + step.kind
        return (turn in ("UP", "SU") and step.to in self.parents[before]) or \
               (turn in ("PD", "DS") and step.to in self.children[before])

    def relationships(self, start: UUID, end: UUID, limit: int = 3) -> list[Relationship]:
        out: list[Relationship] = []
        seen: set[tuple] = set()
        for path in self.paths(start, end, limit=12):
            rel = self.classify(start, path)
            key = (rel.code, rel.side, rel.qualifier, rel.greats, rel.cousin_degree, rel.removed)
            if key not in seen:
                seen.add(key)
                out.append(rel)
        # Blood and adoption are stated before marriage links; then fewer steps first.
        out.sort(key=lambda r: ("P" in r.steps, r.qualifier in ("STEP", "GUARDIAN"), len(r.steps)))
        return out[:limit]

    # ---------------------------------------------------------------- classification
    def classify(self, start: UUID, path: list[Step]) -> Relationship:
        kinds = "".join(x.kind for x in path)
        ids = [start, *(x.to for x in path)]
        target = self.nodes[ids[-1]]
        lead = kinds.startswith("P")
        trail = len(kinds) > 1 and kinds.endswith("P")
        core = kinds[1 if lead else 0: len(kinds) - 1 if trail else len(kinds)]
        up = core.count("U") + core.count("S")
        down = core.count("D") + core.count("S")
        rel = Relationship(code="RELATIVE", path=ids, steps=kinds, gender=target.gender, generation=up - down,
                           verified=all(x.verified for x in path), names=[self.nodes[i].name for i in ids],
                           genders=[self.nodes[i].gender for i in ids])
        links = {x.link for x in path}

        first_up = next((x for x in path if x.kind == "U"), None)
        if up >= 1 and first_up and not (up == 1 and down == 0) and not lead:
            sex = self.nodes[first_up.to].gender
            if up >= 2:
                rel.side = {"FEMALE": "MATERNAL", "MALE": "PATERNAL"}.get(sex)

        if up == 0 and down == 0:
            rel.code = "SPOUSE"
        elif down == 0:
            rel.code, rel.greats = ("PARENT", 0) if up == 1 else ("GRANDPARENT", up - 2)
        elif up == 0:
            rel.code, rel.greats = ("CHILD", 0) if down == 1 else ("GRANDCHILD", down - 2)
        elif up == 1 and down == 1:
            rel.code = "SIBLING"
            if "HALF" in links or self._half(start if not lead else ids[1], ids[-1] if not trail else ids[-2], path):
                rel.qualifier = "HALF"
        elif down == 1:
            rel.code, rel.greats = "AUNT_UNCLE", up - 2
        elif up == 1:
            rel.code, rel.greats = "NIECE_NEPHEW", down - 2
        else:
            rel.code, rel.cousin_degree, rel.removed = "COUSIN", min(up, down) - 1, abs(up - down)

        for link in ("STEP", "ADOPTIVE", "GUARDIAN"):
            if link in links and rel.qualifier is None:
                rel.qualifier = link

        if kinds == "PD":  # spouse's child who is not recorded as mine
            rel.code, rel.qualifier, rel.generation = "CHILD", "STEP", -1
        elif kinds == "UP":  # parent's spouse who is not recorded as my parent
            rel.code, rel.qualifier = "PARENT", "STEP"
        elif kinds == "UPD":
            rel.code, rel.qualifier, rel.side = "SIBLING", "STEP", None
        elif kinds == "DPU":
            rel.code, rel.generation = "CHILDS_PARENT_IN_LAW", 0
        elif lead or trail:
            if not lead and rel.code in ("AUNT_UNCLE", "GRANDPARENT"):
                rel.qualifier = "BY_MARRIAGE"
            elif rel.code in ("PARENT", "CHILD", "SIBLING"):
                rel.code += "_IN_LAW"
                rel.qualifier = None
            elif rel.code != "SPOUSE":
                rel.qualifier = "SPOUSES" if lead else "SPOUSE_OF"
        rel.elder = self._elder(rel, ids, path, target)
        return rel

    def _half(self, a: UUID, b: UUID, path: list[Step]) -> bool:
        """Half only when both birth parents of both people are known and exactly one is shared."""
        def bio(x):
            return {p for p, link in self.parents[x].items() if link == "BIOLOGICAL"}
        pa, pb = bio(a), bio(b)
        return len(pa) == 2 and len(pb) == 2 and len(pa & pb) == 1

    def _elder(self, rel: Relationship, ids, path, target: Node) -> bool | None:
        """Indian kinship terms often depend on age relative to me or to my linking parent."""
        ref: Node | None = None
        me = 1 if rel.steps.startswith("P") else 0  # among my wife's or husband's relatives, their age counts
        who = self.nodes[ids[-2]] if len(path) > 1 and rel.steps.endswith("P") else target
        if rel.generation == 0 and rel.code in ("SIBLING", "COUSIN", "SIBLING_IN_LAW"):
            ref = self.nodes[ids[me]]
        elif rel.generation == 1 and rel.code in ("AUNT_UNCLE", "COUSIN") and path[me].kind == "U":
            ref = self.nodes[ids[me + 1]]
        if ref and ref.birth_date and who.birth_date and ref.birth_date != who.birth_date:
            return who.birth_date < ref.birth_date
        return None

    # ---------------------------------------------------------------- integrity
    def ancestors(self, person: UUID) -> set[UUID]:
        seen: set[UUID] = set()
        stack = [person]
        while stack:
            for p in self.parents[stack.pop()]:
                if p not in seen:
                    seen.add(p)
                    stack.append(p)
        return seen

    def close_blood(self, a: UUID, b: UUID) -> bool:
        """Brother and sister, by a link or by a shared parent, or one the other's ancestor. Step-relations aren't, and
        neither are cousins or an uncle and niece: families here do marry them."""
        def kept(x: UUID) -> set[UUID]:
            return {p for p, link in self.parents[x].items() if link in ("BIOLOGICAL", "ADOPTIVE")}
        ours, theirs = self._full_siblings(a), self._full_siblings(b)
        return b in ours or any(s.kind == "S" and s.to == b for s in self.adj[a]) \
            or bool(set().union(*map(kept, ours)) & set().union(*map(kept, theirs))) \
            or a in self.ancestors(b) or b in self.ancestors(a)

    def _full_siblings(self, x: UUID) -> set[UUID]:
        """With x. A full brother's full brother is a brother, even where nobody recorded it."""
        group, todo = {x}, [x]
        while todo:
            for s in self.adj[todo.pop()]:
                if s.kind == "S" and s.link == "FULL" and s.to not in group:
                    group.add(s.to)
                    todo.append(s.to)
        return group

    def _couples_near(self, *people: UUID) -> set[frozenset]:
        """Husband and wife, or two birth parents of one child, among everybody a new link could tie closer."""
        near, todo = set(people), list(people)
        while todo:
            at = todo.pop()
            for n in [*(s.to for s in self.adj[at] if s.kind == "S"), *self.children[at]]:
                if n not in near:
                    near.add(n)
                    todo.append(n)
        out = {frozenset((x, y)) for x in near for y in self._spouses(x)}
        for x in near:
            for child, link in self.children[x].items():
                if link == "BIOLOGICAL":
                    out |= {frozenset((x, p)) for p in self._birth_parents(child) if p != x}
        return out

    def problems_with(self, e: Edge) -> list[str]:
        """Contradictions that would be introduced by adding this edge."""
        out: list[str] = []
        a, b = self.nodes.get(e.source), self.nodes.get(e.target)
        if e.source == e.target:
            return ["SELF_RELATIONSHIP"]
        if a is None or b is None:
            return ["UNKNOWN_PERSON"]
        up_a, up_b = self.ancestors(e.source), self.ancestors(e.target)
        if e.type in PARENTAL:
            if e.target in up_a:
                out.append("CYCLE")
            if e.type == "PARENT_OF":
                bio = [p for p, link in self.parents[e.target].items() if link == "BIOLOGICAL"]
                if e.source not in bio and len(bio) >= 2:
                    out.append("TOO_MANY_BIRTH_PARENTS")
            if e.type in ("PARENT_OF", "ADOPTIVE_PARENT_OF") and a.birth_date and b.birth_date \
                    and a.birth_date >= b.birth_date:
                out.append("PARENT_YOUNGER_THAN_CHILD")
            if any(s.kind == "S" and s.to == e.target for s in self.adj[e.source]):
                out.append("ALREADY_SIBLINGS")
        elif e.source in up_b or e.target in up_a:
            out.append("ALREADY_ANCESTOR")
        if out:
            return out
        if e.type == "SPOUSE_OF":
            return ["COUPLE_TOO_CLOSE"] if self.close_blood(e.source, e.target) else []
        if e.type == "PARENT_OF" and any(p != e.source and self.close_blood(p, e.source) for p in self._birth_parents(e.target)):
            return ["PARENTS_TOO_CLOSE"]
        if e.type in ("STEP_PARENT_OF", "GUARDIAN_OF"):
            return []
        # The link itself is fine, but it may make a couple who are already there brother and sister.
        fine = [c for c in self._couples_near(e.source, e.target) if not self.close_blood(*c)]
        after = FamilyGraph(self.nodes.values(), [Edge(x, y, k) for k, x, y in self._seen] + [e])
        return ["MAKES_COUPLE_TOO_CLOSE"] if any(after.close_blood(*c) for c in fine) else []

    def branches(self, root: UUID) -> dict[UUID, set[str]]:
        """Trace both sides independently, without the display path count or depth limits."""
        result: dict[UUID, set[str]] = defaultdict(set)
        parents = set(self.parents[root])
        for parent in parents:
            side = {"FEMALE": "MATERNAL", "MALE": "PATERNAL"}.get(self.nodes[parent].gender)
            if not side:
                continue
            result[parent].add(side)
            # Include ancestors, their other descendants and spouses, plus explicit sibling links.
            # Never walk back down through a parent into the viewer's own household.
            ancestors = self.ancestors(parent)
            todo = list(ancestors)
            for person in ancestors | {parent}:
                todo.extend(s.to for s in self.adj[person] if s.kind == "S")
            seen = parents | {root}
            while todo:
                person = todo.pop()
                if person in seen:
                    continue
                seen.add(person)
                result[person].add(side)
                todo.extend(self.children[person])
                for partner in self._spouses(person):
                    if partner != root and partner not in parents:
                        result[partner].add(side)
        return result

    def rows(self, root: UUID | None, people: Iterable[UUID]) -> dict[UUID, int]:
        """The generation of everyone. People with no link to the root are placed among themselves, youngest at 0."""
        level = self.neighbourhood(root, depth=len(self.nodes)) if root else {}
        for p in sorted(people, key=str):
            if p not in level:
                group = {k: v for k, v in self.neighbourhood(p, depth=len(self.nodes)).items() if k not in level}
                low = min(group.values())
                level |= {k: v - low for k, v in group.items()}
        return level

    def neighbourhood(self, root: UUID, depth: int = 6) -> dict[UUID, int]:
        """Generation offset of everyone within reach of root (0 = same generation, 1 = parents)."""
        level = {root: 0}
        queue = deque([(root, 0)])
        while queue:
            at, d = queue.popleft()
            if d >= depth:
                continue
            for s in self.adj[at]:
                if s.to not in level:
                    level[s.to] = level[at] + {"U": 1, "D": -1}.get(s.kind, 0)
                    queue.append((s.to, d + 1))
        return level


def _next_state(state: str, step: str) -> str | None:
    """Grammar of meaningful kinship: spouse? up* sibling? down* spouse?, plus a few in-law shapes."""
    table = {
        "START": {"P": "LEAD", "U": "UP", "S": "ACROSS", "D": "DOWN"},
        "LEAD": {"U": "UP", "S": "ACROSS", "D": "DOWN"},
        "UP": {"U": "UP", "S": "ACROSS", "D": "ACROSS", "P": "UP_SPOUSE"},
        "ACROSS": {"D": "ACROSS", "P": "END"},
        "DOWN": {"D": "DOWN", "P": "DOWN_SPOUSE"},
        "UP_SPOUSE": {"D": "END"},  # step-sibling
        "DOWN_SPOUSE": {"U": "END"},  # child's parents-in-law
    }
    return table.get(state, {}).get(step)
