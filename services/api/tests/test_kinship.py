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
    ("me", "aunt", "maternal aunt"), ("me", "uncle", "maternal uncle"),
    ("me", "dadbro", "paternal uncle"), ("me", "anjali", "maternal cousin"),
    ("me", "cousinp", "paternal cousin"), ("me", "anjalikid", "maternal nephew"),
    ("kid", "anjalikid", "paternal second cousin"), ("kid", "anjali", "paternal aunt"),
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
        "Anjali is your mother's sister's daughter, making her your maternal cousin."
    w = World("me:m mom:f aunt:f anjali:f", ("mom", P, "me"), ("mom", SIB, "aunt"), ("aunt", P, "anjali"))
    r = w.rel("me", "anjali")
    assert explain("Anjali", r, [w.g.nodes[i].gender for i in r.path[1:]]) == \
        "Anjali is your mother's sister's daughter, making her your maternal cousin."


def test_native_terms_use_side_and_relative_age(big):
    assert native(big.rel("me", "dadbro"), "ta-IN") == "பெரியப்பா"
    assert native(big.rel("me", "dadbro2"), "ta-IN") == "சித்தப்பா"
    assert native(big.rel("me", "gma"), "hi-IN") == "नानी"
    assert native(big.rel("me", "aunt"), "ml-IN") == "വല്യമ്മ"
    assert native(big.rel("me", "anjali"), "ta-IN") == "தங்கை"  # a mother's sister's daughter is a sister
    assert native(big.rel("kid", "anjalikid"), "ta-IN") is None  # no guessing


@pytest.fixture
def married():
    """My mother's cousin and his wife, and my wife's relatives on both sides."""
    return World(
        "me:m:1996 mum:f:1970 dad:m:1965 grandma:f:1945 greataunt:f:1950 cousin:m:1968 cousinwife:f:1972 wife:f:1998 "
        "wifemum:f:1972 wifedad:m:1968 wifegran:f:1948 wifegreat:m:1920 wifeuncle:m:1975 wifeuncles:f:1978 "
        "wifeaunt:f:1966 wifecousin:m:2001 wifesis:f:2000 wifesishub:m:1997 niece:f:2022 mumbro:m:1975 mumbrowife:f:1978 "
        "mumbroson:m:2002 dadsis:f:1968 dadsisdaughter:f:1994 brother:m:1990 brotherwife:f:1992 brotherson:m:2018",
        ("mum", P, "me"), ("dad", P, "me"), ("grandma", P, "mum"), ("grandma", SIB, "greataunt"),
        ("greataunt", P, "cousin"), ("cousin", SP, "cousinwife"), ("me", SP, "wife"), ("wifemum", P, "wife"),
        ("wifedad", P, "wife"), ("wifegran", P, "wifemum"), ("wifegreat", P, "wifegran"), ("wifegran", P, "wifeuncle"),
        ("wifeuncle", SP, "wifeuncles"), ("wifedad", SIB, "wifeaunt"), ("wifeuncle", P, "wifecousin"),
        ("wifemum", P, "wifesis"), ("wifedad", P, "wifesis"), ("wifesis", SP, "wifesishub"), ("wifesis", P, "niece"),
        ("grandma", P, "mumbro"), ("mumbro", SP, "mumbrowife"), ("mumbro", P, "mumbroson"), ("dad", SIB, "dadsis"),
        ("dadsis", P, "dadsisdaughter"), ("mum", P, "brother"), ("dad", P, "brother"), ("brother", SP, "brotherwife"),
        ("brother", P, "brotherson"))


@pytest.mark.parametrize("who,en,ta,ml,hi", [
    ("cousin", "maternal uncle", "மாமா", "അമ്മാവൻ", "मामा"),
    ("cousinwife", "maternal aunt", "மாமி", "അമ്മായി", "मामी"),
    ("greataunt", "maternal great-aunt", "பாட்டி", "മുത്തശ്ശി", "नानी"),
    ("wifemum", "mother-in-law", "மாமியார்", "അമ്മായിയമ്മ", "सास"),
    ("wifegran", "grandmother", "பாட்டி", "മുത്തശ്ശി", "नानी"),
    ("wifegreat", "great-grandfather", "கொள்ளுத்தாத்தா", "മുതുമുത്തച്ഛൻ", "परनाना"),
    ("wifeuncle", "uncle", "மாமா", "അമ്മാവൻ", "मामा"), ("wifeuncles", "aunt", "அத்தை", "അമ്മായി", "मामी"),
    ("wifeaunt", "aunt", "அத்தை", "അമ്മായി", "बुआ"),
    ("wifecousin", "brother-in-law", "மச்சான்", "അളിയൻ", "साला"),
    ("wifesis", "sister-in-law", "மச்சினி", "ഭാര്യാസഹോദരി", "साली"),
    ("wifesishub", "brother-in-law", "சகலை", None, "साढ़ू"), ("niece", "niece", None, "മരുമകൾ", "भांजी"),
    ("mumbro", "maternal uncle", "மாமா", "അമ്മാവൻ", "मामा"),
    ("mumbrowife", "maternal aunt", "மாமி", "അമ്മായി", "मामी"),
    ("mumbroson", "maternal cousin", "மாமா மகன்", "അമ്മാവന്റെ മകൻ", "ममेरा भाई"),
    ("dadsis", "paternal aunt", "அத்தை", "അമ്മായി", "बुआ"),
    ("dadsisdaughter", "paternal cousin", "அத்தை மகள்", "അമ്മായിയുടെ മകൾ", "फुफेरी बहन"),
    ("brother", "brother", "அண்ணன்", "ചേട്ടൻ", "बड़ा भाई"),
    ("brotherwife", "sister-in-law", "அண்ணி", "ചേട്ടത്തി", "भाभी"),
    ("brotherson", "nephew", "சகோதரர் மகன்", "മരുമകൻ", "भतीजा"),
])
def test_relatives_have_the_names_people_call_them(married, who, en, ta, ml, hi):
    r = married.rel("me", who)
    assert (english(r), native(r, "ta-IN"), native(r, "ml-IN"), native(r, "hi-IN")) == (en, ta, ml, hi)


