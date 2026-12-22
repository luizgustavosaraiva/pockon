#!/usr/bin/env python3
"""A proposal, for approval: how the apps are shown (Ajustes > Apps), each style with many apps on both shapes.
Infinito is the honeycomb, Grade is two columns that scroll down (no pages to count), Lista has names and works best
with the buttons. A plugin is one app, and what it brings is inside it.
Run: python3 design/menu.py (writes design/preview/menu.png)."""
import math, subprocess

import build as sq
import icons
import round as rnd
from build import C, OUT, PREVIEW
from draw import Svg

APPS = [("assistant", "Assistente"), ("notices", "Avisos"), ("pomodoro", "Pomodoro"), ("stopwatch", "Cronômetro"),
        ("timer", "Timer"), ("alarm", "Alarme"), ("reminders", "Lembretes"), ("settings", "Ajustes")]
# Stand-ins for apps that plugins bring.
MORE = [("message", "agentes.chat"), ("cloud", "Servidores"), ("mic", "Gravador"), ("bell", "Vigia"), ("send", "Correio"),
        ("home", "Casa"), ("clock", "Relógios"), ("edit", "Notas")]
ALL = APPS + MORE
L = rnd.L


def rows_of(name):
    return icons.LOGO if name == "assistant" else icons.APPS.get(name) or icons.SYSTEM[name]


def icon(s, name, cx, cy, side):
    """The art centred, as close to `side` px as whole dots allow."""
    r = rows_of(name)
    dot = max(1, round(side / max(len(r), len(r[0]))))
    s.pixels(r, round(cx - len(r[0]) * dot / 2), round(cy - len(r) * dot / 2), dot,
             *([C["yellow"]] if name in icons.SYSTEM and name not in icons.APPS else []))


def infinite(shape):
    s = Svg(240, 240) if not shape else rnd.screen()
    w = s.w
    cx, cy, step = w / 2, w / 2 - (8 if not shape else 14), 80 if not shape else 138
    for r in range(-3, 4):
        for q in range(-3, 4):
            x, y = cx + q * step + (r % 2) * step / 2, cy + r * step * .95
            far = math.hypot(x - cx, y - cy) / step
            if far > (2.3 if not shape else 1.9):
                continue
            i = (q - (r - r % 2) // 2 + 5 * r) % len(ALL)
            s.parts.append(f'<g opacity="{1 if far < 1.1 else .55}">')
            icon(s, ALL[i][0], x, y, step * (.7 if far < .5 else .58 if far < 1.1 else .36))
            s.parts.append("</g>")
    if shape:
        rnd.mid(s, "Assistente", L.cy + 50, 15, C["paper"], 650)
    else:
        s.text("Assistente", 120, 156, 14, C["paper"], 650, "middle")
    s.grip = True
    return s


def grid(shape):
    """Scrolled a little: it stops row by row, so a round screen never has one where the circle is too narrow for it."""
    s = Svg(240, 240) if not shape else rnd.screen()
    sq.title_bar(s, "APPS")
    p = s.L.px
    y0, th, gap = (40, 92, 6) if not shape else (p(88), p(92), p(6))
    for i, (name, label) in enumerate(ALL[4:8]):
        y = y0 + i // 2 * (th + gap)
        x, w = (12, 208) if not shape else L.span(y, y + th, p(10))
        tw = (w - gap) // 2
        tx = x + i % 2 * (tw + gap)
        s.notched(tx, y, tw, th, C["graphite"], 6)
        icon(s, name, tx + tw / 2, y + p(36), p(46))
        s.text(label, tx + tw // 2, y + p(82), s.L.font(14), C["paper"], 600, "middle")
    sq.scrollbar(s, 40, 194, 2, 2, 8)
    return s


def listing(shape):
    s = Svg(240, 240) if not shape else rnd.screen()
    sq.title_bar(s, "APPS")
    p = s.L.px
    y = 40 if not shape else p(74)
    for name, label in ALL[7:10] if not shape else ALL[6:10]:
        h = p(62)
        x, w = L.span(y, y + h, p(8)) if shape else (12, 208)
        s.notched(x, y, w, h, C["graphite"], 6)
        icon(s, name, x + p(34), y + h / 2, p(42))
        s.text(label, x + p(68), y + h // 2 + p(6), s.L.font(17), C["paper"], 600)
        y += h + (4 if not shape else p(6))
    sq.scrollbar(s, 40, 194, 7, 3, 16)
    return s


def picker(shape):
    s = Svg(240, 240) if not shape else rnd.screen()
    sq.title_bar(s, "ESTILO DOS APPS")
    p = s.L.px
    y = 40 if not shape else p(90)
    for i, label in enumerate(("Infinito", "Grade", "Lista")):
        x, w = L.span(y, y + p(62), p(12)) if shape else (None, None)
        sq.row(s, y, label, "check" if not i else None, chevron=False, x=x, w=w)
        y += p(62) + (4 if not shape else p(6))
    return s


def main():
    out = OUT / "menu"
    out.mkdir(parents=True, exist_ok=True)
    tiles = []
    for shape in (0, 1):
        for i, (name, fn) in enumerate((("Infinito", infinite), ("Grade", grid), ("Lista", listing), ("Onde escolher", picker))):
            svg, png = out / f"{shape}-{i}.svg", out / f"{shape}-{i}.png"
            svg.write_text(fn(shape).svg())
            subprocess.run(["rsvg-convert", "-w", "466", "-h", "466", str(svg), "-o", str(png)], check=True)
            if shape:
                subprocess.run(["magick", str(png), "(", "-size", "466x466", "xc:black", "-fill", "white", "-draw",
                                "circle 232.5,232.5 232.5,0", ")", "-alpha", "off", "-compose", "CopyOpacity", "-composite",
                                str(png)], check=True)
            tiles += ["-label", name, str(png)]
    subprocess.run(["magick", "montage", "-font", "DejaVu-Sans", "-fill", "white", "-pointsize", "24", *tiles, "-tile", "4x",
                    "-geometry", "+18+14", "-background", C["raised"], str(PREVIEW / "menu.png")], check=True)


if __name__ == "__main__":
    main()
