#!/usr/bin/env python3
"""Files and running code: what the gadget asks before a program runs, how it follows the work and how a file gets to
the person. A proposal, not approved yet. Run: python3 design/files.py. Output in design/out/files/."""
import icons
from build import C, card, qr, qr_modules, scrollbar, title_bar
from day import sheets
from notices import head, words
from recorder import Page

O, Y, P, S, D = C["orange"], C["yellow"], C["paper"], C["silver"], C["dim"]
SHEET = ["#######..", "#.....##.", "#.....###", "#.......#", "#.yy.yy.#", "#.......#", "#.yy.yy.#", "#.......#", "#########"]
FILE = ["#######..", "#.....##.", "#.....###", "#.......#", "#.yyyyy.#", "#.......#", "#.yyy...#", "#.......#", "#########"]


def ask(r, big, lines, right="Permitir", note=None):
    g = Page(r)
    title_bar(g.s, "APROVAR?", back=False)
    head(g, "pockon", "Pockon", g.at(40, 78))
    words(g, big, lines, g.at(92, 134), g.at(116, 160))
    if note:
        g.mid(note, g.at(156, 234), 13, Y) if r else g.s.text(note, 12, 156, 13, Y, 500)
    g.pair("Negar", right)
    return g.s


def run(r):
    return ask(r, "Rodar um programa?", ["Lê vendas.xlsx e", "monta o relatório."], note="Sem acesso à internet")


def net(r):
    return ask(r, "Usar a internet?", ["O programa baixa um", "arquivo de bcb.gov.br"])


def routine(r):
    g = Page(r)
    title_bar(g.s, "APROVAR?", back=False)
    head(g, "pockon", "Relatório das 8h", g.at(40, 78))
    words(g, "Rodar sem perguntar?", ["Só nesta rotina. Dá para", "mudar no painel."], g.at(92, 134), g.at(116, 160))
    g.pair("Perguntar", "Sempre")
    return g.s


STEPS = [("Baixou o arquivo", "done"), ("Leu a planilha", "done"), ("Montando o relatório", "now")]


def work(r):
    g = Page(r)
    s, L = g.s, g.L
    title_bar(s, "TRABALHANDO", back=True)
    for i, (t, st) in enumerate(STEPS):
        y = g.at(62, 104) + i * L.px(32)
        x = g.at(16, 104)
        d = L.dot(2)
        if st == "done":
            s.pixels(icons.SYSTEM["check"], x, y - 9 * d + L.px(2), d, Y)
        else:
            for k in range(3):
                s.rect(x + k * 3 * d, y - 5 * d, 2 * d, 2 * d, O)
        s.text(t, x + 9 * d + L.px(10), y, L.font(16), P if st == "now" else S, 600 if st == "now" else 500)
    g.mid("Você pode sair desta tela", g.at(156, 216), 13, D)
    g.pair("Parar", "Sair", ("secondary", "secondary"))
    return s


def ready(r):
    g = Page(r)
    title_bar(g.s, "ARQUIVO PRONTO", back=True)
    d = g.L.dot(6)
    g.art(SHEET, g.at(40, 80), d, P)
    g.mid("Vendas de dezembro", g.at(118, 164), 18, P, 650)
    g.mid("Planilha · 24 KB", g.at(140, 190), 14)
    g.pair("Depois", "Abrir")
    return g.s


def phone(r):
    g = Page(r)
    title_bar(g.s, "NO CELULAR", back=True)
    code = qr_modules("https://pockon.exemplo.com/a/k7m2p9")
    n = len(code) + 4
    dot = g.at(150, 172) // n
    y = g.at(34, 76)
    qr(g.s, code, g.L.cx - n * dot // 2, y, dot)
    y += n * dot
    g.mid("Aponte a câmera do celular", y + g.L.px(22), 15, P, 600)
    g.mid("Vale por 10 minutos", y + g.L.px(41), 13)
    return g.s


def send(r):
    return ask(r, "Enviar o arquivo?", ["Vendas de dezembro", "Para: bia@exemplo.com"], "Enviar")


def failed(r):
    g = Page(r)
    title_bar(g.s, "NÃO DEU CERTO", back=True)
    d = g.L.dot(5)
    g.s.pixels(icons.SYSTEM["warning"], g.L.cx - 9 * d // 2, g.at(40, 80), d, O)
    g.mid("O site não respondeu", g.at(112, 158), 18, P, 650)
    g.mid("Não baixei o arquivo.", g.at(134, 182), 14)
    g.mid("O relatório não foi feito.", g.at(152, 202), 14)
    g.pair("Sair", "Tentar")
    return g.s


SCREENS = [("1-run", run), ("2-net", net), ("3-routine", routine), ("4-work", work), ("5-ready", ready), ("6-phone", phone), ("7-send", send), ("8-failed", failed)]
if __name__ == "__main__":
    sheets("files", SCREENS)
