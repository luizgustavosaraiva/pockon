#!/usr/bin/env python3
"""The dashboards where the gadget was linked, like the networks of the Wi-Fi: the list, one of them, and a new one.

Approved by the owner on 2026-12-31; the firmware's are in gadget/src/ui.c. Run: python3 design/panels.py. Output in design/out/panels/."""
import icons
from build import C, row, scrollbar, title_bar
from day import sheets
from recorder import Page

Y = C["yellow"]


def rows(g, title, items, total=0):
    """A title and a list; each icon in a colour of its own."""
    title_bar(g.s, title, back=True)
    L, y = g.L, g.at(40, 74)
    for label, icon, color in items:
        h = L.px(62)
        x, w = L.span(y, y + h, L.px(8)) if g.round else (12, 216)
        row(g.s, y, label, icon, x=x, w=w, chevron=True)
        d = L.dot(3)
        g.s.pixels(icons.SYSTEM[icon], x + L.px(12), y + (h - 9 * d) // 2, d, color)
        y += h + L.px(6) if g.round else L.px(66)
    if total:
        scrollbar(g.s, 40, 192, 0, 3, total)


def saved(r):
    g = Page(r)
    rows(g, "PAINEL", [("pockon.exemplo…" if r else "pockon.ex…", "check", Y), ("oficina.exemplo.com" if r else "oficina.ex…", "cloud", C["silver"]), ("Novo painel", "plus", C["paper"])])
    return g.s


def one(r):
    g = Page(r)
    title_bar(g.s, "PAINEL", back=True)
    d = g.L.dot(5)
    g.s.pixels(icons.SYSTEM["cloud"], g.L.cx - 9 * d // 2, g.at(44, 84), d, C["dim"])
    g.mid("oficina.exemplo.com", g.at(110, 166), 18, C["paper"], 650)
    g.mid("Painel salvo", g.at(132, 188), 14)
    g.pair("Esquecer", "Conectar", ("danger", "primary"))
    return g.s


def new(r):
    """Only where the glass has room for the keyboard: on a narrower one a new dashboard goes straight to the phone."""
    g = Page(r)
    rows(g, "NOVO PAINEL", [("Pelo celular", "phone", C["paper"]), ("Digitar aqui", "plus", C["paper"])])
    return g.s


def phone(r):
    g = Page(r)
    title_bar(g.s, "NOVO PAINEL", back=True)
    d = g.L.dot(6)
    g.s.pixels(icons.SYSTEM["phone"], g.L.cx - 9 * d // 2, g.at(42, 84), d, Y)
    g.mid("Celular conectado", g.at(124, 172), 18, C["paper"], 650)
    for i, t in enumerate(["Digite o endereço na página.", "Não abriu? Desligue os dados", "móveis e acesse 192.168.4.1."]):
        g.mid(t, g.at(150, 200) + i * g.L.px(20), 14)
    return g.s


def going(r):
    """From the tap on, until the dashboard answers: the P's dots light one after the other."""
    g = Page(r)
    title_bar(g.s, "PAINEL", back=True)
    d, y = g.L.dot(5), g.at(56, 94)
    g.s.pixels(icons.LOGO, g.L.cx - 4 * d, y, d)
    for dx, dy in ((6, 1), (7, 3)):  # the first one is lit
        g.s.rect(g.L.cx - 4 * d + dx * d, y + dy * d, d, d, C["raised"])
    g.mid("Conectando…", g.at(132, 178), g.at(18, 22) if not r else 22, C["paper"], 650)
    g.mid("oficina.exemplo.com", g.at(158, 208), 15 if not r else 16)
    return g.s


SCREENS = [("34-panels", saved), ("34b-panel", one), ("34c-new", new), ("34d-phone", phone), ("34e-going", going)]

if __name__ == "__main__":
    sheets("panels", SCREENS)
