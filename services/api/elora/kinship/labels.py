"""Localised kinship terms.

Tamil, Malayalam and Hindi name relatives by side, by age relative to the linking parent, and by whether brother and
sister are of the same sex. When a word depends on something the tree doesn't know, only the English one is given.
Regional usage varies; see docs/FAMILY_GRAPH.md.
"""
from .engine import Relationship

M, F = "MALE", "FEMALE"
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
    """The everyday word: a parent's cousin is an uncle, a wife's grandmother a grandmother, a cousin's wife a
    sister-in-law. `explain` tells how exactly."""
    code, greats, q = r.code, r.greats, r.qualifier
    married = q in ("BY_MARRIAGE", "SPOUSES", "SPOUSE_OF")
    if code == "COUSIN" and r.generation:
        code, greats = "AUNT_UNCLE" if r.generation > 0 else "NIECE_NEPHEW", abs(r.generation) - 1
    if code == "COUSIN" and married:
        code = "SIBLING_IN_LAW"
    if code == "COUSIN":
        degree = r.cousin_degree or 1
        term = "cousin" if degree == 1 else f"{_ORD.get(degree, f'{degree}th')} cousin"
    elif code in _EN:
        term = _EN[code][_IDX.get(r.gender, 2)]
        if greats:
            great = "great-" * greats
            term = ("grand" if greats == 1 else "great-" * (greats - 1) + "grand") + term \
                if code == "NIECE_NEPHEW" else great + term
    else:
        term = "relative"
    if q == "HALF":
        term = f"half-{term}"
    elif q == "STEP" or (q == "SPOUSES" and code == "GRANDCHILD"):
        term = f"step-{term}"
    elif q == "SPOUSE_OF" and code == "GRANDCHILD":
        term += "-in-law"
    elif q == "ADOPTIVE":
        term = f"adopted {term}" if r.generation < 0 else f"adoptive {term}"
    elif q == "GUARDIAN":
        term = "guardian" if r.generation > 0 and r.steps == "U" else "ward" if r.steps == "D" else term
    return f"{r.side.lower()} {term}" if r.side and code != "SIBLING_IN_LAW" else term


