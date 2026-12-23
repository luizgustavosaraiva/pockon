#!/usr/bin/env python3
"""The agentes.chat plugin's screens, on both boards, from the same components as the rest. Run: python3 design/chat.py.
Output in design/out/chat/, and the two boards in design/preview/. They wait for the owner's yes: after it they join build.py's and round.py's lists."""
import shutil
import subprocess

import icons
from bots import bot
from build import C, OUT, W as SQUARE, button, page_dots, ring, scrollbar, segments, title_bar
from draw import Svg
from layout import REFERENCE, board

ROUND = board("waveshare/esp32-s3-touch-amoled-1.75c")
THUMB = ["...##....", "...##....", "..###....", "..#######", "#.#######", "#.#######", "#.######.", "#.######.", "#..####.."]
LODI, VITAL, NINA = ("teal", "headset"), ("violet", "crown"), ("rose", "antenna")


class Screen(Svg):
    """One drawing for the two shapes: `at` takes the height on the square screen and on the round one."""

    def __init__(self, L, title, back=True):
        super().__init__(L.w, L.h, layout=L)
        title_bar(self, title, back=back)
        self.p, self.cx = L.px, L.w // 2

    def at(self, square, round_):
        return self.p(round_) if self.L.round else square

    def line(self, text, y, size, color="paper", weight=500, x=None):
        """In the middle on a round screen; from the margin, or `x`, on a square one. `x=-1`: always in the middle."""
        middle = self.L.round or x == -1
        self.text(text, self.cx if middle else (x or self.L.m), y, self.L.font(size), C[color], weight, "middle" if middle else "start")

    def who(self, look, name, note, eyes="round"):
        """The small bot that is speaking, and what it wants."""
        if self.L.round:
            bot(self, self.cx, self.p(82), self.L.dot(2), look[0], eyes, look[1])
            self.line(note, self.p(143), 14, "silver")
        else:
            bot(self, 34, 50, 2, look[0], eyes, look[1])
            self.line(name, 64, 16, weight=650, x=64)
            self.line(note, 82, 14, "silver", x=64)

    def two(self, left, right, kind="primary", icon=False):
        y = self.at(167, 256)
        x, w = (self.L.span(y, y + self.L.touch, self.p(4)) if self.L.round else (self.L.m, SQUARE - 2 * self.L.m))
        bw = (w - self.L.gap) // 2
        button(self, x, y, bw, left, "secondary")
        button(self, x + w - bw, y, bw, right, kind)

    def one(self, label, kind="primary"):
        y = self.at(167, 256)
        w = self.p(170) if self.L.round else SQUARE - 2 * self.L.m
        button(self, self.cx - w // 2, y, w, label, kind)

    def box(self, y, h, lines, mono=False):
        """What has to be read whole, on a card that scrolls."""
        x, w = self.L.span(y, y + h, self.p(10)) if self.L.round else (self.L.m, SQUARE - 2 * self.L.m)
        self.notched(x, y, w, h, C["graphite"], 6)
        for i, (t, color) in enumerate(lines):
            self.text(t, x + self.p(12), y + self.p(20) + i * self.p(19), self.L.font(14), C[color], 500)
        return x + w

    def thumb_bar(self, right, y, h, part, size):
        """How much of the card was read: the bar inside it."""
        w = self.L.dot(3)
        x = right - self.p(9)
        self.rect(x, y + self.p(8), w, h - self.p(16), C["raised"])
        free = h - self.p(16)
        self.rect(x, y + self.p(8) + round(free * (1 - size) * part), w, round(free * size), C["yellow"])


def big(L, title, eyes, name, note, note_color="silver", look=LODI, dots=0, blocks=False):
    s = Screen(L, title)
    bot(s, s.cx, s.at(58, 100), 8 if L.round else 5, look[0], eyes, look[1])
    s.line(name, s.at(172, 240), 20, weight=650, x=-1)
    if blocks:
        b = L.dot(3) * 3
        for i in range(3):  # three blocks, one lit at a time
            s.rect(s.cx - b // 2 + (i - 1) * 2 * b, s.at(184, 254), b, b, C["yellow" if i == 1 else "raised"])
    for i, t in enumerate(note if isinstance(note, list) else [note]):
        s.line(t, s.at(214 if blocks else 196, 288 if blocks else 263) + i * s.p(19), 15, note_color, x=-1)
    if dots:
        page_dots(s, dots, 0, s.at(218, 284))
    return s


def home(L):
    return big(L, "AGENTES", "round", "Lodi", "Segure a tela e fale", dots=3)


def thinking(L):
    return big(L, "AGENTES", "wide", "Lodi", "Pensando…", blocks=True)


def reply(L):
    s = Screen(L, "LODI")
    text = ["O relatório está pronto.", "As vendas subiram 12% e", "o melhor dia foi sábado."]
    if L.round:
        ring(s, 40, [C["yellow"] if i < 18 else C["raised"] for i in range(40)], 135, 270)
        bot(s, s.cx, s.p(90), L.dot(3), "teal", "happy", "headset")
        for i, t in enumerate(text):
            s.line(t, s.p(176) + i * s.p(25), 17)
        s.pixels(icons.SYSTEM["speaker"], s.cx - 9 * L.dot(2) // 2, s.p(262), L.dot(2), C["yellow"])
    else:
        bot(s, SQUARE // 2, 48, 3, "teal", "happy", "headset")
        for i, t in enumerate(text):
            s.line(t, 128 + i * 24, 17)
        s.pixels(icons.SYSTEM["speaker"], 12, 206, 2, C["yellow"])
        segments(s, 40, 211, 188, 25, 11, C["yellow"], h=8, gap=2)
    return s


def react(L):
    """After the answer, for as long as it stays: a thumb teaches the agent. Neither has to be touched."""
    s = Screen(L, "LODI")
    bot(s, s.cx, s.at(58, 88), L.dot(3), "teal", "round", "headset")
    s.line("Ajudou?", s.at(142, 172), 19, weight=650, x=-1)
    s.line("O Lodi aprende com isso.", s.at(158, 196), 14, "silver", x=-1) if L.round else None
    y, side = s.at(167, 222), L.dot(3) * 9
    x, w = L.span(y, y + L.touch, s.p(30)) if L.round else (L.m, SQUARE - 2 * L.m)
    bw = (w - L.gap) // 2
    for i, rows in enumerate((THUMB[::-1], THUMB)):
        bx = x + i * (w - bw)
        s.notched(bx, y, bw, L.touch, C["graphite"], 6)
        s.pixels(rows, bx + (bw - side) // 2, y + (L.touch - side) // 2, L.dot(3), C["yellow"] if i else C["paper"])
    return s


def approval(L):
    s = Screen(L, "APROVAR?", back=False)
    s.who(LODI, "Lodi", "Precisa de você" if not L.round else "Lodi precisa de você")
    s.line("Enviar o relatório?", s.at(114, 175), 19, weight=650)
    for i, t in enumerate(["Vai para a equipe de vendas,", "hoje, às 9h."]):
        s.line(t, s.at(136, 200) + i * s.p(20), 15, "silver")
    s.two("Negar", "Aprovar")
    return s


def script(L, end):
    s = Screen(L, "APROVAR?", back=False)
    s.line("Lodi quer rodar na Mesa", s.at(52, 88), 15, weight=650)
    y, h = s.at(62, 102), s.p(97 if not L.round else 136)
    lines = [["set -euo pipefail", "cd ~/projeto/loja", "git fetch origin main", "git checkout release", "bun install", "bun run build", "bun run deploy"],
             ["bun run deploy", "echo 'Publicado'", "rm -f /tmp/loja.tgz"]][end]
    right = s.box(y, h, [(t, "paper") for t in lines[:4 if not L.round else 6]])
    s.thumb_bar(right, y, h, end, .4)
    s.two("Negar", "Aprovar" if end else "Leia tudo", "primary" if end else "disabled")
    return s


def in_app(L):
    s = Screen(L, "DECIDA NO APP")
    s.who(LODI, "Lodi", "Precisa de você" if not L.round else "Lodi precisa de você")
    s.line("Guardar a chave da API", s.at(114, 175), 18, weight=650)
    for i, t in enumerate(["Este pedido não cabe aqui.", "Abra o agentes.chat."]):
        s.line(t, s.at(136, 200) + i * s.p(20), 14 if not L.round else 15, "silver")
    s.one("OK")
    return s


def proposal(L, end):
    s = Screen(L, "CRIAR AGENTE?", back=False)
    if L.round:
        bot(s, s.cx, s.p(84), L.dot(2), "violet", "happy", "crown")
        s.line("Vital · Atendimento", s.p(145), 16, weight=650)
        y, h = s.p(155), s.p(92)
    else:
        bot(s, 34, 50, 2, "violet", "happy", "crown")
        s.line("Vital · Atendimento", 60, 16, weight=650, x=64)
        s.line("Ideia do Lodi", 79, 14, "silver", x=64)
        y, h = 91, 68
    lines = [[("Responde as dúvidas dos", "paper"), ("clientes e avisa quando", "paper"), ("alguém reclama.", "paper"), ("Vai receber:", "silver"), ("canal #vendas", "paper")],
             [("Vai receber:", "silver"), ("canal #vendas", "paper"), ("Gmail, só para ler", "paper")]][end]
    right = s.box(y, h, lines[:3 if not L.round else 4])
    s.thumb_bar(right, y, h, end, .5)
    s.two("Recusar", "Criar" if end else "Leia tudo", "primary" if end else "disabled")
    return s


def ended(L):
    s = Screen(L, "LODI")
    bot(s, s.cx, s.at(58, 88), L.dot(3), "teal", "sleepy", "headset")
    s.line("Parou sem responder", s.at(134, 172), 18, weight=650, x=-1)
    s.line("O computador dele desligou.", s.at(156, 198), 14, "silver", x=-1)
    s.one("OK", "secondary")
    return s


def agents(L):
    s = Screen(L, "AGENTES")
    people = [("Lodi", "Braço direito", LODI), ("Vital", "Atendimento", VITAL), ("Nina", "Finanças", NINA)]
    for i, (name, role, look) in enumerate(people):
        y, h = s.at(40, 80) + i * s.p(66 if not L.round else 68), s.p(62)
        x, w = L.span(y, y + h, s.p(8)) if L.round else (L.m, SQUARE - 2 * L.m - 4)
        s.notched(x, y, w, h, C["graphite"], 6)
        bot(s, x + s.p(34), y + s.p(19), L.dot(2), look[0], "round", look[1])
        s.text(name, x + s.p(66), y + s.p(27), L.font(17), C["paper"], 650)
        s.text(role, x + s.p(66), y + s.p(47), L.font(14), C["silver"], 500)
        if not i:
            s.pixels(icons.SYSTEM["check"], x + w - s.p(32), y + s.p(22), L.dot(2), C["yellow"])
    scrollbar(s, 40, 194, 0, 3, 5)
    return s


SCREENS = [("25-bot", "O agente", home), ("25a-bots", "Escolher", agents), ("25b-thinking", "Pensando", thinking),
           ("25c-reply", "Respondendo", reply), ("25d-react", "Ajudou?", react), ("25e-approval", "Aprovar", approval),
           ("25f-script", "Pedido longo", lambda L: script(L, 0)), ("25g-script-read", "Lido até o fim", lambda L: script(L, 1)),
           ("25h-in-app", "Só no app", in_app), ("25i-proposal", "Agente proposto", lambda L: proposal(L, 0)),
           ("25j-proposal-read", "Lido até o fim", lambda L: proposal(L, 1)), ("25k-ended", "Parou", ended)]


def main():
    out = OUT / "chat"
    out.mkdir(parents=True, exist_ok=True)
    for shape, L, zoom in (("square", REFERENCE, 200), ("round", ROUND, 100)):
        tiles = []
        for name, _, draw in SCREENS:
            svg, png = out / f"{shape}-{name}.svg", out / f"{shape}-{name}.png"
            svg.write_text(draw(L).svg())
            subprocess.run(["rsvg-convert", str(svg), "-o", str(png)], check=True)
            if L.round:  # as seen on the glass: only the circle
                subprocess.run(["magick", str(png), "(", "-size", f"{L.w}x{L.h}", "xc:black", "-fill", "white", "-draw",
                                f"circle {L.cx - .5},{L.cy - .5} {L.cx - .5},0", ")", "-alpha", "off", "-compose", "CopyOpacity",
                                "-composite", str(png)], check=True)
            tiles.append(str(png))
        subprocess.run(["magick", "montage", *tiles, "-tile", "4x", "-geometry", "+16+16", "-background", "#3A3D44", "-filter", "point", str(out / f"board-{shape}.png")], check=True)
        if zoom != 100:
            subprocess.run(["magick", str(out / f"board-{shape}.png"), "-filter", "point", "-resize", f"{zoom}%", str(out / f"board-{shape}.png")], check=True)
        shutil.copy(out / f"board-{shape}.png", OUT.parent / "preview" / f"chat-{shape}.png")


if __name__ == "__main__":
    main()
