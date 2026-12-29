#!/usr/bin/env python3
"""The assistant while it works, what was said before, and answering an agent with one's own voice. Approved on 2026-12-29, except
the lists of answers (09 to 12), which wait for the owner's word. Run: python3 design/assistant.py. Output in design/out/assistant/."""
import icons
from build import C, button, card, page_dots, scrollbar, title_bar
from day import sheets
from notices import words
from recorder import Page

O, Y, P, S, D = C["orange"], C["yellow"], C["paper"], C["silver"], C["dim"]
BODY = [r.replace("y", ".").replace("o", ".").replace("r", ".") for r in icons.LOGO]
SPARKS = [(4, 0, "yellow"), (6, 1, "orange"), (7, 3, "red")]


def mark(g, y, dot, t):
    """The P of Pockon, whose three dots light one after the other: the same that its sound has."""
    x = g.L.cx - 4 * dot
    g.s.pixels(BODY, x, y, dot, P)
    for i, (cx, cy, color) in enumerate(SPARKS):
        g.s.rect(x + cx * dot, y + cy * dot, dot, dot, C[color] if i == t else C["raised"])


def hint(g, active):
    """Two pages: the assistant, and on its left what was said before."""
    page_dots(g.s, 2, active, g.at(218, 304))


def idle(r):
    g = Page(r)
    title_bar(g.s, "ASSISTENTE")
    dot = g.L.dot(7)
    g.s.pixels(icons.LOGO, g.L.cx - 4 * dot, g.at(48, 92), dot)
    g.mid("Segure a tela e fale", g.at(156, 214), 19, P, 650)
    g.mid("Deslize para ver as conversas", g.at(182, 240), 14, S)
    hint(g, 0)
    return g.s


def working(r, t=0, what="Buscando os domínios", where="Cloudflare"):
    """A question that takes a while: what it does now, in a person's words, and under it with which service."""
    g = Page(r)
    title_bar(g.s, "ASSISTENTE")
    g.mid("Quais são os meus domínios?", g.at(56, 92), 14, D)
    mark(g, g.at(72, 106), g.L.dot(6), t)
    g.mid(what, g.at(166, 214), 18, P, 650)
    g.mid(where, g.at(188, 238), 14, Y, 600)
    g.mid("12 s", g.at(218, 272), 13, D)
    return g.s


def steps(r):
    """More than one step: what is done stays, and the last line is what it does now."""
    g = Page(r)
    s, L = g.s, g.L
    title_bar(s, "ASSISTENTE")
    g.mid("Relatório dos domínios", g.at(56, 92), 14, D)
    d = L.dot(2)
    for i, (text, now) in enumerate([("Achou 14 domínios", False), ("Viu as datas", False), ("Montando a planilha", True)]):
        x, y = g.at(16, 82), g.at(88, 126) + i * L.px(30)
        if now:
            for k in range(3): s.rect(x + k * 3 * d, y - 5 * d, 2 * d, 2 * d, O if k == 1 else C["raised"])
        else: s.pixels(icons.SYSTEM["check"], x, y - 9 * d + L.px(2), d, Y)
        s.text(text, x + 9 * d + L.px(10), y, L.font(16), P if now else S, 650 if now else 500)
    g.pair("Parar", "Sair", ("secondary", "secondary"))
    return s


TALKS = [("Quais são os meus domínios?", "São 14. Três vencem em janeiro.", "11:20"),
         ("Me lembra do remédio às 20h", "Certo, eu aviso às 20h.", "10:42"), ("Como fica o tempo amanhã?", "Chuva à tarde, 24 graus.", "Ontem")]


def before(r):
    g = Page(r)
    s, L = g.s, g.L
    title_bar(s, "CONVERSAS")
    h, step = L.px(66), L.px(71)
    for i, (q, a, when) in enumerate(TALKS):
        y = g.at(38, 78) + i * step
        if r and y + h > L.px(296): break
        x, w = L.span(y, min(y + h, L.h), L.px(4) if r else 0)
        card(s, x, y, w, h)
        room = int((w - L.px(26)) / (L.font(15) * .56))
        s.text(q if len(q) <= room else q[:room - 1].rstrip() + "…", x + L.px(13), y + L.px(23), L.font(15), Y, 600)
        room = int((w - L.px(26)) / (L.font(14) * .54))
        s.text(a if len(a) <= room else a[:room - 1].rstrip() + "…", x + L.px(13), y + L.px(41), L.font(14), P, 500)
        s.text(when, x + L.px(13), y + L.px(57), L.font(12), D, 500)
    if r: hint(g, 1)
    else: scrollbar(s, 38, 196, 0, 3, 10)
    return s


def one(r):
    g = Page(r)
    s, L = g.s, g.L
    title_bar(s, "11:20")
    x, a = (L.cx, "middle") if r else (12, "start")
    s.text("Quais são os meus domínios?", x, g.at(58, 98), L.font(15), Y, 600, a)
    for i, l in enumerate(["São 14. Três vencem em", "janeiro: o primeiro é o da", "loja, no dia 9."]):
        s.text(l, x, g.at(86, 128) + i * L.px(23), L.font(16), P, 500, a)
    g.pair("Apagar", "Ouvir")
    return s


