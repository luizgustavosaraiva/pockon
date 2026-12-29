#!/usr/bin/env python3
"""The T3 Code plugin's screens, on both boards. Run: python3 design/t3code.py. Output in design/out/t3code/, and the two boards
in design/preview/. Approved by the owner on 2026-12-28. The look follows T3 Code's dark theme: black, its blue for what is done with a
tap, and the color of each state as in its list of threads. Its logo is a trademark that
packages by others may not use: the plugin has an icon of its own."""
import math
import shutil
import subprocess

from build import C, OUT
from chat import render
from layout import REFERENCE
from orca import DIM, G, P, R, ROUND, S, Screen

BLUE, APPROVE, ASK, WORK, PLAN, DONE, BAD = "#3E70F4", "#FCD34D", "#A5B4FC", "#7DD3FC", "#C4B5FD", "#6EE7B7", "#FCA5A5"


class T3(Screen):
    def button(self, x, y, w, label, main=False):
        self.notched(x, y, w, self.L.touch, BLUE if main else G, 6)
        self.line(label, x + w // 2, y + self.L.touch // 2 + self.L.px(7), 18, P, 650)

    def head(self, color, state, title):
        """The state in its color, then the thread, as on T3 Code's list."""
        L = self.L
        if L.round:
            self.dot(self.cx - round(L.font(14) * len(state) * .27) - L.px(12), 48, color)
            self.line(state, self.cx + L.px(5), 58, 14, color, 650)
            return self.line(title, self.cx, 92, 17, P, 700)
        self.dot(L.m, 12, color)
        self.line(state, L.m + 16, 21, 14, color, 650, "start")
        self.line(title, L.m, 42, 17, P, 700, "start")

    def panel(self, lines, y, h, size=16, step=22, weight=500, first=None):
        x, w = self.area(y, h)
        self.notched(x, y, w, h, G, 6)
        y += first or self.L.px(26)
        for i, t in enumerate(lines):
            text, color = t if isinstance(t, tuple) else (t, P)
            self.line(text, x + self.L.px(14), y + i * self.L.px(step), size, color, weight, "start")


def row(s, y, title, note, color, h):
    L = s.L
    x, w = s.area(y, h)
    s.notched(x, y, w, h, G, 6)
    s.line(title, x + L.px(14), y + h // 2 - L.px(4), 16, P, 650, "start")
    s.dot(x + L.px(14), y + h // 2 + L.px(6), color)
    s.line(note, x + L.px(30), y + h // 2 + L.px(15), 14, color, 600, "start")


def rows(s, y, items):
    h = s.L.touch
    for i, r in enumerate(items):
        row(s, y + i * (h + s.L.px(6)), *r, h)


def threads(L):
    s = T3(L)
    s.status()
    s.middle("loja-web", 46, 100, 17, P, 700)
    rows(s, s.at(56, 118), (("Login com Google", "Aprovação pendente", APPROVE), ("Corrigir os testes", "Trabalhando, 4 min", WORK), ("Tela de preços", "Plano pronto", PLAN)))
    return s


def approve(L):
    s = T3(L)
    s.head(APPROVE, "Aprovação pendente", "Login com Google")
    s.panel((("Rodar comando", S), "npm install", "google-auth-library"), s.at(54, 112), s.at(88, 150), 17, 24, 600)
    s.middle("Toque para ver tudo", 160, 293, 14, DIM)
    s.buttons("Recusar", "Aprovar")
    return s


def file(L):
    """T3 Code asks before changing a file, but does not tell what changes in it: the screen says so."""
    s = T3(L)
    s.head(APPROVE, "Aprovação pendente", "Login com Google")
    s.panel((("Mudar arquivo", S), "src/login.ts", ("Toque: mais opções", S)), s.at(54, 112), s.at(88, 150), 17, 24, 600)
    s.middle("O T3 Code não diz o conteúdo", 160, 293, 14, S)
    s.buttons("Recusar", "Aprovar")
    return s


def choices(L):
    """After the whole text, or a tap on it: what else can be answered."""
    s = T3(L)
    s.head(APPROVE, "Aprovação pendente", "npm install")
    h, y = L.touch, s.at(48, 110)
    for i, (t, main) in enumerate((("Aprovar", True), ("Sempre nesta sessão", False), ("Recusar", False))):
        x, w = s.area(y + i * (h + L.px(3)), h)
        s.button(x, y + i * (h + L.px(3)), w, t, main)
    return s


def question(L):
    s = T3(L)
    s.head(ASK, "Pergunta 1 de 2", "Qual moeda primeiro?")
    h, y = L.touch, s.at(54, 116)
    for i, (t, note) in enumerate((("Real", "Só o Brasil no começo"), ("Dólar", "Já abre para fora"))):
        x, w = s.area(y + i * (h + L.px(6)), h)
        s.notched(x, y + i * (h + L.px(6)), w, h, G, 6)
        s.line(t, x + L.px(16), y + i * (h + L.px(6)) + h // 2 - L.px(4), 17, P, 650, "start")
        s.line(note, x + L.px(16), y + i * (h + L.px(6)) + h // 2 + L.px(15), 14, S, 500, "start")
    s.middle("Ou segure e fale", 210, 350, 15, DIM)
    return s


def several(L):
    """More than one may be chosen: a tap marks, and the button sends."""
    s = T3(L)
    s.head(ASK, "Escolha uma ou mais", "Quais navegadores?")
    h, y = s.at(50, 86), s.at(54, 112)
    for i, (t, on) in enumerate((("Chrome", True), ("Safari", False))):
        x, w = s.area(y + i * (h + L.px(5)), h)
        s.notched(x, y + i * (h + L.px(5)), w, h, G, 6)
        side = L.px(18)
        s.rect(x + L.px(14), y + i * (h + L.px(5)) + (h - side) // 2, side, side, BLUE if on else R)
        s.line(t, x + L.px(44), y + i * (h + L.px(5)) + h // 2 + L.px(6), 17, P, 650, "start")
    s.buttons("Enviar", main=True)
    return s


def plan(L):
    s = T3(L)
    s.head(PLAN, "Plano pronto", "Tela de preços")
    s.panel(("1. Criar a tabela", "2. Ligar ao Stripe", "3. Testar a compra"), s.at(54, 112), s.at(88, 150), 16, 23, 550)
    s.middle("Toque para ler tudo", 160, 293, 14, DIM)
    s.buttons("Mudar", "Fazer")
    return s


def work(L):
    s = T3(L)
    s.head(WORK, "Trabalhando, 4 min", "Corrigir os testes")
    s.panel(("Achei a causa: o teste", "usa a data de hoje.", "", ("Rodando npm test", WORK)), s.at(54, 112), s.at(104, 186), 16, 22)
    s.buttons("Parar", "Falar")
    return s


def done(L):
    s = T3(L)
    s.head(DONE, "Concluído, 12 min", "Corrigir os testes")
    y, h = s.at(54, 112), s.at(104, 186)
    s.panel(("Os 48 testes passam.", "Falta você revisar.", "", ("3 arquivos", S)), y, h, 16, 22)
    x, w = s.area(y, h)
    s.line("+48", x + w - L.px(56), y + L.px(92), 16, DONE, 700, "end")
    s.line("−12", x + w - L.px(16), y + L.px(92), 16, BAD, 700, "end")
    s.buttons("Fechar", "Falar")
    return s


def many(L):
    s = T3(L)
    s.status()
    s.middle("3 esperam você", 56, 100, 21, P, 700)
    rows(s, s.at(72, 122), (("Login com Google", "Aprovação pendente", APPROVE), ("Tela de preços", "Pergunta", ASK)))
    s.middle("Mais 1", 222, 354, 15, S)
    return s


def new(L):
    s = T3(L)
    s.status()
    s.middle("Nova thread", 56, 100, 21, P, 700)
    rows(s, s.at(72, 122), (("loja-web", "Claude", S), ("app-mobile", "Codex", S)))
    s.middle("Toque em um e fale", 226, 358, 15, S)
    return s


def listen(L):
    s = T3(L)
    s.status()
    s.middle("Corrigir os testes", 66, 128, 17, P, 700)
    d, y = L.dot(3) * 2, s.at(126, 236)
    for i in range(17):
        tall = max(d, round(abs(math.sin(i * 1.9 + .8)) * math.cos((i - 8) / 17 * 2.6) * L.px(72) / d) * d)
        s.rect(s.cx + round((i - 8.5) * d * 1.75), y - tall // 2, d, tall, BLUE)
    s.middle("Ouvindo", 196, 350, 18, P, 650)
    s.middle("Solte para enviar", 217, 380, 15, S)
    return s


def failed(L):
    s = T3(L)
    s.head(BAD, "Falhou", "Corrigir os testes")
    s.panel(("O limite do seu plano", "do Claude acabou.", ("Volta às 15:00", S)), s.at(54, 112), s.at(104, 186), 16, 24, 500, L.px(34))
    s.buttons("Fechar", "Tentar")
    return s


def away(L):
    s = T3(L)
    s.status()
    s.middle("O T3 Code", 96, 176, 21, P, 700)
    s.middle("não responde", 119, 216, 21, P, 700)
    s.middle("Ligue o computador e", 150, 268, 16, S)
    s.middle("deixe o T3 Code aberto.", 170, 296, 16, S)
    s.middle("Tento de novo sozinho", 210, 352, 14, DIM)
    return s


SCREENS = [("1-threads", threads), ("2-approve", approve), ("2b-file", file), ("3-choices", choices), ("4-question", question), ("5-several", several), ("6-plan", plan),
           ("7-work", work), ("8-done", done), ("9-many", many), ("10-new", new), ("11-listen", listen), ("12-failed", failed), ("13-away", away)]


def main():
    out = OUT / "t3code"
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
        shutil.copy(sheet, OUT.parent / "preview" / f"t3code-{shape}.png")


if __name__ == "__main__":
    main()
