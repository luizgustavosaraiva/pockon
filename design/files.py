#!/usr/bin/env python3
"""Files and commands: what the gadget asks before the agent acts, what is never done, how it follows the work and how a file gets to
the person. A proposal, not approved yet. Run: python3 design/files.py. Output in design/out/files/."""
import icons
from build import C, card, qr, qr_modules, scrollbar, title_bar
from day import sheets
from notices import head, words
from recorder import Page

O, Y, P, S, D = C["orange"], C["yellow"], C["paper"], C["silver"], C["dim"]
SHEET = ["#######..", "#.....##.", "#.....###", "#.......#", "#.yy.yy.#", "#.......#", "#.yy.yy.#", "#.......#", "#########"]
FILE = ["#######..", "#.....##.", "#.....###", "#.......#", "#.yyyyy.#", "#.......#", "#.yyy...#", "#.......#", "#########"]


def ask(r, big, lines, right="Permitir", kind="primary", who="Pockon"):
    g = Page(r)
    title_bar(g.s, "APROVAR?", back=False)
    head(g, "pockon", who, g.at(40, 78))
    words(g, big, lines, g.at(92, 134), g.at(116, 160))
    g.pair("Negar", right, ("secondary", kind))
    return g.s


def order(r, big, line, effect, right="Permitir", kind="primary", color=S):
    """A command, as it is: what runs, and under it what the system guarantees or counted, never what the agent says."""
    g = Page(r)
    s, L = g.s, g.L
    title_bar(s, "APROVAR?", back=False)
    s.text(big, L.cx, g.at(54, 100), L.font(19), P, 650, "middle")
    y, h = g.at(66, 116), g.at(40, 44)
    x, w = L.span(y, y + h, L.px(10) if r else 0)
    card(s, x, y, w, h)
    s.text(line, L.cx, y + g.at(26, 28), L.font(15), Y, 600, "middle")
    for i, l in enumerate(effect):
        s.text(l, L.cx, g.at(130, 188) + i * L.px(20), L.font(15), color if i == 0 else S, 600 if i == 0 and color != S else 500, "middle")
    g.pair("Negar", right, ("secondary", kind))
    return s


def run(r):
    return order(r, "Rodar um comando?", "python relatorio.py", ["Só na pasta, sem internet", "Toque para ver tudo"])


def open_(r):
    return ask(r, "Mudar um arquivo?", ["Vendas de dezembro.xlsx", "A versão atual fica guardada."])


def net(r):
    return ask(r, "Abrir um site?", ["Para baixar um arquivo:", "bcb.gov.br"])


def danger(r):
    return order(r, "Apagar 214 arquivos?", "rm -rf Relatórios", ["Comando perigoso", "Fica 30 dias na lixeira."], "Apagar", "danger", O)


def blocked(r):
    g = Page(r)
    s, L = g.s, g.L
    title_bar(s, "BLOQUEADO", back=True)
    d = L.dot(4)
    s.pixels(icons.SYSTEM["shield"], L.cx - len(icons.SYSTEM["shield"][0]) * d // 2, g.at(38, 78), d, O)
    y, h = g.at(82, 122), g.at(34, 38)
    x, w = L.span(y, y + h, L.px(20) if r else 0)
    card(s, x, y, w, h)
    s.text("rm -rf /", L.cx, y + g.at(23, 25), L.font(15), Y, 600, "middle")
    g.mid("Não deixei rodar", g.at(138, 184), 17, P, 650)
    g.mid("Mexe fora da pasta dele.", g.at(157, 206), 14)
    g.pair("Parar tudo", "Continuar", ("secondary", "primary"))
    return s


def routine(r):
    g = Page(r)
    title_bar(g.s, "APROVAR?", back=False)
    head(g, "pockon", "Relatório das 8h", g.at(40, 78))
    words(g, "Deixar rodar sozinha?", ["Só estes 3 comandos. Se", "mudar algo, eu pergunto."], g.at(92, 134), g.at(116, 160))
    g.pair("Perguntar", "Deixar")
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


SCREENS = [("01-run", run), ("02-change", open_), ("03-net", net), ("04-danger", danger), ("05-blocked", blocked), ("06-routine", routine),
           ("07-work", work), ("08-ready", ready), ("09-phone", phone), ("10-send", send), ("11-failed", failed)]
if __name__ == "__main__":
    sheets("files", SCREENS)
