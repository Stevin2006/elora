from datetime import date
from uuid import UUID, uuid4

import pytest

from elora.kinship.engine import Edge, FamilyGraph, Node
from elora.kinship.labels import english, explain, native

G = {"m": "MALE", "f": "FEMALE", "x": "UNSPECIFIED"}


class World:
    """People are declared as 'name:sex[:birth year]'; edges as (from, TYPE, to)."""

    def __init__(self, people: str, *edges):
        self.ids: dict[str, UUID] = {}
        nodes = []
        for spec in people.split():
            name, sex, *year = spec.split(":")
            self.ids[name] = uuid4()
            nodes.append(Node(self.ids[name], name.title(), G[sex], date(int(year[0]), 1, 1) if year else None))
        self.g = FamilyGraph(nodes, [Edge(self.ids[a], self.ids[b], t) for a, t, b in edges])

    def rel(self, a, b):
        found = self.g.relationships(self.ids[a], self.ids[b])
        return found[0] if found else None

    def label(self, a, b):
        r = self.rel(a, b)
        return english(r) if r else None

    def edge(self, a, t, b):
        return Edge(self.ids[a], self.ids[b], t)


P, SP, SIB = "PARENT_OF", "SPOUSE_OF", "SIBLING_OF"


@pytest.fixture
def big():
    return World(
        "gpa:m:1940 gma:f:1945 dad:m:1968 mom:f:1972 aunt:f:1970 uncle:m:1965 dadbro:m:1960 dadbro2:m:1975 "
        "me:m:2000 sis:f:2003 anjali:f:2001 kid:f:2024 anjalikid:m:2025 wife:f:2000 wifemom:f:1970 wifesis:f:2002 "
        "ggpa:m:1915 dgpa:m:1935 cousinp:m:1990 sishub:m:2000 stranger:f",
        ("ggpa", P, "gpa"), ("gpa", P, "mom"), ("gma", P, "mom"), ("gpa", P, "aunt"), ("gma", P, "aunt"),
        ("gpa", SP, "gma"), ("dgpa", P, "dad"), ("dgpa", P, "dadbro"), ("dgpa", P, "dadbro2"), ("dad", P, "me"),
        ("mom", P, "me"), ("dad", P, "sis"), ("mom", P, "sis"), ("dad", SP, "mom"), ("aunt", SP, "uncle"),
        ("aunt", P, "anjali"), ("me", P, "kid"), ("anjali", P, "anjalikid"), ("me", SP, "wife"), ("wife", P, "kid"),
        ("wifemom", P, "wife"), ("wifemom", P, "wifesis"), ("dadbro", P, "cousinp"), ("sis", SP, "sishub"))


@pytest.mark.parametrize("a,b,expected", [
    ("me", "dad", "father"), ("me", "sis", "sister"), ("me", "gma", "maternal grandmother"),
    ("me", "dgpa", "paternal grandfather"), ("me", "ggpa", "maternal great-grandfather"),
    ("me", "aunt", "maternal aunt"), ("me", "uncle", "maternal uncle by marriage"),
    ("me", "dadbro", "paternal uncle"), ("me", "anjali", "maternal first cousin"),
    ("me", "cousinp", "paternal first cousin"), ("me", "anjalikid", "maternal first cousin once removed"),
    ("kid", "anjalikid", "paternal second cousin"), ("kid", "anjali", "paternal first cousin once removed"),
    ("aunt", "me", "nephew"), ("aunt", "kid", "grandniece"), ("gma", "kid", "great-granddaughter"),
    ("me", "wifemom", "mother-in-law"), ("wifemom", "me", "son-in-law"), ("me", "wifesis", "sister-in-law"),
    ("me", "sishub", "brother-in-law"), ("mom", "wifemom", "child's mother-in-law"),
    ("me", "stranger", None), ("me", "me", None),
])
def test_inference(big, a, b, expected):
    assert big.label(a, b) == expected


