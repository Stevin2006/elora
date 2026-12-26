"""Drawn portraits for the invented demo family, so no real person's face is ever used."""
from PIL import Image, ImageDraw

SIZE, UP = 512, 3
BLACK, GREY, SILVER = "#2A1C22", "#8D8589", "#DAD5D6"
# key: background, skin, hair colour, hair shape, garment, garment colour, trim, extras
LOOKS = {
    "raghavan": ("#F2B84B", "#B97A50", SILVER, "receding", "shirt", "#FFFFFF", "#E3DCDD", "glasses moustache tilak"),
    "kamala": ("#D9496F", "#C48A5E", SILVER, "bun", "saree", "#F5E3C0", "#B3203F", "glasses bindi flowers earrings"),
    "suresh": ("#5B86B8", "#A86B45", GREY, "side", "shirt", "#23365C", "#1A2947", "moustache"),
    "radha": ("#F3C5B5", "#B97A50", BLACK, "bun", "saree", "#8C1D4B", "#F2B84B", "bindi flowers earrings"),
    "ananya": ("#F6C94F", "#C08457", BLACK, "long", "kurta", "#D0285F", "#F8D7E1", "earrings bindi"),
    "karthik": ("#94B8CC", "#B0744C", BLACK, "curly", "tee", "#F1EDEE", "#D8D0D2", "glasses"),
    "venkat": ("#E98A5B", "#A86B45", BLACK, "side", "shirt", "#F2D28B", "#D9B45F", "moustache"),
    "latha": ("#B9C7E3", "#B97A50", BLACK, "bob", "saree", "#2F6C8F", "#E9D9A8", "glasses bindi earrings"),
    "arjun": ("#E9A9B8", "#B0744C", BLACK, "quiff", "kurta", "#25496E", "#F2B84B", "beard"),
    "meenakshi": ("#C7B4DB", "#A86B45", GREY, "bob", "kurta", "#3A2A44", "#F2B84B", "glasses bindi"),
    "ammini": ("#F0A848", "#B97A50", SILVER, "bun", "saree", "#FFFDF6", "#D49A1E", "bindi earrings"),
    "deepa": ("#CF5D74", "#C08457", BLACK, "long", "saree", "#F0A63A", "#8C1D4B", "bindi earrings"),
    "rajeev": ("#8FB3BF", "#9C6240", BLACK, "curly", "shirt", "#8C1D4B", "#6E1439", "beard moustache"),
    "vikram": ("#EBC9A0", "#C48A5E", GREY, "side", "kurta", "#FFFFFF", "#C9B79A", "moustache glasses"),
    "anjali": ("#7FB0C9", "#C48A5E", BLACK, "ponytail", "tee", "#F2B84B", "#D9982B", "earrings"),
}


def _shade(colour: str, by: float) -> tuple:
    return tuple(max(0, min(255, int(int(colour[i:i + 2], 16) * by))) for i in (1, 3, 5))