def who(g, y):
    g.s.text("Claude Code", g.L.cx if g.round else 12, y, g.L.font(14), S, 500, "middle" if g.round else "start")


def question(r):
    """An agent that asks: its options, and one's own words."""
    g = Page(r)
    title_bar(g.s, "RESPONDER?", back=True)
    who(g, g.at(54, 90))
    words(g, "Qual banco de dados?", ["Para o projeto da loja."], g.at(84, 124), g.at(106, 146))
    s, L = g.s, g.L
    y, h = g.at(118, 160), L.px(44)
    x, w = L.span(y, y + h, L.px(16) if r else 0)
    card(s, x, y, w, h)
    s.pixels(icons.SYSTEM["mic"], x + L.px(14), y + (h - 9 * L.dot(3)) // 2, L.dot(3), Y)
    s.text("Segure e responda" if not r else "Segure e responda falando", x + L.px(50), y + L.px(28), L.font(14), P, 600)
    g.pair("SQLite", "Postgres", ("secondary", "secondary"))
    return s


def confirm(r):
    g = Page(r)
    title_bar(g.s, "SUA RESPOSTA", back=True)
    who(g, g.at(58, 96))
    s, L = g.s, g.L
    x, a = (L.cx, "middle") if r else (12, "start")
    for i, l in enumerate(["Nenhum dos dois. Usa o que", "já existe no servidor e só", "cria uma tabela nova."]):
        s.text(l, x, g.at(90, 130) + i * L.px(23), L.font(16), Y, 500, a)
    g.pair("De novo", "Enviar")
    return s


ANSWERS = ["Postgres", "SQLite", "MySQL", "O que já existe", "Decida você"]
CHECKS = ["Login", "Carrinho", "Relatórios", "Avisos"]


def answers(r, first=0, picked=None, many=None, part=None):
    """Any number of answers: the question goes up with the list, and the bar for one's own words stays. `many`: more than one may be
    ticked, and the bar's place has Enviar. `part`: which of several questions this is."""
    g = Page(r)
    s, L = g.s, g.L
    top, bar_h = g.at(38, 76), L.px(44)
    bar = g.at(186, 264)
    list_ = CHECKS if many is not None else ANSWERS
    y = top
    if first == 0:
        x, a = (L.cx, "middle") if r else (12, "start")
        s.text("Claude Code" + (f" · {part}" if part else ""), x, y + L.px(16), L.font(14), S, 500, a)
        s.text("O que testar?" if many is not None else "Qual banco de dados?", x, y + L.px(41), L.font(19), P, 650, a)
        y += L.px(54)
    row = L.touch
    for i, label in enumerate(list_[first:], first):
        if y + L.px(20) > bar: break
        x, w = L.span(y, min(y + row, L.h), L.px(4) if r else 0)
        if not r: w -= L.px(6)
        mine = picked == i
        card(s, x, y, w, row, Y if mine else None)
        side, ty = L.px(26), y + row // 2 + L.px(6)
        if many is None:
            s.text(str(i + 1), x + L.px(27), ty, L.font(17), C["lead"] if mine else Y, 700, "middle")
        else:
            on = i in many
            s.notched(x + L.px(14), y + (row - side) // 2, side, side, Y if on else C["raised"], 3)
            d = L.dot(2)
            if on: s.pixels(icons.SYSTEM["check"], x + L.px(14) + (side - 9 * d) // 2, y + (row - 9 * d) // 2, d, C["lead"])
        s.text(label, x + L.px(52), ty, L.font(17), C["lead"] if mine else P, 650)
        y += row + L.px(5)
    s.rect(0, bar - L.px(4), L.w, L.h - bar + L.px(4), C["black"])  # the list goes under the bar
    s.rect(0, 0, L.w, top - L.px(2), C["black"])
    title_bar(s, "RESPONDER?", back=True)
    x, w = L.span(bar, bar + bar_h, L.px(4) if r else 0)
    if many is not None:
        half = (w - L.gap) // 2
        card(s, x, bar, half, bar_h)
        s.pixels(icons.SYSTEM["mic"], x + (half - 9 * L.dot(3)) // 2, bar + (bar_h - 9 * L.dot(3)) // 2, L.dot(3), Y)
        card(s, x + w - half, bar, half, bar_h, Y)
        s.text("Enviar", x + w - half // 2, bar + L.px(28), L.font(17), C["lead"], 650, "middle")
    else:
        s.pixels(icons.SYSTEM["mic"], L.cx - L.px(92), bar + (bar_h - 9 * L.dot(2)) // 2, L.dot(2), Y)
        s.text("Ou segure a tela e fale", L.cx + L.px(12), bar + L.px(27), L.font(14), P, 600, "middle")
    scrollbar(s, top, bar - top - L.px(4), first, 2, len(list_))
    return s


SCREENS = [("01-idle", idle), ("02-working", working), ("03-working", lambda r: working(r, 1, "Lendo o resultado")), ("04-steps", steps),
           ("05-before", before), ("06-one", one), ("07-question", question), ("08-confirm", confirm),
           ("09-answers", answers), ("10-answers-end", lambda r: answers(r, 3)), ("11-picked", lambda r: answers(r, 1, picked=2)),
           ("12-many", lambda r: answers(r, 0, many={0}, part="2 de 3"))]
if __name__ == "__main__":
    sheets("assistant", SCREENS)