def test_explanation_matches_product_example(big):
    r = big.rel("me", "anjali")
    genders = [big.g.nodes[i].gender for i in r.path[1:]]
    # Siblings known only through shared parents read the same as siblings stated directly.
    assert explain("Anjali", r, genders) == \
        "Anjali is your mother's sister's daughter, making her your maternal first cousin."
    w = World("me:m mom:f aunt:f anjali:f", ("mom", P, "me"), ("mom", SIB, "aunt"), ("aunt", P, "anjali"))
    r = w.rel("me", "anjali")
    assert explain("Anjali", r, [w.g.nodes[i].gender for i in r.path[1:]]) == \
        "Anjali is your mother's sister's daughter, making her your maternal first cousin."


def test_native_terms_use_side_and_relative_age(big):
    assert native(big.rel("me", "dadbro"), "ta-IN") == "பெரியப்பா"
    assert native(big.rel("me", "dadbro2"), "ta-IN") == "சித்தப்பா"
    assert native(big.rel("me", "gma"), "hi-IN") == "नानी"
    assert native(big.rel("me", "aunt"), "ml-IN") == "വല്യമ്മ"
    assert native(big.rel("me", "anjali"), "ta-IN") is None  # no guessing


def test_step_adoptive_half_and_guardian():
    w = World("me:m dad:m mom:f newwife:f stepsib:f half:m adopted:f ward:m",
              ("dad", P, "me"), ("mom", P, "me"), ("dad", SP, "newwife"), ("newwife", P, "stepsib"),
              ("dad", P, "half"), ("newwife", P, "half"), ("me", "ADOPTIVE_PARENT_OF", "adopted"),
              ("me", "GUARDIAN_OF", "ward"))
    assert w.label("me", "newwife") == "step-mother"
    assert w.label("me", "stepsib") == "step-sister"
    assert w.label("me", "half") == "half-brother"
    assert w.label("me", "adopted") == "adopted daughter"
    assert w.label("adopted", "me") == "adoptive father"
    assert w.label("me", "ward") == "ward"
    assert w.label("ward", "me") == "guardian"
    assert w.label("dad", "stepsib") == "step-daughter"


def test_multiple_valid_paths_are_all_reported():
    # Cousins who married: both relationships are true.
    w = World("g:m a:f b:m x:m y:f", ("g", P, "a"), ("g", P, "b"), ("a", P, "x"), ("b", P, "y"), ("x", SP, "y"))
    codes = {r.code for r in w.g.relationships(w.ids["x"], w.ids["y"])}
    assert codes == {"COUSIN", "SPOUSE"}


def test_contradictions_and_cycles():
    w = World("a:m:1950 b:m:1980 c:m:2010 d:f:1955 e:f:1960", ("a", P, "b"), ("b", P, "c"), ("d", P, "b"))
    assert w.g.problems_with(w.edge("c", P, "a")) == ["CYCLE", "PARENT_YOUNGER_THAN_CHILD"]
    assert "TOO_MANY_BIRTH_PARENTS" in w.g.problems_with(w.edge("e", P, "b"))
    assert w.g.problems_with(w.edge("e", "STEP_PARENT_OF", "b")) == []
    assert w.g.problems_with(w.edge("a", P, "a")) == ["SELF_RELATIONSHIP"]
    assert w.g.problems_with(w.edge("a", SP, "c")) == ["ALREADY_ANCESTOR"]


def test_existing_cycle_terminates():
    w = World("a:m b:m c:m", ("a", P, "b"), ("b", P, "c"), ("c", P, "a"))
    assert w.g.relationships(w.ids["a"], w.ids["c"])
    assert w.ids["a"] in w.g.ancestors(w.ids["a"])


def test_a_parents_spouse_who_is_also_the_parent_is_not_a_second_relationship():
    w = World("me:f mum:f dad:m gran:f grandpa:m sis:f second:f", ("mum", P, "me"), ("dad", P, "me"), ("mum", SP, "dad"),
              ("gran", P, "mum"), ("grandpa", P, "mum"), ("gran", SP, "grandpa"), ("mum", P, "sis"), ("dad", P, "sis"),
              ("dad", SP, "second"))

    def labels(a, b):
        return [english(r) for r in w.g.relationships(w.ids[a], w.ids[b])]
    assert labels("me", "mum") == ["mother"] and labels("mum", "me") == ["daughter"]
    assert labels("me", "gran") == ["maternal grandmother"] and labels("gran", "me") == ["granddaughter"]
    assert labels("me", "sis") == ["sister"]
    assert labels("me", "second") == ["step-mother"]  # a real second wife still counts