def portrait(key: str) -> Image.Image:
    back, skin, hair, shape, wear, cloth, trim, more = LOOKS[key]
    im = Image.new("RGB", (SIZE * UP, SIZE * UP), back)
    d, has = ImageDraw.Draw(im), more.split()
    k = [UP]

    def z(*v):
        return [n * k[0] for n in v]

    def oval(x, y, rx, ry, c):
        d.ellipse(z(x - rx, y - ry, x + rx, y + ry), fill=c)

    def poly(*pts, c):
        d.polygon([(x * UP, y * UP) for x, y in pts], fill=c)

    dark, line = _shade(skin, 0.86), _shade(skin, 0.45)
    # hair that falls behind the head
    if shape == "long":
        d.rounded_rectangle(z(146, 140, 366, 420), radius=100 * UP, fill=hair)
    elif shape == "bob":
        d.rounded_rectangle(z(148, 130, 364, 322), radius=84 * UP, fill=hair)
    elif shape == "ponytail":
        oval(362, 214, 42, 92, hair)
    elif shape == "bun":
        oval(338, 142, 52, 48, hair)
        if "flowers" in has:
            for x, y in ((300, 104), (326, 92), (354, 94), (378, 110), (392, 134), (394, 160)):
                oval(x, y, 15, 15, "#FFF8EC")
                oval(x, y, 5, 5, "#F2B84B")
    # shoulders, neck
    d.rounded_rectangle(z(64, 392, 448, 700), radius=120 * UP, fill=cloth)
    d.rounded_rectangle(z(216, 310, 296, 432), radius=38 * UP, fill=dark)
    if wear == "saree":
        oval(256, 402, 66, 42, dark)
        poly((326, 392), (372, 394), (250, 512), (70, 512), (70, 494), c=trim)
        poly((342, 393), (376, 395), (300, 512), (112, 512), c=cloth)
        d.arc(z(196, 350, 316, 444), 20, 160, fill="#F2B84B", width=6 * UP)
    elif wear == "kurta":
        oval(256, 404, 56, 36, dark)
        d.arc(z(196, 364, 316, 446), 10, 170, fill=trim, width=10 * UP)
        d.rectangle(z(249, 442, 263, 512), fill=trim)
    elif wear == "shirt":
        poly((214, 392), (256, 446), (298, 392), c=dark)
        poly((206, 386), (256, 450), (214, 478), (172, 402), c=trim)
        poly((306, 386), (256, 450), (298, 478), (340, 402), c=trim)
    else:
        oval(256, 398, 58, 32, dark)
        d.arc(z(194, 358, 318, 438), 8, 172, fill=trim, width=9 * UP)
    # head and ears
    for x in (166, 346):
        oval(x, 248, 20, 27, dark)
    d.rounded_rectangle(z(168, 134, 344, 350), radius=88 * UP, fill=skin)
    if "beard" in has:
        d.rounded_rectangle(z(168, 262, 344, 356), radius=84 * UP, fill=hair)
        d.rounded_rectangle(z(186, 214, 326, 306), radius=52 * UP, fill=skin)
    # hair on top
    if shape in ("long", "bob", "bun", "ponytail"):
        d.pieslice(z(158, 116, 354, 330), 180, 360, fill=hair)
        poly((158, 222), (256, 150), (354, 222), (354, 256), (330, 214), (256, 160), (182, 214), (158, 256), c=hair)
        poly((184, 226), (256, 158), (328, 226), c=skin)
    elif shape == "receding":
        for a, b in ((156, 196), (316, 356)):
            d.rounded_rectangle(z(a, 172, b, 258), radius=18 * UP, fill=hair)
        d.pieslice(z(168, 116, 344, 250), 200, 340, fill=hair)
        d.pieslice(z(176, 138, 336, 290), 180, 360, fill=skin)
    elif shape == "curly":
        for x, y, r in ((178, 176, 32), (206, 146, 36), (246, 130, 38), (288, 134, 37), (322, 158, 34), (338, 190, 24), (172, 204, 20)):
            oval(x, y, r, r, hair)
    elif shape == "quiff":
        d.pieslice(z(160, 104, 352, 292), 180, 360, fill=hair)
        poly((168, 200), (196, 196), (340, 160), (350, 214), (326, 190), (210, 206), (168, 226), c=hair)
        oval(270, 118, 74, 30, hair)
    else:
        d.pieslice(z(160, 112, 352, 292), 180, 360, fill=hair)
        poly((160, 200), (224, 186), (320, 186), (352, 200), (352, 232), (330, 202), (232, 190), (184, 212), (162, 236), c=hair)
    # face: the same quiet smile for everyone
    for x in (220, 292):
        d.arc(z(x - 17, 216, x + 17, 240), 200, 340, fill=_shade(hair, 0.8) if hair != SILVER else (150, 140, 142), width=5 * UP)
        oval(x, 252, 7.5, 9, "#2A1C22")
        oval(x + 2.5, 249, 2.2, 2.6, "#FFFFFF")
    d.arc(z(246, 262, 270, 286), 20, 150, fill=line, width=4 * UP)
    d.chord(z(224, 276, 288, 326), 18, 162, fill="#FFFFFF")
    d.arc(z(224, 276, 288, 326), 14, 166, fill=line, width=5 * UP)
    if "moustache" in has:
        d.pieslice(z(214, 282, 298, 326), 188, 352, fill=hair)
    if "glasses" in has:
        for x in (220, 292):
            d.rounded_rectangle(z(x - 30, 230, x + 30, 276), radius=20 * UP, outline="#2A1C22", width=5 * UP)
        d.line(z(250, 250, 262, 250), fill="#2A1C22", width=5 * UP)
    if "bindi" in has:
        oval(256, 214, 6.5, 6.5, "#B3203F")
    if "tilak" in has:
        d.rounded_rectangle(z(253, 190, 259, 222), radius=3 * UP, fill="#D9496F")
    if "earrings" in has:
        for x in (164, 348):
            oval(x, 280, 8, 8, "#F2B84B")
            oval(x, 294, 5, 5, "#F2B84B")
    return im.crop(z(58, 72, 454, 468)).resize((SIZE, SIZE), Image.LANCZOS)
