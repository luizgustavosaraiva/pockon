#!/usr/bin/env python3
"""The language screens on both shapes, for approval: the picker, Settings in English, and the first start.
Run: python3 design/language.py. Output: design/preview/language.png."""
import subprocess

import build as sq
import round as rnd
from build import C, OUT, PREVIEW
from draw import Svg

LANGS = ["Português", "English"]


def pick(title, chosen, first=False):
    """One row per language, each in its own words; the check marks the one in use."""
    def item(i):
        return dict(label=LANGS[i], icon="check" if i == chosen else None, chevron=False)
    s = Svg(240, 240)
    if not first:
        sq.title_bar(s, title)
    else:
        s.pixels(sq.icons.SYSTEM["language"], 120 - 18, 10, 4, C["yellow"])
        s.ptext("IDIOMA", 120, 56, 2, C["paper"], "middle")
        s.ptext("LANGUAGE", 120, 76, 2, C["silver"], "middle")
    y0 = 56 if not first else 104
    for i in range(2):
        sq.row(s, y0 + i * 68, **item(i))
    r = rnd.screen()
    L, p = rnd.L, rnd.p
    if not first:
        sq.title_bar(r, title)
        y = p(104)
    else:
        rnd.art(r, "language", p(34), rnd.D(4), C["yellow"])
        r.ptext("IDIOMA", L.cx, p(86), rnd.D(2), C["paper"], "middle")
        r.ptext("LANGUAGE", L.cx, p(108), rnd.D(2), C["silver"], "middle")
        y = p(140)
    for i in range(2):
        x, w = L.span(y, y + p(62), p(14))
        sq.row(r, y, x=x, w=w, **item(i))
        y += p(68)
    return s, r


def english():
    s = Svg(240, 240)
    sq.title_bar(s, "SETTINGS")
    sq.row(s, 40, "Wi-Fi", "wifi", "Home")
    sq.row(s, 106, "Language", "language", "EN")
    sq.row(s, 172, "Screen off", "sleep", "30 s")
    r = rnd.rows_list("SETTINGS", [dict(label="Wi-Fi", icon="wifi", value="Home"),
                                   dict(label="Language", icon="language", value="EN"),
                                   dict(label="Screen off", icon="sleep", value="30 s"),
                                   dict(label="Volume", icon="speaker", chevron=False)], 0, 10)
    return s, r


def main():
    out = OUT / "language"
    out.mkdir(parents=True, exist_ok=True)
    tiles = []
    shots = [pick("IDIOMA", 0), english(), pick("", None, first=True)]
    for shape in (0, 1):
        for i, pair in enumerate(shots):
            svg, png = out / f"{shape}-{i}.svg", out / f"{shape}-{i}.png"
            svg.write_text(pair[shape].svg())
            subprocess.run(["rsvg-convert", *(["-z", "1.94"] if not shape else []), str(svg), "-o", str(png)], check=True)
            if shape:
                c = rnd.L.cx - .5
                subprocess.run(["magick", str(png), "(", "-size", f"{rnd.L.w}x{rnd.L.h}", "xc:black", "-fill", "white", "-draw",
                                f"circle {c},{c} {c},0", ")", "-alpha", "off", "-compose", "CopyOpacity", "-composite", str(png)], check=True)
            tiles.append(str(png))
    subprocess.run(["magick", "montage", *tiles, "-tile", "3x", "-geometry", "466x466+20+20", "-background", "#3A3D44",
                    str(PREVIEW / "language.png")], check=True)


if __name__ == "__main__":
    main()
