#!/usr/bin/env python3
"""What the person keeps with the assistant (docs/brain.md) and a Wi-Fi with no internet: approved by the owner on 2026-12-28.

"Meu dia" opens the agenda, the lists and the notes; a routine, a note and an answer with its source have two buttons.
Run: python3 design/day.py. Output in design/out/day/."""
import subprocess

import icons
from build import C, OUT, big_time, card, title_bar
from recorder import Page
from round import L as ROUND

O = C["orange"]


def art(s, name, x, y, side, color=None):
    rows = icons.SYSTEM[name]
    d = max(1, side // 9)
    s.pixels(rows, x + (side - d * len(rows[0])) // 2, y + (side - d * len(rows)) // 2, d, color)


def rows(g, items, top=(38, 76)):
    s, L = g.s, g.L
    for i, (ic, col, a, b, bc, end) in enumerate(items):
        h, y = L.touch, g.at(*top) + i * (L.touch + L.px(5))
        if y > g.at(236, 300): break
        x, w = L.span(y, y + h, L.px(4) if g.round else 0)
        card(s, x, y, w, h)
        side = L.px(28)
        if ic == "box" or ic == "boxed":
            s.notched(x + L.px(14), y + (h - side) // 2, side, side, C["yellow"] if ic == "boxed" else C["raised"], 3)
            if ic == "boxed":
                art(s, "check", x + L.px(14), y + (h - side) // 2, side, C["lead"])
        else: art(s, ic, x + L.px(14), y + (h - side) // 2, side, C.get(col, col))
        one = not b
        s.text(a, x + L.px(56), y + L.px(36 if one else 26), L.font(16), C["dim"] if ic == "boxed" else C["paper"], 650)
        if b: s.text(b, x + L.px(56), y + L.px(46), L.font(13), C.get(bc, bc), 500)
        if end: s.text(end, x + w - L.px(16), y + L.px(36), L.font(15), C["silver"], 600, "end")


def wifi_home(r):
    g = Page(r)
    L, s = g.L, g.s
    d = L.dot(2)
    side = 9 * d
    if r:
        x = L.cx - (2 * side + L.px(10)) // 2
        s.pixels(icons.WIFI, x, L.px(34), d, O)
        s.pixels(icons.SYSTEM["battery-full"], x + side + L.px(10), L.px(34), d)
    else:
        s.ptext("14:17", 12, 6, 2)
        s.pixels(icons.SYSTEM["battery-full"], 240 - 12 - side, 3, d)
        s.pixels(icons.WIFI, 240 - 12 - 2 * side - 4, 3, d, O)
    big_time(s, "14:17", g.at(52, 84), 13 if r else 7)
    g.mid("Seg, 28 de dezembro", g.at(126, 188), 17 if r else 16)
    y, h = g.at(150, 214), g.at(62, 66)
    x, w = L.span(y, y + h, L.px(22) if r else 0)
    card(s, x, y, w, h)
    art(s, "wifi", x + L.px(14), y + (h - L.px(28)) // 2, L.px(28), O)
    s.text("Wi-Fi sem internet", x + L.px(54), y + g.at(27, 29), L.font(16), C["paper"], 650)
    s.text("Toque para resolver", x + L.px(54), y + g.at(48, 50), L.font(13), C["silver"], 500)
    return s


def wifi_why(r):
    g = Page(r)
    title_bar(g.s, "WI-FI", back=True)
    d = g.L.dot(5)
    g.s.pixels(icons.WIFI, g.L.cx - 9 * d // 2, g.at(46, 84), d, O)
    g.mid("Sem internet", g.at(118, 178), 20, C["paper"], 650)
    g.mid("A rede Casa conectou, mas não", g.at(140, 204), 14)
    g.mid("chega à internet.", g.at(158, 226), 14)
    g.pair("Tentar", "Redes")
    return g.s


def page(t, items):
    def draw(r):
        g = Page(r)
        title_bar(g.s, t, back=True)
        rows(g, items)
        return g.s
    return draw
MENU = page("MEU DIA", [("clock", O, "Agenda", "Próximo às 18:00", "silver", "4"), ("menu", O, "Listas", "Mercado, viagem", "silver", "2"), ("message", O, "Notas", "Última: hoje", "silver", "7")])
AGENDA = page("AGENDA", [("bell", O, "Tomar o remédio", "Hoje, às 18:00", O, ""), ("clock", O, "Notícias do dia", "Seg a sex, às 08:00", "silver", ""), ("pause", "dim", "Preço do dólar", "Pausada", "dim", "")])
LIST = page("MERCADO", [("box", 0, "Leite", "", "", ""), ("box", 0, "Café", "", "", ""), ("boxed", 0, "Pão", "", "", "")])


def routine(r):
    g = Page(r)
    title_bar(g.s, "ROTINA", back=True)
    d = g.L.dot(4)
    s = g.s
    s.pixels(icons.SYSTEM["clock"], g.L.cx - 9 * d // 2, g.at(38, 78), d, O)
    g.mid("Notícias do dia", g.at(98, 146), 20, C["paper"], 650)
    g.mid("Segunda a sexta, às 08:00", g.at(120, 172), 14)
    g.mid("Só avisa se houver novidade", g.at(142, 196), 13, C["dim"])
    g.pair("Pausar", "Rodar já")
    return s


def note(r):
    g = Page(r)
    s, L = g.s, g.L
    title_bar(s, "NOTA", back=True)
    y, h = g.at(36, 78), g.at(121, 160)
    x, w = L.span(y, y + h, L.px(6) if r else 0)
    card(s, x, y, w, h)
    for i, t in enumerate(["O portão novo abre com", "a tag azul. Pegar outra", "com o síndico."]): s.text(t, x + L.px(14), y + L.px(32 + 24 * i), L.font(16), C["paper"], 500)
    s.text("Hoje, às 14:02", x + L.px(14), y + h - L.px(14), L.font(13), C["dim"], 500)
    g.pair("Apagar", "Ouvir")
    return s


def found(r):
    g = Page(r)
    s, L = g.s, g.L
    title_bar(s, "RESPOSTA", back=True)
    g.mid("Dólar a R$ 5,65", g.at(68, 116), 22, C["paper"], 700)
    g.mid("Subiu 0,09% hoje.", g.at(96, 148), 15)
    g.mid("No ano, alta de 3,15%.", g.at(118, 172), 15)
    g.mid("Fonte: valemoney.com.br", g.at(146, 204), 13, C["dim"])
    g.pair("Me avise", "Ouvir")
    return s


SCREENS = [("31-wifi-no-internet", wifi_home), ("31b-why", wifi_why), ("32-my-day", MENU), ("32b-agenda", AGENDA),
           ("32c-routine", routine), ("32d-list", LIST), ("32e-note", note), ("32f-answer", found)]


def main():
    here = OUT / "day"
    here.mkdir(parents=True, exist_ok=True)
    for board in ("round", "square"):
        tiles = []
        for name, fn in SCREENS:
            svg, png = here / f"{name}-{board}.svg", here / f"{name}-{board}.png"
            svg.write_text(fn(board == "round").svg())
            subprocess.run(["rsvg-convert", str(svg), "-o", str(png)], check=True)
            if board == "round":  # what the glass shows
                c = ROUND.cx - .5
                subprocess.run(["magick", str(png), "(", "-size", f"{ROUND.w}x{ROUND.h}", "xc:black", "-fill", "white", "-draw",
                                f"circle {c},{c} {c},0", ")", "-alpha", "off", "-compose", "CopyOpacity", "-composite", str(png)], check=True)
            else:
                subprocess.run(["magick", str(png), "-filter", "point", "-resize", "200%", str(png)], check=True)
            tiles.append(str(png))
        sheet = OUT.parent / "preview" / f"day-{board}.png"
        subprocess.run(["magick", "montage", *tiles, "-tile", "4x", "-geometry", "+16+16", "-background", "#3A3D44", "-strip", str(sheet)], check=True)
        print(sheet)


if __name__ == "__main__":
    main()
