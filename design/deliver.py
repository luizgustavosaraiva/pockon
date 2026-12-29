#!/usr/bin/env python3
"""A file that the agent made gets to the person: they choose one of the services they connected, or open it on the dashboard. Pockon
sends no e-mail of its own: a mail service is one of the connected ones. Approved on 2026-12-29. Run: python3 design/deliver.py.
Output in design/out/deliver/."""
import icons
from build import C, card, title_bar
from day import rows, sheets
from recorder import Page

Y, P, S, D = C["yellow"], C["paper"], C["silver"], C["dim"]


def ready(r, right="Enviar"):
    g = Page(r)
    title_bar(g.s, "ARQUIVO PRONTO", back=True)
    g.art(icons.SYSTEM["sheet"], g.at(40, 80), g.L.dot(6), P)
    g.mid("Vendas de dezembro", g.at(118, 164), 18, P, 650)
    g.mid("Planilha · 24 KB", g.at(140, 190), 14)
    g.pair("Depois", right)
    return g.s


def where(r):
    """Only what the person connected, then the dashboard, which is always there."""
    g = Page(r)
    title_bar(g.s, "ENVIAR PARA", back=True)
    rows(g, [("send", Y, "Google Drive", "Conectado", S, None), ("send", Y, "Gmail", "Conectado", S, None),
             ("cloud", Y, "Abrir no painel", None, S, None)])
    return g.s


def sent(r):
    g = Page(r)
    title_bar(g.s, "ENVIADO", back=True)
    g.art(icons.SYSTEM["done"], g.at(42, 82), g.L.dot(6))
    g.mid("Vendas de dezembro", g.at(118, 164), 18, P, 650)
    g.mid("Enviado: Google Drive", g.at(140, 190), 14)
    g.one("Pronto")
    return g.s


def link(r):
    """The address is short enough to type. Without the person's login it opens nothing."""
    g = Page(r)
    s, L = g.s, g.L
    title_bar(s, "NO PAINEL", back=True)
    g.mid("Vendas de dezembro", g.at(62, 108), 18, P, 650)
    y, h = g.at(78, 126), g.at(56, 58)
    x, w = L.span(y, y + h, L.px(8) if r else 0)
    card(s, x, y, w, h)
    s.text("pockon.exemplo.com", L.cx, y + L.px(23), L.font(14), S, 500, "middle")
    s.text("/a/k7m2p9", L.cx, y + L.px(45), L.font(18), Y, 650, "middle")
    g.mid("Só abre com a sua conta", g.at(155, 214), 14)
    g.one("Pronto")
    return g.s


def failed(r):
    g = Page(r)
    title_bar(g.s, "NÃO DEU CERTO", back=True)
    g.art(icons.SYSTEM["warning"], g.at(40, 80), g.L.dot(5), C["orange"])
    g.mid("Não foi enviado", g.at(112, 158), 18, P, 650)
    g.mid("Vendas de dezembro", g.at(134, 182), 14)
    g.mid("Está guardado no painel", g.at(152, 202), 14)
    g.pair("No painel", "Tentar")
    return g.s


if __name__ == "__main__":
    sheets("deliver", [("01-ready", ready), ("02-where", where), ("03-sent", sent), ("04-link", link), ("05-failed", failed),
                       ("06-nothing-connected", lambda r: ready(r, "No painel"))])
