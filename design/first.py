#!/usr/bin/env python3
"""The first start, linked like a TV: Wi-Fi and the dashboard's address by phone, then a QR code and six numbers.

Approved by the owner on 2026-12-28; the firmware's are in gadget/src/ui.c. Run: python3 design/first.py. Output in design/out/first/."""
import icons
from build import C, big_time, card, qr, qr_modules, title_bar
from day import sheets
from recorder import Page

O, Y = C["orange"], C["yellow"]


def scan(g, title, data, back=True):
    """A title and a QR code in whole pixels, as big as leaves room for two lines under it. Returns where it ends."""
    title_bar(g.s, title, back=back)
    code = qr_modules(data)
    n = len(code) + 4
    dot = g.at(150, 172) // n
    y = g.at(34, 76)
    qr(g.s, code, g.L.cx - n * dot // 2, y, dot)
    return y + n * dot


def wifi(r):
    g = Page(r)
    y = scan(g, "1 DE 2: WI-FI", "WIFI:T:WPA;S:Pockon-4F2A;P:k7m2p9qx;;")
    g.mid("Aponte a câmera do celular", y + g.L.px(22), 15, C["paper"], 600)
    g.mid("Pockon-4F2A · senha k7m2p9qx", y + g.L.px(41), 13)
    return g.s


def code(r):
    g = Page(r)
    y = scan(g, "2 DE 2: PAINEL", "https://pockon.exemplo.com/g/820629")
    g.s.ptext("820 629", g.L.cx, y + g.L.px(9), g.L.dot(3), Y, "middle")
    g.mid("Aponte a câmera ou digite", y + (g.L.px(52) if r else 48), 13)
    return g.s


def missing(r):
    g = Page(r)
    title_bar(g.s, "2 DE 2: PAINEL", back=True)
    d = g.L.dot(5)
    g.s.pixels(icons.LOGO, g.L.cx - len(icons.LOGO[0]) * d // 2, g.at(38, 80), d)
    g.mid("Você já tem um painel?", g.at(112, 158), 18, C["paper"], 650)
    g.mid("É nele que ficam a sua IA,", g.at(134, 182), 14)
    g.mid("os plugins e as conversas.", g.at(152, 202), 14)
    g.pair("Não", "Tenho")
    return g.s


def none(r):
    g = Page(r)
    y = scan(g, "CRIAR PAINEL", "https://pockon.com/painel")
    g.mid("Veja como criar o seu", y + g.L.px(22), 15, C["paper"], 600)
    g.mid("pockon.com/painel", y + g.L.px(41), 13)
    return g.s


def done(r):
    g = Page(r)
    title_bar(g.s, "PRONTO", back=False)
    d = g.L.dot(6)
    g.s.pixels(icons.SYSTEM["check"], g.L.cx - 9 * d // 2, g.at(38, 78), d, Y)
    g.mid("Tudo ligado", g.at(118, 166), 20, C["paper"], 650)
    g.mid("Conta de Luiz", g.at(142, 192), 15)
    g.one("Começar")
    return g.s


def silent(r):
    g = Page(r)
    title_bar(g.s, "2 DE 2: PAINEL", back=True)
    d = g.L.dot(5)
    g.s.pixels(icons.SYSTEM["warning"], g.L.cx - 9 * d // 2, g.at(40, 80), d, O)
    g.mid("O painel não respondeu", g.at(112, 158), 18, C["paper"], 650)
    g.mid("Confira se está certo:", g.at(134, 182), 14)
    g.mid("pockon.exemplo.com", g.at(152, 202), 14, Y, 600)
    g.pair("Endereço", "Tentar")
    return g.s


def home(r):
    g = Page(r)
    L, s = g.L, g.s
    d = L.dot(2)
    side = 9 * d
    if r:
        x = L.cx - (2 * side + L.px(10)) // 2
        s.pixels(icons.SYSTEM["wifi"], x, L.px(34), d)
        s.pixels(icons.SYSTEM["battery-full"], x + side + L.px(10), L.px(34), d)
    else:
        s.ptext("14:17", 12, 6, 2)
        s.pixels(icons.SYSTEM["battery-full"], 240 - 12 - side, 3, d)
        s.pixels(icons.SYSTEM["wifi"], 240 - 12 - 2 * side - 4, 3, d)
    big_time(s, "14:17", g.at(52, 84), 13 if r else 7)
    g.mid("Seg, 28 de dezembro", g.at(126, 188), 17 if r else 16)
    y, h = g.at(150, 214), g.at(62, 66)
    x, w = L.span(y, y + h, L.px(22) if r else 0)
    card(s, x, y, w, h)
    s.pixels(icons.LOGO, x + L.px(16), y + (h - 9 * L.dot(3)) // 2, L.dot(3))
    s.text("Falta o painel", x + L.px(54), y + g.at(27, 29), L.font(16), C["paper"], 650)
    s.text("Toque para ligar", x + L.px(54), y + g.at(48, 50), L.font(13), C["silver"], 500)
    return s


SCREENS = [("33-wifi", wifi), ("33b-dashboard", missing), ("33c-create", none), ("33d-code", code),
           ("33e-done", done), ("33f-silent", silent), ("33g-home-later", home)]

if __name__ == "__main__":
    sheets("first", SCREENS)
