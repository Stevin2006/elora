"""Localised kinship terms.

Tamil, Malayalam and Hindi name relatives by side and by age relative to the linking parent, so terms are looked
up from most to least specific. When no exact word is known the English description is returned rather than a guess.
Regional usage varies; see docs/FAMILY_GRAPH.md.
"""
from .engine import Relationship

M, F, X = "MALE", "FEMALE", "UNSPECIFIED"
_EN = {
    "PARENT": ("father", "mother", "parent"), "CHILD": ("son", "daughter", "child"),
    "SPOUSE": ("husband", "wife", "spouse"), "SIBLING": ("brother", "sister", "sibling"),
    "GRANDPARENT": ("grandfather", "grandmother", "grandparent"),
    "GRANDCHILD": ("grandson", "granddaughter", "grandchild"),
    "AUNT_UNCLE": ("uncle", "aunt", "aunt or uncle"), "NIECE_NEPHEW": ("nephew", "niece", "niece or nephew"),
    "PARENT_IN_LAW": ("father-in-law", "mother-in-law", "parent-in-law"),
    "CHILD_IN_LAW": ("son-in-law", "daughter-in-law", "child-in-law"),
    "SIBLING_IN_LAW": ("brother-in-law", "sister-in-law", "sibling-in-law"),
    "CHILDS_PARENT_IN_LAW": ("child's father-in-law", "child's mother-in-law", "child's parent-in-law"),
}
_IDX = {M: 0, F: 1}
_ORD = {1: "first", 2: "second", 3: "third"}


def english(r: Relationship) -> str:
    if r.code == "COUSIN":
        term = f"{_ORD.get(r.cousin_degree or 1, f'{r.cousin_degree}th')} cousin"
        if r.removed:
            term += {1: " once removed", 2: " twice removed"}.get(r.removed, f" {r.removed} times removed")
    elif r.code in _EN:
        term = _EN[r.code][_IDX.get(r.gender, 2)]
        if r.greats:
            great = "great-" * r.greats
            term = ("grand" if r.greats == 1 else "great-" * (r.greats - 1) + "grand") + term \
                if r.code == "NIECE_NEPHEW" else great + term
    else:
        term = "relative"
    q = r.qualifier
    if q == "HALF":
        term = f"half-{term}"
    elif q == "STEP":
        term = f"step-{term}"
    elif q == "ADOPTIVE":
        term = f"adopted {term}" if r.generation < 0 else f"adoptive {term}"
    elif q == "GUARDIAN":
        term = "guardian" if r.generation > 0 and r.steps == "U" else "ward" if r.steps == "D" else term
    if r.side:
        term = f"{r.side.lower()} {term}"
    if q == "BY_MARRIAGE":
        term += " by marriage"
    elif q == "SPOUSES":
        term = f"spouse's {term}"
    elif q == "SPOUSE_OF":
        term = f"spouse of your {_strip(r)}"
    return term


def _strip(r: Relationship) -> str:
    neutral = {"COUSIN": "cousin", "NIECE_NEPHEW": "niece or nephew", "GRANDCHILD": "grandchild"}
    return neutral.get(r.code, "relative")