# Pairs are (man, woman). ELDER and YOUNGER compare with me, or with the parent who links us.
_WORDS: dict[str, dict[str, tuple[str, str]]] = {
    "ta": {
        "PARENT": ("அப்பா", "அம்மா"), "CHILD": ("மகன்", "மகள்"), "SPOUSE": ("கணவர்", "மனைவி"),
        "ELDER": ("அண்ணன்", "அக்கா"), "YOUNGER": ("தம்பி", "தங்கை"), "SIBLING": ("சகோதரர்", "சகோதரி"),
        "PARENT_IN_LAW": ("மாமனார்", "மாமியார்"), "CHILD_IN_LAW": ("மருமகன்", "மருமகள்"),
        "CHILDS_PARENT_IN_LAW": ("சம்பந்தி", "சம்பந்தி"),
        "ELDER_PARENT": ("பெரியப்பா", "பெரியம்மா"), "YOUNGER_PARENT": ("சித்தப்பா", "சித்தி"),
        "CROSS": ("மாமா", "அத்தை"), "CROSS_WIFE": ("", "மாமி"),
        "GRAND": ("தாத்தா", "பாட்டி"), "GREAT": ("கொள்ளுத்தாத்தா", "கொள்ளுப்பாட்டி"),
        "GRANDCHILD": ("பேரன்", "பேத்தி"), "GREAT_GRANDCHILD": ("கொள்ளுப்பேரன்", "கொள்ளுப்பேத்தி"),
        "AUNTS_CHILD": ("அத்தை மகன்", "அத்தை மகள்"), "UNCLES_CHILD": ("மாமா மகன்", "மாமா மகள்"),
        "WIFES": ("மச்சான்", "மச்சினி"), "HUSBANDS": ("கொழுந்தனார்", "நாத்தனார்"),
        "ELDERS_SPOUSE": ("அத்தான்", "அண்ணி"), "YOUNGERS_SPOUSE": ("தங்கை கணவர்", "தம்பி மனைவி"),
        "BROTHERS_CHILD": ("சகோதரர் மகன்", "சகோதரர் மகள்"), "SISTERS_CHILD": ("சகோதரி மகன்", "சகோதரி மகள்"),
    },
    "ml": {
        "PARENT": ("അച്ഛൻ", "അമ്മ"), "CHILD": ("മകൻ", "മകൾ"), "SPOUSE": ("ഭർത്താവ്", "ഭാര്യ"),
        "ELDER": ("ചേട്ടൻ", "ചേച്ചി"), "YOUNGER": ("അനിയൻ", "അനിയത്തി"), "SIBLING": ("സഹോദരൻ", "സഹോദരി"),
        "PARENT_IN_LAW": ("അമ്മായിയച്ഛൻ", "അമ്മായിയമ്മ"), "CHILD_IN_LAW": ("മരുമകൻ", "മരുമകൾ"),
        "CHILDS_PARENT_IN_LAW": ("സംബന്ധി", "സംബന്ധി"),
        "ELDER_PARENT": ("വല്യച്ഛൻ", "വല്യമ്മ"), "YOUNGER_PARENT": ("ചെറിയച്ഛൻ", "ചെറിയമ്മ"),
        "CROSS": ("അമ്മാവൻ", "അമ്മായി"), "CROSS_WIFE": ("", "അമ്മായി"),
        "GRAND": ("മുത്തച്ഛൻ", "മുത്തശ്ശി"), "GREAT": ("മുതുമുത്തച്ഛൻ", "മുതുമുത്തശ്ശി"),
        "GRANDCHILD": ("പേരക്കുട്ടി", "പേരക്കുട്ടി"),
        "AUNTS_CHILD": ("അമ്മായിയുടെ മകൻ", "അമ്മായിയുടെ മകൾ"), "UNCLES_CHILD": ("അമ്മാവന്റെ മകൻ", "അമ്മാവന്റെ മകൾ"),
        "WIFES": ("അളിയൻ", "ഭാര്യാസഹോദരി"), "HUSBANDS": ("ഭർതൃസഹോദരൻ", "നാത്തൂൻ"),
        "ELDERS_SPOUSE": ("അളിയൻ", "ചേട്ടത്തി"), "YOUNGERS_SPOUSE": ("അളിയൻ", "അനിയന്റെ ഭാര്യ"),
        "BROTHERS_CHILD": ("മരുമകൻ", "മരുമകൾ"), "SISTERS_CHILD": ("മരുമകൻ", "മരുമകൾ"),
    },
    "hi": {
        "PARENT": ("पिता", "माँ"), "CHILD": ("बेटा", "बेटी"), "SPOUSE": ("पति", "पत्नी"),
        "ELDER": ("बड़ा भाई", "बड़ी बहन"), "YOUNGER": ("छोटा भाई", "छोटी बहन"), "SIBLING": ("भाई", "बहन"),
        "PARENT_IN_LAW": ("ससुर", "सास"), "CHILD_IN_LAW": ("दामाद", "बहू"),
        "CHILDS_PARENT_IN_LAW": ("समधी", "समधन"),
        "FATHERS_ELDER": ("ताऊ", "ताई"), "FATHERS_YOUNGER": ("चाचा", "चाची"), "FATHERS_SISTER": ("फूफा", "बुआ"),
        "MOTHERS_BROTHER": ("मामा", "मामी"), "MOTHERS_SISTER": ("मौसा", "मौसी"),
        "FATHERS_GRAND": ("दादा", "दादी"), "MOTHERS_GRAND": ("नाना", "नानी"),
        "FATHERS_GREAT": ("परदादा", "परदादी"), "MOTHERS_GREAT": ("परनाना", "परनानी"),
        "SONS_CHILD": ("पोता", "पोती"), "DAUGHTERS_CHILD": ("नाती", "नातिन"),
        "FATHERS_BROTHERS_CHILD": ("चचेरा भाई", "चचेरी बहन"), "FATHERS_SISTERS_CHILD": ("फुफेरा भाई", "फुफेरी बहन"),
        "MOTHERS_BROTHERS_CHILD": ("ममेरा भाई", "ममेरी बहन"), "MOTHERS_SISTERS_CHILD": ("मौसेरा भाई", "मौसेरी बहन"),
        "WIFES": ("साला", "साली"), "HUSBANDS_ELDER": ("जेठ", "ननद"), "HUSBANDS_YOUNGER": ("देवर", "ननद"),
        "ELDERS_SPOUSE": ("जीजा", "भाभी"), "YOUNGERS_SPOUSE": ("बहनोई", "छोटे भाई की पत्नी"),
        "BROTHERS_CHILD": ("भतीजा", "भतीजी"), "SISTERS_CHILD": ("भांजा", "भांजी"),
    },
}
# My spouse's brother's or sister's own spouse: (my spouse, their sibling, elder) -> word
_CO: dict[str, dict[tuple, str]] = {
    "ta": {(F, F, None): "சகலை", (M, M, None): "ஓரகத்தி"},
    "ml": {},
    "hi": {(F, F, None): "साढ़ू", (F, M, None): "सलहज", (M, F, None): "ननदोई",
           (M, M, True): "जेठानी", (M, M, False): "देवरानी"},
}


