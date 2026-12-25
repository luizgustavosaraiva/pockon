#!/usr/bin/env python3
"""The agentes.chat plugin's screens, on both boards, with the agents drawn by the plugin's own code. Run: python3 design/chat.py;
with --film, also the film of them moving (needs ffmpeg). Output in design/out/chat/, and the two boards in design/preview/.
They wait for the owner's yes: after it they join build.py's and round.py's lists."""
import functools
import math
import multiprocessing
import pathlib
import shutil
import subprocess
import sys

import icons
from bots import above, bot, dithered, idle, look, pose, sleeping, speak, sticker, tones
from build import C, OUT, button, ring, scrollbar, segments, status_bar, title_bar
from draw import Svg
from layout import REFERENCE, board

ROUND = board("waveshare/esp32-s3-touch-amoled-1.75c")
CHECK = ["......##", ".....##.", "#...##..", "##.##...", ".###....", "..#....."]
LODI, VITAL, NINA, RUI = look("teal", "round", "headset"), look("violet", "happy", "crown"), look("rose", "round", "antenna"), look("amber", "wide", "beanie")
hexed = lambda c: "#%02X%02X%02X" % c


class Screen(Svg):
    """One drawing for the two shapes: `at` takes a number for the square screen and one for the round, in pixels."""

    def __init__(self, L, who=LODI):
        super().__init__(L.w, L.h, layout=L)
        self.who, self.cx = who, L.w // 2
        self.light, self.deep, self.action = tones(who)

    def at(self, square, round_):
        return round_ if self.L.round else square

    def line(self, text, x, y, size, color=C["paper"], weight=500, anchor="middle"):
        self.text(text, x, y, self.L.font(size), color, weight, anchor)

    def middle(self, text, square, round_, size, color=C["paper"], weight=500):
        self.line(text, self.cx, self.at(square, round_), size, color, weight)

    def status(self):
        if not self.L.round:
            return status_bar(self, bt=None)
        d = self.L.dot(2)  # one row in the middle: the corners are gone
        self.ptext("09:41", self.cx - 74, 40, d)
        self.pixels(icons.SYSTEM["wifi"], self.cx + 12, 38, d)
        self.pixels(icons.SYSTEM["battery-full"], self.cx + 46, 38, d)

    def dots(self, n, active, y):
        """Who else is there, to the sides: the one here in its color."""
        d = self.L.dot(3) * 2
        for i in range(n):
            self.rect(self.cx + (2 * i - n) * d + d // 2, y, d, d, hexed(self.light) if i == active else C["raised"])

    def action_button(self, x, y, w, h, label):
        dithered(self, self.who, x, y, w, h, self.L.dot(3))
        self.line(label, x + w // 2, y + h // 2 + self.L.px(7), 18, C["paper"], 650)

    def buttons(self, left, right, ready=True):
        L, y = self.L, self.at(168, 318)
        x, w = L.span(y, y + L.touch, 4) if L.round else (L.m, L.w - 2 * L.m)
        bw = (w - L.gap) // 2
        button(self, x, y, bw, left, "secondary")
        if ready:
            self.action_button(x + w - bw, y, bw, L.touch, right)
        else:
            button(self, x + w - bw, y, bw, right, "disabled")

    def answers(self, left, right):
        """Two answers of the same weight: the color must not push the person to one of them."""
        L, y = self.L, self.at(168, 318)
        x, w = L.span(y, y + L.touch, 4) if L.round else (L.m, L.w - 2 * L.m)
        bw = (w - L.gap) // 2
        self.action_button(x, y, bw, L.touch, left)
        self.action_button(x + w - bw, y, bw, L.touch, right)

    def header(self, name, note, p):
        """Who is asking, standing on a plate of its own color, its head over the edge."""
        L = self.L
        if L.round:
            w = 280
            dithered(self, self.who, self.cx - w // 2, 62, w, 58, L.dot(3))
            bot(self, self.who, self.cx - w // 2 + 16, 48, 64, p)
            x, y = self.cx - w // 2 + 98, 62
            self.line(name, x, y + 25, 16, weight=700, anchor="start")
            self.line(note, x, y + 46, 14, anchor="start")
        else:
            dithered(self, self.who, L.m, 18, L.w - 2 * L.m, 44, 3)
            bot(self, self.who, 22, 14, 44, p)
            self.line(name, 78, 37, 16, weight=700, anchor="start")
            self.line(note, 78, 54, 14, anchor="start")

    def box(self, y, h, lines, part, size):
        """What has to be read whole; the bar inside says how much of it was."""
        L = self.L
        x, w = L.span(y, y + h, 6) if L.round else (L.m, L.w - 2 * L.m)
        self.notched(x, y, w, h, C["graphite"], 6)
        for i, (t, color) in enumerate(lines):
            self.line(t, x + L.px(12), y + L.px(20) + i * L.px(19), 14, C[color], anchor="start")
        bar, free = L.dot(3), h - L.px(16)
        self.rect(x + w - L.px(9), y + L.px(8), bar, free, C["raised"])
        self.rect(x + w - L.px(9), y + L.px(8) + round(free * (1 - size) * part), bar, round(free * size), hexed(self.light))


def hero(s, p, who=None, square=(6, 154, 112), round_=(64, 306, 192)):
    """The agent as big as fits between two heights with what it wears: a party hat makes it smaller, never cut."""
    who = who or s.who
    top, floor, most = s.at(square, round_)
    side = min(most, int((floor - top) / (1.05 + above(who))))
    bot(s, who, s.cx - side // 2, floor - side, side, p)


def home(L, t=1.0, who=LODI, name="Lodi", n=0):
    s = Screen(L, who)
    s.status()
    hero(s, idle(t, n * 1.7))
    s.middle(name, 186, 354, 21, weight=700)
    s.middle("Segure e fale", 206, 382, 15, C["silver"])
    s.dots(4, n, s.at(222, 408))
    return s


def arriving(L, t=.62):
    """It opens: the agent comes together, dot by dot."""
    s = Screen(L)
    s.status()
    k = min(1, .15 + t * .75)
    hero(s, pose(formed=k) if k < 1 else idle(0))
    return s


def bars(s, y, t, h):
    """The person's voice, in the color of who listens."""
    n, b = 13, s.L.dot(3) * 2
    for i in range(n):
        k = abs(math.sin(t * 7 + i * 1.9) * math.sin(t * 3.1 + i * .7)) * math.cos((i - n // 2) / n * 2.4)
        tall = max(b, round(k * h / b) * b)
        s.rect(s.cx + round((i - n / 2) * b * 1.75), y - tall // 2, b, tall, hexed(s.light))


def listening(L, t=.45):
    s = Screen(L)
    s.status()
    p = pose(squash=math.sin(t * 2.4) * .3, lift=.02, shadow=True, look_y=-.01, turn_y=.12 * math.sin(t * 1.7), blink=t % 3.1 < .12)
    wide = look("teal", "wide", "headset")
    hero(s, p, wide)
    bars(s, s.at(184, 350), t, s.at(26, 44))
    s.middle("Solte para enviar", 222, 404, 15, C["silver"])
    return s


def thinking(L, t=.5):
    s = Screen(L)
    s.status()
    side = s.at(152, 290)
    sticker(s, LODI, "thinking", t, s.cx - side // 2 - s.at(4, 6), s.at(22, 48), side)
    b = L.dot(3) * 3
    for i in range(3):
        s.rect(s.cx - b // 2 + (i - 1) * 2 * b, s.at(182, 350), b, b, hexed(s.light if int(t * 4) % 3 == i else (62, 65, 72)))
    s.middle("Lendo #vendas", 209, 386, 15, C["silver"])
    s.middle("Toque para parar", 228, 412, 14, C["dim"])
    return s


def reply(L, t=.5, done=.45):
    s = Screen(L)
    p = speak(idle(t, .4), .5 * abs(math.sin(t * 9) * math.sin(t * 2.3)))
    p.expression = None
    text = ["O relatório está pronto.", "As vendas subiram 12%", "e o melhor dia foi", "sábado."]
    if L.round:
        ring(s, 40, [hexed(s.light) if i < 40 * done else C["raised"] for i in range(40)], 135, 270)
        bot(s, LODI, s.cx - 60, 70, 120, p)
        for i, x in enumerate(text):
            s.line(x, s.cx, 242 + i * 32, 19, weight=600)
        s.pixels(icons.SYSTEM["speaker"], s.cx - 9 * L.dot(2) // 2, 382, L.dot(2), hexed(s.light))
    else:
        bot(s, LODI, 16, 20, 64, p)
        s.line("Lodi", 98, 50, 19, weight=700, anchor="start")
        s.line("Respondendo", 98, 70, 14, hexed(s.light), anchor="start")
        for i, x in enumerate(text):
            s.line(x, 12, 118 + i * 24, 18, weight=600, anchor="start")
        s.pixels(icons.SYSTEM["speaker"], 12, 214, 2, hexed(s.light))
        segments(s, 40, 219, 188, 25, round(25 * done), hexed(s.light), h=8, gap=2)
    return s


def mood(L, t=1.0, kind="love", words="Obrigado!"):
    s = Screen(L)
    side = s.at(190, 340)
    sticker(s, LODI, kind, t, s.cx - side // 2, s.at(4, 44), side)
    s.middle(words, 220, 422, 18, weight=650)
    return s


def stopping(L, t=.2):
    """A touch while it thinks: wait, or stop it. An answer that comes meanwhile takes the screen."""
    s = Screen(L)
    p = idle(t, .4)
    p.expression = None
    bot(s, LODI, *s.at((80, 34, 80), (161, 74, 144)), p)
    s.middle("Parar Lodi?", 146, 274, 19, weight=700)
    y = s.at(168, 304)
    x, w = L.span(y, y + L.touch, 24) if L.round else (L.m, L.w - 2 * L.m)
    bw = (w - L.gap) // 2
    button(s, x, y, bw, "Esperar", "secondary")
    s.action_button(x + w - bw, y, bw, L.touch, "Parar")
    return s


def question(s, title, lines):
    """What it asks: the title, and what happens."""
    L = s.L
    if L.round:
        s.line(title, s.cx, 172, 21, weight=700)
        for i, x in enumerate(lines):
            s.line(x, s.cx, 208 + i * 26, 16, C["silver"])
    else:
        s.line(title, L.m, 90, 19, weight=700, anchor="start")
        for i, x in enumerate(lines):
            s.line(x, L.m, 114 + i * 20, 15, C["silver"], anchor="start")


def facing(t, seed=.4):
    p = idle(t, seed)
    p.expression, p.shadow, p.lift = None, False, 0
    return p


def approval(L, t=.4):
    s = Screen(L)
    s.header("Lodi", "Precisa de você", facing(t))
    question(s, "Enviar o relatório?", ["Vai para a equipe de", "vendas, hoje, às 9h."])
    s.buttons("Agora não", "Enviar")
    return s


def script(L, t=.4, end=0):
    s = Screen(L)
    s.header("Lodi", "Quer rodar na Mesa", facing(t))
    y, h = s.at(68, 134), s.at(94, 172)
    lines = [["set -euo pipefail", "cd ~/projeto/loja", "git fetch origin main", "git checkout release", "bun install", "bun run build", "bun run deploy"],
             ["bun run deploy", "echo 'Publicado'", "rm -f /tmp/loja.tgz"]][end]
    s.box(y, h, [(x, "paper") for x in lines[:s.at(4, 7)]], end, .4)
    s.buttons("Recusar", "Rodar" if end else "Leia tudo", bool(end))
    return s


def proposal(L, t=.4, end=0):
    """A new agent, in its own color, that the person sees before it exists."""
    s = Screen(L, VITAL)
    p = idle(t, 2.2)
    p.shadow, p.lift = False, 0
    if L.round:
        bot(s, VITAL, s.cx - 48, 62, 96, p)
        s.line("Criar o Vital?", s.cx, 192, 20, weight=700)
        y, h = 204, 108
    else:
        bot(s, VITAL, 18, 28, 56, p)
        s.line("Criar o Vital?", 92, 48, 18, weight=700, anchor="start")
        s.line("Ideia do Lodi", 92, 70, 14, C["silver"], anchor="start")
        y, h = 92, 70
    lines = [[("Responde as dúvidas dos", "paper"), ("clientes e avisa quando", "paper"), ("alguém reclama.", "paper"), ("Vai usar:", "silver")],
             [("Vai usar:", "silver"), ("canal #vendas", "paper"), ("Gmail, só para ler", "paper")]][end]
    s.box(y, h, lines[:s.at(3, 4)], end, .5)
    s.buttons("Recusar", "Criar" if end else "Leia tudo", bool(end))
    return s


def in_app(L, t=.4):
    s = Screen(L)
    s.header("Lodi", "Precisa de você", facing(t))
    question(s, "Guardar uma chave?", ["Isso só dá para decidir", "no agentes.chat."])
    y, w = s.at(168, 318), s.at(L.w - 2 * L.m, 220)
    s.action_button(s.cx - w // 2, y, w, L.touch, "Entendi")
    return s


def asleep(L, t=1.0):
    """It cannot answer: why, and what to do."""
    s = Screen(L)
    s.status()
    bot(s, LODI, *s.at((78, 66, 84), (153, 134, 160)), sleeping(t))
    s.middle("Lodi está dormindo", 178, 336, 19, weight=700)
    s.middle("O computador dele desligou.", 200, 364, 14, C["silver"])
    s.middle("Ligue-o para conversar.", 219, 388, 14, C["silver"])
    return s


def agents(L, t=.8):
    s = Screen(L)
    title_bar(s, "AGENTES")
    people = [("Lodi", "Braço direito", LODI), ("Vital", "Pensando…", VITAL), ("Nina", "Te respondeu", NINA)]
    for i, (name, note, who) in enumerate(people):
        light = hexed(tones(who)[0])
        y, h = s.at(40 + i * 66, 98 + i * 92), s.at(62, 86)
        x, w = L.span(y, y + h, 8) if L.round else (L.m, L.w - 2 * L.m - 6)
        if L.round:
            x, w = max(x, 56), min(w, 354)
        s.notched(x, y, w, h, C["graphite"], 6)
        side = s.at(38, 52)
        p = idle(t, i * 1.3, i == 1)
        p.shadow, p.lift = False, 0
        bot(s, who, x + s.at(14, 20), y + (h - side) // 2 + s.at(5, 7), side, p)
        tx = x + s.at(66, 92)
        s.line(name, tx, y + h // 2 - L.px(3), 18, weight=700, anchor="start")
        s.line(note, tx, y + h // 2 + L.px(16), 14, light if i else C["silver"], anchor="start")
    scrollbar(s, 40, 194, 0, 3, 5)
    return s

def ask_two(L, t=.4):
    """Two short answers: both under the question. Holding the screen answers in the person's own words."""
    s = Screen(L)
    s.header("Lodi", "Pergunta", facing(t))
    question(s, "Marco a reunião?", ["Amanhã às 15h, com", "a equipe toda."])
    s.middle("Ou segure e fale", 157, 300, 14, C["silver"])
    s.answers("Não", "Sim")
    return s


def ask_many(L, t=.4):
    """Three or four answers, or long ones: the question first, whole, then the list."""
    s = Screen(L)
    s.header("Lodi", "Pergunta", facing(t))
    question(s, "Qual versão?", ["Achei quatro prontas", "para publicar."])
    s.middle("Ou segure e fale", 157, 300, 14, C["silver"])
    y, w = s.at(168, 318), s.at(L.w - 2 * L.m, 220)
    s.action_button(s.cx - w // 2, y, w, L.touch, "Ver 4 opções")
    return s


def options(L, t=.4, end=0, picked=None):
    """The answers, as tall as their words. A touch answers: its row takes the agent's color, with a mark."""
    s = Screen(L)
    rows = [["A 2.4, estável"], ["A 2.5, com o login", "novo"], ["A 3.0, ainda em teste"], ["Nenhuma", "por enquanto"]]
    gap, h = L.gap, s.at(61, 86)
    top = s.at(221 - 3 * h - 2 * gap if end else 40, 98)  # the end of the list: its last row whole, over the bar below
    for i, words in enumerate(rows[end:end + 3]):
        y = top + i * (h + gap)
        x, w = L.span(y, y + h, 8) if L.round else (L.m, L.w - 2 * L.m - 6)
        if L.round:
            x, w = max(x, 56), min(w, 354)
        mine = picked == i + end
        if mine:
            dithered(s, s.who, x, y, w, h, L.dot(3))
        else:
            s.notched(x, y, w, h, C["graphite"], 6)
        for j, line in enumerate(words):
            s.line(line, x + s.at(14, 24), y + h // 2 + L.px(6) + round((j - (len(words) - 1) / 2) * L.px(20)), 17, weight=650, anchor="start")
        if mine:
            d = L.dot(3)
            s.pixels(CHECK, x + w - s.at(14, 24) - 8 * d, y + (h - 6 * d) // 2, d)
    if not L.round:
        s.rect(0, 0, L.w, 38, C["black"])  # rows go under the title
    title_bar(s, "ESCOLHA")
    scrollbar(s, 40, 194, end, 3, 4)
    return s


def ask_open(L, t=.4):
    """No answers to pick from: the person says it."""
    s = Screen(L)
    s.header("Lodi", "Pergunta", facing(t))
    question(s, "Que nome dou a ele?", ["É o agente que vai", "cuidar das compras."])
    y, w = s.at(168, 318), s.at(L.w - 2 * L.m, 220)
    s.action_button(s.cx - w // 2, y, w, L.touch, "Segure e fale")
    return s


def ask_steps(L, t=.4):
    """Several questions in one card: one at a time, and all go together at the end."""
    s = Screen(L)
    s.header("Lodi", "Pergunta 2 de 3", facing(t))
    question(s, "Para quem?", ["Posso mandar só ao", "time ou à empresa."])
    s.middle("Ou segure e fale", 157, 300, 14, C["silver"])
    s.answers("Time", "Empresa")
    return s



F = functools.partial
def last(L, t=.4, end=0):
    """The last words between the person and the agent: theirs in yellow, as on the talk screen, and the answer, to read or hear again."""
    s = Screen(L)
    s.header("Lodi", "Hoje, 14:32", facing(t))
    asked = [("Como está o relatório", "yellow"), ("de vendas?", "yellow")]
    text = ["O relatório está pronto.", "As vendas subiram 12% e", "o melhor dia foi sábado,", "com 340 pedidos.", "Quer que eu mande para", "a equipe?"]
    n = s.at(4, 7)
    lines = asked + [(x, "paper") for x in text]
    s.box(s.at(68, 134), s.at(94, 172), (lines[-n:] if end else lines[:n]), end, n / len(lines))
    y = s.at(168, 318)
    x, w = L.span(y, y + L.touch, 4) if L.round else (L.m, L.w - 2 * L.m)
    s.action_button(x, y, w, L.touch, "Ouvir")
    return s


def last_none(L, t=.4):
    s = Screen(L)
    hero(s, idle(t))
    s.middle("Ainda sem conversa", 186, 354, 19, weight=700)
    s.middle("Segure e fale com o Lodi", 206, 382, 15, C["silver"])
    return s


def vote(L, t=.4):
    s = Screen(L)
    s.header("Lodi", "Votação da equipe", facing(t))
    question(s, "Onde almoçamos?", ["3 pessoas já votaram.", "Vale até as 11h30."])
    y, w = s.at(168, 318), s.at(L.w - 2 * L.m, 220)
    s.action_button(s.cx - w // 2, y, w, L.touch, "Votar")
    return s


def event(L, t=.4):
    """A date to say yes to: the day as on a wall calendar, and beside it what, when and with whom."""
    s = Screen(L)
    s.header("Lodi", "Quer marcar", facing(t))
    x, y, side = s.at(L.m, 84), s.at(74, 160), s.at(76, 116)
    s.notched(x, y, side, side, C["graphite"], 6)
    dithered(s, s.who, x, y, side, s.at(24, 34), L.dot(3))
    s.line("SEX", x + side // 2, y + s.at(17, 25), 14, weight=700)
    s.line("26", x + side // 2, y + s.at(60, 90), 30, weight=700)
    tx = x + side + s.at(12, 18)
    for i, (words, size, color) in enumerate([("Reunião de", 17, "paper"), ("vendas", 17, "paper"), ("15h às 16h", 15, "yellow"), ("Bia e Rui", 14, "silver")]):
        s.line(words, tx, y + s.at(14, 24) + i * s.at(20, 28), size, C[color], 700 if i < 2 else 500, "start")
    s.buttons("Agora não", "Marcar")
    return s


def mission(L, t=.4):
    """A choice that holds a mission: whose it is, in the note, and what each answer does."""
    s = Screen(L)
    s.header("Lodi", "Missão: Loja nova", facing(t))
    question(s, "Qual pagamento?", ["Pix sai hoje. Cartão", "leva mais dois dias."])
    s.middle("Ou segure e fale", 157, 300, 14, C["silver"])
    s.answers("Pix", "Cartão")
    return s


def mission_run(L, t=.4):
    s = Screen(L)
    s.header("Lodi", "Missão: Loja nova", facing(t))
    y, h = s.at(68, 134), s.at(94, 172)
    s.box(y, h, [("Quer rodar na Mesa:", "silver"), ("bun run test", "paper"), ("bun run deploy", "paper")], 0, 1)
    s.buttons("Recusar", "Rodar")
    return s


def crew(L, t=.4, end=0):
    """Several new agents at once: their faces, then what each one does."""
    s = Screen(L)
    side, step, y = s.at(48, 84), s.at(68, 112), s.at(6, 48)
    for i, who in enumerate((VITAL, NINA, RUI)):
        p = idle(t, i * 1.3)
        p.shadow, p.lift = False, 0
        bot(s, who, s.cx - side // 2 + (i - 1) * step, y + s.at(14, 22), side, p)
    s.middle("Criar 3 agentes?", 88, 184, 18, weight=700)
    y, h = s.at(96, 200), s.at(66, 108)
    lines = [["Vital: atendimento", "Nina: redes sociais", "Rui: estoque"], ["Rui: estoque", "Vão usar:", "Gmail, só para ler"]][end]
    s.box(y, h, [(x, "silver" if x.startswith("Vão") else "paper") for x in lines], end, .6)
    s.buttons("Recusar", "Criar" if end else "Leia tudo", bool(end))
    return s


def settings(L, t=.4):
    """What changes, line by line: how it is, and how it will be, in yellow."""
    s = Screen(L)
    s.header("Lodi", "Quer mudar", facing(t))
    y, h = s.at(68, 134), s.at(94, 172)
    s.box(y, h, [("Papel da Nina", "silver"), ("Era: Redes sociais", "paper"), ("Fica: Marketing", "yellow")], 0, 1)
    s.buttons("Manter", "Mudar")
    return s


SCREENS = [("25-agent", home), ("25a-arriving", arriving), ("25b-listening", listening), ("25c-thinking", thinking), ("25d-reply", reply),
           ("25e-stop", stopping), ("25f-sticker-love", F(mood, t=1.1)), ("25g-sticker-celebrate", F(mood, t=.22, kind="celebrate", words="Meta batida!")),
           ("25h-approval", approval), ("25i-script", script), ("25j-script-read", F(script, end=1)), ("25k-proposal", proposal),
           ("25l-proposal-read", F(proposal, end=1)), ("25m-in-app", in_app), ("25n-asleep", asleep), ("25o-agents", agents),
           ("26-ask", ask_two), ("26a-ask-many", ask_many), ("26b-options", options), ("26c-options-end", F(options, end=1)),
           ("26d-picked", F(options, picked=1)), ("26e-ask-open", ask_open), ("26f-ask-steps", ask_steps),
           ("27-last", last), ("27a-last-end", F(last, end=1)), ("27b-last-none", last_none),
           ("28-vote", vote), ("28a-event", event), ("28b-mission", mission), ("28c-mission-run", mission_run),
           ("28d-crew", crew), ("28e-crew-read", F(crew, end=1)), ("28f-settings", settings)]
# The film: each scene, how long it lasts and what moves in it.
FILM = [(arriving, 1.3), (home, 6), (F(home, who=VITAL, name="Vital", n=1), 3), (F(home, who=NINA, name="Nina", n=2), 3),
        (F(home, who=RUI, name="Rui", n=3), 3), (listening, 3), (thinking, 3), (lambda L, t: reply(L, t, min(1, t / 5)), 5), (stopping, 1.5),
        (approval, 3), (script, 2), (F(script, end=1), 2), (proposal, 2.5), (F(proposal, end=1), 2)] + \
       [(F(mood, kind=k, words=w), 2.6) for k, w in (("love", "Obrigado!"), ("celebrate", "Meta batida!"), ("wave", "Oi!"), ("dizzy", "Ufa…"), ("wow", "Uau!"), ("deal", "Fechado!"))] + [(asleep, 4)]
FPS = 25


def render(L, svg, path):
    """The screen as a PNG; of a round one, as seen on the glass: only the circle."""
    subprocess.run(["rsvg-convert", "-o", str(path)], input=svg.encode(), check=True)
    if L.round:
        subprocess.run(["magick", str(path), "(", "-size", f"{L.w}x{L.h}", "xc:black", "-fill", "white", "-draw",
                        f"circle {L.cx - .5},{L.cy - .5} {L.cx - .5},0", ")", "-alpha", "off", "-compose", "CopyOpacity", "-composite", f"PNG32:{path}"], check=True)


def frame(job):
    n, scene, t, folder = job
    for L in (REFERENCE, ROUND):
        render(L, FILM[scene][0](L, t).svg(), folder / f"{'round' if L.round else 'square'}-{n:04d}.png")


def film(out):
    folder = out / "film"
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir()
    jobs = [(scene, i / FPS) for scene, (_, seconds) in enumerate(FILM) for i in range(round(seconds * FPS))]
    with multiprocessing.Pool(max(2, multiprocessing.cpu_count() // 2)) as pool:
        pool.map(frame, [(n, scene, t, folder) for n, (scene, t) in enumerate(jobs)], chunksize=8)
    both = f"color=0x3A3D44:s=1080x560:r={FPS}[g];[0]scale=480:480:flags=neighbor[a];[1]scale=480:480:flags=lanczos[b];" \
           "[g][a]overlay=40:40:shortest=1[h];[h][b]overlay=560:40:shortest=1,format=yuv420p"
    subprocess.run(["ffmpeg", "-nostdin", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", str(folder / "square-%04d.png"), "-framerate", str(FPS),
                    "-i", str(folder / "round-%04d.png"), "-filter_complex", both, "-c:v", "libx264", "-crf", "16", "-movflags", "+faststart", str(out / "agents.mp4")], check=True)
    shutil.rmtree(folder)


def boards(out):
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    for shape, L, zoom in (("square", REFERENCE, 200), ("round", ROUND, 100)):
        tiles = []
        for name, draw in SCREENS:
            path = out / f"{shape}-{name}.png"
            render(L, draw(L).svg(), path)
            tiles.append(str(path))
        sheet = out / f"board-{shape}.png"
        subprocess.run(["magick", "montage", *tiles, "-tile", "4x", "-geometry", "+16+16", "-background", "#3A3D44", "-filter", "point", "-strip", str(sheet)], check=True)
        if zoom != 100:
            subprocess.run(["magick", str(sheet), "-filter", "point", "-resize", f"{zoom}%", str(sheet)], check=True)
        shutil.copy(sheet, OUT.parent / "preview" / f"chat-{shape}.png")


def main():
    out = OUT / "chat"
    boards(out)
    if "--film" in sys.argv:
        film(out)


if __name__ == "__main__":
    main()