# (code, side, gender, elder) -> term; None matches anything.
_TERMS: dict[str, dict[tuple, str]] = {
    "ta": {
        ("PARENT", None, M, None): "அப்பா", ("PARENT", None, F, None): "அம்மா",
        ("CHILD", None, M, None): "மகன்", ("CHILD", None, F, None): "மகள்",
        ("SPOUSE", None, M, None): "கணவர்", ("SPOUSE", None, F, None): "மனைவி",
        ("SIBLING", None, M, True): "அண்ணன்", ("SIBLING", None, M, False): "தம்பி",
        ("SIBLING", None, F, True): "அக்கா", ("SIBLING", None, F, False): "தங்கை",
        ("GRANDPARENT", None, M, None): "தாத்தா", ("GRANDPARENT", None, F, None): "பாட்டி",
        ("GRANDCHILD", None, M, None): "பேரன்", ("GRANDCHILD", None, F, None): "பேத்தி",
        ("AUNT_UNCLE", "PATERNAL", M, True): "பெரியப்பா", ("AUNT_UNCLE", "PATERNAL", M, False): "சித்தப்பா",
        ("AUNT_UNCLE", "PATERNAL", F, None): "அத்தை", ("AUNT_UNCLE", "MATERNAL", M, None): "மாமா",
        ("AUNT_UNCLE", "MATERNAL", F, True): "பெரியம்மா", ("AUNT_UNCLE", "MATERNAL", F, False): "சித்தி",
        ("PARENT_IN_LAW", None, M, None): "மாமனார்", ("PARENT_IN_LAW", None, F, None): "மாமியார்",
        ("CHILD_IN_LAW", None, M, None): "மருமகன்", ("CHILD_IN_LAW", None, F, None): "மருமகள்",
    },
    "ml": {
        ("PARENT", None, M, None): "അച്ഛൻ", ("PARENT", None, F, None): "അമ്മ",
        ("CHILD", None, M, None): "മകൻ", ("CHILD", None, F, None): "മകൾ",
        ("SPOUSE", None, M, None): "ഭർത്താവ്", ("SPOUSE", None, F, None): "ഭാര്യ",
        ("SIBLING", None, M, True): "ചേട്ടൻ", ("SIBLING", None, M, False): "അനിയൻ",
        ("SIBLING", None, F, True): "ചേച്ചി", ("SIBLING", None, F, False): "അനിയത്തി",
        ("GRANDPARENT", None, M, None): "മുത്തച്ഛൻ", ("GRANDPARENT", None, F, None): "മുത്തശ്ശി",
        ("GRANDCHILD", None, M, None): "പേരക്കുട്ടി", ("GRANDCHILD", None, F, None): "പേരക്കുട്ടി",
        ("AUNT_UNCLE", "PATERNAL", M, True): "വല്യച്ഛൻ", ("AUNT_UNCLE", "PATERNAL", M, False): "ചെറിയച്ഛൻ",
        ("AUNT_UNCLE", "PATERNAL", F, None): "അമ്മായി", ("AUNT_UNCLE", "MATERNAL", M, None): "അമ്മാവൻ",
        ("AUNT_UNCLE", "MATERNAL", F, True): "വല്യമ്മ", ("AUNT_UNCLE", "MATERNAL", F, False): "ചെറിയമ്മ",
        ("PARENT_IN_LAW", None, M, None): "അമ്മായിയച്ഛൻ", ("PARENT_IN_LAW", None, F, None): "അമ്മായിയമ്മ",
        ("CHILD_IN_LAW", None, M, None): "മരുമകൻ", ("CHILD_IN_LAW", None, F, None): "മരുമകൾ",
    },
    "hi": {
        ("PARENT", None, M, None): "पिता", ("PARENT", None, F, None): "माँ",
        ("CHILD", None, M, None): "बेटा", ("CHILD", None, F, None): "बेटी",
        ("SPOUSE", None, M, None): "पति", ("SPOUSE", None, F, None): "पत्नी",
        ("SIBLING", None, M, True): "बड़ा भाई", ("SIBLING", None, M, False): "छोटा भाई",
        ("SIBLING", None, F, True): "बड़ी बहन", ("SIBLING", None, F, False): "छोटी बहन",
        ("SIBLING", None, M, None): "भाई", ("SIBLING", None, F, None): "बहन",
        ("GRANDPARENT", "PATERNAL", M, None): "दादा", ("GRANDPARENT", "PATERNAL", F, None): "दादी",
        ("GRANDPARENT", "MATERNAL", M, None): "नाना", ("GRANDPARENT", "MATERNAL", F, None): "नानी",
        ("AUNT_UNCLE", "PATERNAL", M, True): "ताऊ", ("AUNT_UNCLE", "PATERNAL", M, False): "चाचा",
        ("AUNT_UNCLE", "PATERNAL", F, None): "बुआ", ("AUNT_UNCLE", "MATERNAL", M, None): "मामा",
        ("AUNT_UNCLE", "MATERNAL", F, None): "मौसी",
        ("PARENT_IN_LAW", None, M, None): "ससुर", ("PARENT_IN_LAW", None, F, None): "सास",
        ("CHILD_IN_LAW", None, M, None): "दामाद", ("CHILD_IN_LAW", None, F, None): "बहू",
    },
}


def native(r: Relationship, language: str) -> str | None:
    table = _TERMS.get(language.split("-")[0].lower())
    if not table or r.greats or r.qualifier or r.gender == X:
        return None
    for side in (r.side, None):
        for elder in (r.elder, None):
            if term := table.get((r.code, side, r.gender, elder)):
                return term
    return None


def _possessive_step(kind: str, link: str, gender: str) -> str:
    code = {"U": "PARENT", "D": "CHILD", "S": "SIBLING", "P": "SPOUSE"}[kind]
    return _EN[code][_IDX.get(gender, 2)]


def explain(name: str, r: Relationship, genders: list[str]) -> str:
    """'Anjali is your mother's sister's daughter, making her your maternal first cousin.'"""
    label = english(r)
    steps = list(zip(r.steps, genders, strict=True))
    if r.qualifier in (None, "BY_MARRIAGE"):  # "mother's mother's daughter" is how a graph says "mother's sister"
        i = r.steps.find("UD")
        if i >= 0:
            steps[i:i + 2] = [("S", genders[i + 1])]
    if len(steps) == 1:
        return f"{name} is your {label}."
    chain = "'s ".join(_possessive_step(k, "", g) for k, g in steps)
    them = {M: "him", F: "her"}.get(r.gender, "them")
    article = "the " if label.startswith("spouse of") else "your "
    return f"{name} is your {chain}, making {them} {article}{label}."