def _word(r: Relationship, lang: str) -> str | None:
    """Which row of the table fits; None when it depends on something the tree doesn't know."""
    g, age = r.genders, {True: "ELDER", False: "YOUNGER"}.get(r.elder)
    lead = len(r.steps) > 1 and r.steps[0] == "P"
    trail = len(r.steps) > 1 and r.steps[-1] == "P"
    hindi, gen = lang == "hi", r.generation
    if r.code in ("PARENT", "CHILD", "SPOUSE", "PARENT_IN_LAW", "CHILD_IN_LAW", "CHILDS_PARENT_IN_LAW"):
        return r.code
    if r.code == "SIBLING":
        return age or "SIBLING"
    parent = g[2 if lead else 1]  # the parent I'm related through, when the way goes up
    sex = {M: "FATHERS", F: "MOTHERS"}.get(parent)
    blood = g[-2] if trail else g[-1]
    if gen >= 2:
        size = {2: "GRAND", 3: "GREAT"}.get(gen)
        return size and (f"{sex}_{size}" if hindi and sex else None if hindi else size)
    if gen == 1:
        if not sex or blood not in _IDX:
            return None
        if hindi:
            if sex == "FATHERS" and blood == M:
                return f"FATHERS_{age}" if age else None
            return f"{sex}_{'BROTHER' if blood == M else 'SISTER'}"
        if lead:  # everyone at the level of my wife's or husband's parents
            return "CROSS"
        if parent == blood:
            return f"{age}_PARENT" if age else None
        return "CROSS_WIFE" if trail and r.gender == F else "CROSS"
    if gen == 0:
        if r.code == "COUSIN" and not lead and not trail:
            i = min(r.steps.find(k) for k in "SD" if k in r.steps) + 1  # my parent's brother or sister
            if r.cousin_degree != 1 or not sex or g[i] not in _IDX:
                return None
            if hindi:
                return f"{sex}_{'BROTHERS' if g[i] == M else 'SISTERS'}_CHILD"
            return age if g[i] == parent else "UNCLES_CHILD" if g[i] == M else "AUNTS_CHILD"
        if lead and not trail:
            mine = {M: "HUSBANDS", F: "WIFES"}.get(g[1])
            if hindi and mine == "HUSBANDS":
                return f"HUSBANDS_{age or 'ELDER'}" if age or r.gender == F else None
            return mine
        return f"{age}S_SPOUSE" if trail and not lead and age else None
    via = g[-3] if trail else g[-2]  # whose child they are
    if gen == -1:
        if trail:
            return None if hindi else "CHILD_IN_LAW"
        if lang == "ta":
            if lead or g[0] not in _IDX or via not in _IDX:
                return None
            if g[0] != via:
                return "CHILD_IN_LAW"  # a man's sister's child, a woman's brother's child
            if r.code == "COUSIN":
                return None
        return {M: "BROTHERS_CHILD", F: "SISTERS_CHILD"}.get(via)
    if trail:
        return None
    if hindi:
        return {M: "SONS_CHILD", F: "DAUGHTERS_CHILD"}.get(via) if gen == -2 else None
    return {-2: "GRANDCHILD", -3: "GREAT_GRANDCHILD"}.get(gen)


def native(r: Relationship, language: str) -> str | None:
    lang = language.split("-")[0].lower()
    table = _WORDS.get(lang)
    if not table or r.gender not in _IDX or r.qualifier in ("STEP", "HALF", "ADOPTIVE", "GUARDIAN") or r.code == "RELATIVE":
        return None
    if r.generation == 0 and len(r.steps) > 2 and r.steps[0] == "P" and r.steps[-1] == "P":
        return _CO[lang].get((r.genders[1], r.genders[-2], None)) or _CO[lang].get((r.genders[1], r.genders[-2], r.elder))
    word = _word(r, lang)
    return (table[word][_IDX[r.gender]] or None) if word in table else None


def _possessive_step(kind: str, gender: str) -> str:
    code = {"U": "PARENT", "D": "CHILD", "S": "SIBLING", "P": "SPOUSE"}[kind]
    return _EN[code][_IDX.get(gender, 2)]


def explain(name: str, r: Relationship, genders: list[str]) -> str:
    """'Anjali is your mother's sister's daughter, making her your maternal cousin.'"""
    label = english(r)
    steps = list(zip(r.steps, genders, strict=True))
    if r.qualifier not in ("STEP", "HALF", "ADOPTIVE", "GUARDIAN"):  # "mother's mother's daughter" is how a graph says "mother's sister"
        i = r.steps.find("UD")
        if i >= 0:
            steps[i:i + 2] = [("S", genders[i + 1])]
    words, i = [], 0
    while i < len(steps):
        run = i
        while run < len(steps) and steps[run][0] == "U":
            run += 1
        if run - i >= 2:  # "mother's mother" is a maternal grandmother
            side = {M: "paternal ", F: "maternal "}.get(steps[i][1], "")
            words.append(side + "great-" * (run - i - 2) + _EN["GRANDPARENT"][_IDX.get(steps[run - 1][1], 2)])
            i = run
        else:
            words.append(_possessive_step(*steps[i]))
            i += 1
    chain = "'s ".join(words)
    if len(steps) == 1 or chain == label:
        return f"{name} is your {label}."
    them = {M: "him", F: "her"}.get(r.gender, "them")
    return f"{name} is your {chain}, making {them} your {label}."