def test_a_wife_has_her_own_names_for_the_same_people(married):
    names = {w: native(married.rel("wife", w), "ta-IN") for w in ("brother", "dadsisdaughter", "brotherwife", "mum")}
    assert names == {"brother": "கொழுந்தனார்", "dadsisdaughter": "நாத்தனார்", "brotherwife": "ஓரகத்தி", "mum": "மாமியார்"}


def test_the_sentence_uses_short_steps(married):
    def said(who):
        r = married.rel("me", who)
        return explain("Rani", r, r.genders[1:])
    assert said("cousinwife") == "Rani is your maternal grandmother's sister's son's wife, making her your maternal aunt."
    assert said("wifegran") == "Rani is your wife's maternal grandmother, making her your grandmother."
    assert said("wifemum") == "Rani is your wife's mother, making her your mother-in-law."
    assert said("grandma") == "Rani is your maternal grandmother."


def test_people_who_are_not_linked_to_me_still_stand_in_the_right_rows():
    w = World("me:m father:m son:m alone:f", ("father", "ADOPTIVE_PARENT_OF", "son"))
    rows = w.g.rows(w.ids["me"], w.ids.values())
    assert {n: rows[i] for n, i in w.ids.items()} == {"me": 0, "father": 1, "son": 0, "alone": 0}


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


def test_brothers_and_sisters_cannot_be_a_couple_but_cousins_can():
    w = World("mum:f dad:m a:m b:f c:f half:m aunt:f uncle:m cousin:f niece:f step:f stepkid:f new:f",
              ("mum", P, "a"), ("dad", P, "a"), ("mum", P, "b"), ("dad", P, "b"), ("b", SIB, "c"), ("mum", P, "half"),
              ("mum", SIB, "aunt"), ("aunt", P, "cousin"), ("mum", SIB, "uncle"), ("half", SP, "step"), ("step", P, "stepkid"),
              ("b", P, "niece"))
    def wrong(x, kind, y):
        return w.g.problems_with(w.edge(x, kind, y))
    for x, y in (("a", "b"), ("b", "c"), ("a", "c"), ("half", "b")):  # by parents, by a link, through both, by one parent
        assert wrong(x, SP, y) == ["COUPLE_TOO_CLOSE"], (x, y)
    assert wrong("a", SP, "mum") == ["ALREADY_ANCESTOR"]
    for x, y in (("a", "cousin"), ("uncle", "b"), ("a", "stepkid"), ("a", "new")):  # families here do marry these
        assert wrong(x, SP, y) == [], (x, y)
    assert wrong("a", P, "niece") == ["PARENTS_TOO_CLOSE"]  # the sister's child can't be his too
    assert wrong("a", "GUARDIAN_OF", "niece") == [] and wrong("new", P, "niece") == []


def test_a_link_that_would_turn_a_couple_into_siblings_is_refused():
    w = World("meera:f devan:m wife:f kid:f", ("meera", P, "devan"), ("devan", SP, "wife"), ("wife", P, "kid"))
    assert w.g.problems_with(w.edge("meera", P, "wife")) == ["MAKES_COUPLE_TOO_CLOSE"]
    assert w.g.problems_with(w.edge("devan", SIB, "wife")) == ["MAKES_COUPLE_TOO_CLOSE"]
    assert w.g.problems_with(w.edge("devan", P, "kid")) == []
    old = World("p:f x:m y:f z:f", ("p", P, "x"), ("p", P, "y"), ("x", SP, "y"))
    assert old.g.problems_with(old.edge("p", P, "z")) == []  # a mistake already there doesn't block the rest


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


def test_deep_lineage_keeps_both_top_parents_together():
    people = [Node(uuid4()) for _ in range(16)]
    chain = [Edge(people[i + 1].id, people[i].id, P) for i in range(14)]
    graph = FamilyGraph(people, [*chain, Edge(people[15].id, people[13].id, P)])
    levels = graph.rows(people[0].id, graph.nodes)
    assert levels[people[14].id] == levels[people[15].id] == 14


@pytest.mark.parametrize("gender", ["f", "m", "x"])
def test_multiple_spouses_do_not_assume_a_second_parent(gender):
    w = World(f"a:{gender} b:{gender} c:{gender} child:x", ("a", SP, "b"), ("a", SP, "c"), ("a", P, "child"))
    assert w.rel("a", "b").code == w.rel("a", "c").code == "SPOUSE"
    assert not w.g.follows(w.edge("a", P, "child"), child_added=True)


def test_branches_keep_shared_ancestors_but_do_not_cross_through_the_viewer():
    w = World("me:x mum:f dad:m aunt:f cousin:x shared:x sibling:x", ("mum", P, "me"), ("dad", P, "me"),
              ("shared", P, "mum"), ("shared", P, "dad"), ("mum", SIB, "aunt"), ("aunt", P, "cousin"),
              ("mum", P, "sibling"), ("dad", P, "sibling"))
    branches = w.g.branches(w.ids["me"])
    assert branches[w.ids["shared"]] == {"MATERNAL", "PATERNAL"}
    assert branches[w.ids["cousin"]] == {"MATERNAL"}
    assert w.ids["sibling"] not in branches and w.ids["me"] not in branches
