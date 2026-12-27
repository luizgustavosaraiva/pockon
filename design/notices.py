#!/usr/bin/env python3
"""The one queue of notices, a function of the core: approved by the owner on 2026-12-27.

What waits for a decision comes first, one notice at a time, and never over what the person is using: there it is a band.
Run: python3 design/notices.py. Output in design/out/notices/."""
import base64
import subprocess
from pathlib import Path

import icons
from build import C, OUT, big_time, card, status_bar, title_bar
from recorder import Page
from round import L as ROUND

PLUGINS = Path(__file__).parent.parent / "plugins"
PIC = {n: "data:image/png;base64," + base64.b64encode((PLUGINS / n / "icon.png").read_bytes()).decode() for n in ("tucano", "agentes-chat")}


def pic(s, who, x, y, side):
    if who in PIC:
        s.raw(f'<image x="{x}" y="{y}" width="{side}" height="{side}" href="{PIC[who]}"/>')
    else:
        rows = icons.LOGO
        d = max(1, side // len(rows))
        s.pixels(rows, x + (side - d * len(rows[0])) // 2, y + (side - d * len(rows)) // 2, d)


def head(g, who, name, y):
    s, L = g.s, g.L
    side = L.px(24)
    w = side + L.px(8) + len(name) * L.font(14) * .55
    x = int(L.cx - w // 2) if g.round else 12
    pic(s, who, x, y, side)
    s.text(name, x + side + L.px(8), y + L.px(17), L.font(14), C["silver"], 500)


def words(g, big, lines, y, first):
    s, L = g.s, g.L
    x, a = (L.cx, "middle") if g.round else (12, "start")
    s.text(big, x, y, L.font(19), C["paper"], 650, a)
    for i, l in enumerate(lines):
        s.text(l, x, first + i * L.px(20), L.font(15), C["silver"], 500, a)


def counter(g, n, y):  # how many are waiting after this one
    g.mid(n, y, 13, C["dim"])


def decision(r):
    g = Page(r)
    title_bar(g.s, "APROVAR?", back=False)
    head(g, "tucano", "Tucano · Lia", g.at(40, 78))
    words(g, "Enviar o relatório?", ["Vai para 12 clientes."], g.at(92, 134), g.at(116, 160))
    counter(g, "Depois deste: mais 2", g.at(150, 232))
    g.pair("Recusar", "Aprovar")
    return g.s


def merged(r):
    g = Page(r)
    title_bar(g.s, "AVISO", back=True)
    head(g, "tucano", "Tucano", g.at(40, 78))
    words(g, "3 respostas", ["Lia, Theo e Bento"], g.at(92, 134), g.at(116, 160))
    counter(g, "Depois deste: mais 1", g.at(150, 232))
    g.pair("Depois", "Abrir")
    return g.s


def one(r):
    g = Page(r)
    title_bar(g.s, "AVISO", back=True)
    head(g, "agentes-chat", "agentes.chat · Lodi", g.at(40, 78))
    words(g, "Relatório pronto", ["As vendas subiram 12%."], g.at(92, 134), g.at(116, 160))
    g.pair("OK", "Abrir")
    return g.s


def home(r):
    g = Page(r)
    L, s = g.L, g.s
    if r:
        side = 9 * L.dot(2)
        x = L.cx - (3 * side + 2 * L.px(10)) // 2
        for i, n in enumerate(("bluetooth", "wifi", "battery-full")):
            s.pixels(icons.SYSTEM[n], x + i * (side + L.px(10)), L.px(34), L.dot(2))
    else:
        status_bar(s, "14:17")
    big_time(s, "14:17", g.at(52, 84), 13 if r else 7)
    g.mid("Sex, 26 de dezembro", g.at(126, 188), 17 if r else 16)
    y, h = g.at(150, 214), g.at(62, 66)
    x, w = L.span(y, y + h, L.px(22) if r else 0)
    card(s, x, y, w, h)
    d = L.dot(3)
    s.pixels(icons.SYSTEM["bell"], x + L.px(16), y + (h - 9 * d) // 2, d, C["orange"])
    s.text("3 avisos", x + L.px(58), y + g.at(27, 29), L.font(16), C["paper"], 650)
    s.text("1 espera você decidir", x + L.px(58), y + g.at(48, 50), L.font(13), C["yellow"], 500)
    return s


ROWS = [("tucano", "Enviar o relatório?", "Lia · espera você", "yellow"), ("tucano", "3 respostas", "Lia, Theo e Bento", "silver"),
        ("pockon", "Ata pronta", "Reunião de vendas", "silver")]


def queue(r):
    """All that waits: decisions first, then answers, then news."""
    g = Page(r)
    L, s = g.L, g.s
    title_bar(s, "AVISOS", back=True)
    for i, (who, a, b, color) in enumerate(ROWS):
        h = L.touch
        y = g.at(38, 76) + i * (h + L.px(6))
        if y + h > g.at(240, 285):
            break
        x, w = L.span(y, y + h, L.px(4) if r else 0)
        card(s, x, y, w, h)
        side = L.px(34)
        pic(s, who, x + L.px(10), y + (h - side) // 2, side)
        s.text(a, x + L.px(54), y + L.px(26), L.font(15), C["paper"], 650)
        s.text(b, x + L.px(54), y + L.px(46), L.font(13), C[color], 500)
    return s


def using(r):
    """The person is in another app: a band, which covers nothing they are doing."""
    g = Page(r)
    L, s = g.L, g.s
    title_bar(s, "TIMER", back=True)
    big_time(s, "04:12", g.at(56, 92), 11 if r else 7)
    g.mid("Contando", g.at(126, 188), 15)
    y, h = g.at(176, 212), g.at(52, 56)
    x, w = L.span(y, y + h)
    card(s, x, y, w, h, C["raised"])
    side = L.px(30)
    pic(s, "tucano", x + L.px(12), y + (h - side) // 2, side)
    s.text("Lia respondeu", x + L.px(54), y + h // 2 + L.px(6), L.font(16), C["paper"], 600)
    return s


def none(r):
    g = Page(r)
    title_bar(g.s, "AVISOS", back=True)
    g.art(icons.APPS["notices"], g.at(52, 90), g.L.dot(4))
    g.mid("Nenhum aviso", g.at(142, 196), 19, C["paper"], 650)
    g.mid("O que chegar aparece aqui.", g.at(166, 222), 14)
    return g.s


SCREENS = [("30-home", home), ("30a-list", queue), ("30b-decision", decision), ("30c-together", merged), ("30d-one", one),
           ("30e-using", using), ("30f-none", none)]


PREVIEW = OUT.parent / "preview"


def main():
    out = OUT / "notices"
    out.mkdir(parents=True, exist_ok=True)
    for board in ("square", "round"):
        tiles = []
        for name, fn in SCREENS:
            svg, png = out / f"{name}-{board}.svg", out / f"{name}-{board}.png"
            svg.write_text(fn(board == "round").svg())
            subprocess.run(["rsvg-convert", str(svg), "-o", str(png)], check=True)
            if board == "round":
                L = ROUND
                subprocess.run(["magick", str(png), "(", "-size", f"{L.w}x{L.h}", "xc:black", "-fill", "white", "-draw",
                                f"circle {L.cx - .5},{L.cy - .5} {L.cx - .5},0", ")", "-alpha", "off", "-compose",
                                "CopyOpacity", "-composite", str(png)], check=True)
            else:
                subprocess.run(["magick", str(png), "-filter", "point", "-resize", "200%", str(png)], check=True)
            tiles.append(str(png))
        subprocess.run(["magick", "montage", *tiles, "-tile", "4x", "-geometry", "+16+16", "-background", "#3A3D44",
                        "-strip", str(PREVIEW / f"notices-{board}.png")], check=True)
        print(PREVIEW / f"notices-{board}.png")


if __name__ == "__main__":
    main()
