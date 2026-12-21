#!/usr/bin/env python3
"""PROPOSAL, not approved yet: the quick access screen (a drag down from the top edge) and the edge gestures, on both
shapes. Nothing in the firmware follows this until it is approved. Run: python3 design/gestures.py (writes
design/preview/gestures.png)."""
import math, pathlib, subprocess, tempfile

import build, icons
import round as rnd  # design/round.py
from draw import Svg
from tokens import COLOR as C

# name, icon, its icon when off, on or None (None: opens a screen)
ITEMS = [("Wi-Fi", "wifi", "wifi-off", True), ("Som", "bell", "bell-off", True),
         ("Economia", "battery-half", "battery-half", False), ("Brilho", "brightness", None, None),
         ("Volume", "speaker", None, None), ("Ajustes", "settings", None, None)]


def quick_square():
    """The state is the tile: yellow is on, graphite is off or opens a screen. The grip at the bottom closes it."""
    s = Svg(240, 240)
    build.status_bar(s, bt=None)
    w, h, gap = 66, 61, 9
    for i, (label, icon, off, on) in enumerate(ITEMS):
        x, y = 12 + i % 3 * (w + gap), 34 + i // 3 * 92
        s.notched(x, y, w, h, C["yellow"] if on else C["graphite"], 6)
        s.pixels(icons.SYSTEM[icon if on or off is None else off], x + w // 2 - 13, y + h // 2 - 13, 3,
                 C["lead"] if on else C["paper"])
        s.text(label, x + w // 2, y + h + 17, 14, C["paper"], 600, "middle")
    s.rect(102, 228, 36, 3, C["dim"])
    return s


def quick_round():
    """Like the apps: icons on black in a circle, no tiles. On is yellow, off is dim, white opens a screen."""
    L, D = rnd.L, rnd.D
    s = rnd.screen()
    s.ptext("09:41", L.cx, L.cy - 34, D(4), C["paper"], "middle")
    d = D(2)
    s.pixels(icons.SYSTEM["battery-full"], L.cx - 40, L.cy + 14, d)
    s.text("86%", L.cx - 8, L.cy + 32, rnd.F(17), C["silver"], 600)
    for i, (label, icon, off, on) in enumerate(ITEMS):
        a = math.radians(-120 + i * 60)
        x, y = round(L.cx + 158 * math.cos(a)), round(L.cy + 150 * math.sin(a))
        color = C["yellow"] if on else C["paper"] if on is None else C["dim"]
        g, dot = icons.SYSTEM[icon if on or off is None else off], 6
        s.pixels(g, x - 27, y - 38, dot, color)
        s.text(label, x, y + 40, rnd.F(14), C["dim"] if on is False else C["paper"], 600, "middle")
    s.rect(L.cx - 26, L.h - 24, 52, 4, C["dim"])
    return s


def arrows(s, w, h, dot):
    """The two edge gestures over a screen: down from the top, up from the bottom."""
    head = ["....#....", "...###...", "..#####..", ".#######.", "....#....", "....#....", "....#....", "....#...."]
    s.pixels(head[::-1], w // 2 - 9 * dot // 2, dot * 2, dot, C["yellow"])
    s.pixels(head, w // 2 - 9 * dot // 2, h - dot * 10, dot, C["orange"])
    return s


def main():
    shots = [("sq-face", arrows(build.scr_face(), 240, 240, 4), 240), ("sq-quick", quick_square(), 240),
             ("rd-face", arrows(rnd.scr_face(), 466, 466, 6), 466), ("rd-quick", quick_round(), 466)]
    with tempfile.TemporaryDirectory() as tmp:
        tmp, tiles = pathlib.Path(tmp), []
        for name, s, size in shots:
            (tmp / f"{name}.svg").write_text(s.svg())
            png = tmp / f"{name}.png"
            subprocess.run(["rsvg-convert", tmp / f"{name}.svg", "-o", png], check=True)
            if size == 240:
                subprocess.run(["magick", png, "-filter", "point", "-resize", "200%", png], check=True)
            else:
                subprocess.run(["magick", png, "(", "-size", "466x466", "xc:black", "-fill", "white", "-draw",
                                "circle 232.5,232.5 232.5,0", ")", "-alpha", "off", "-compose", "CopyOpacity",
                                "-composite", png], check=True)
            tiles.append(png)
        subprocess.run(["magick", "montage", *tiles, "-tile", "2x", "-geometry", "480x480+20+20", "-background",
                        "#3A3D44", build.PREVIEW / "gestures.png"], check=True)


if __name__ == "__main__":
    main()
