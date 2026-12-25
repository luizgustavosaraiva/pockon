#!/usr/bin/env python3
"""Recording with minutes, a function of the core: 29 to 29h approved by the owner on 2026-12-25; 29i waits.

The red mark says that it records, on every screen, for everybody in the room to see. Leaving the screen does not stop
it; stopping asks first, as a recording can't be made again. Run: python3 design/recorder.py. Output in
design/out/recorder/."""
import subprocess

import icons
from build import C, OUT, bars, big_time, button, card, scrollbar, status_bar, title_bar
from draw import Svg
from round import L as ROUND, screen as round_screen

CASSETTE = ["................", "################", "#..............#", "#.yyyyyyyyyyyy.#", "#.yyyyyyyyyyyy.#",
            "#..............#", "#..###....###..#", "#.#...####...#.#", "#.#.r.#..#.r.#.#", "#.#...####...#.#",
            "#..###....###..#", "#..............#", "#...########...#", "#..#........#..#", "################",
            "................"]
MARK = [".rrr.", "rrrrr", "rrrrr", "rrrrr", ".rrr."]
HOLLOW = [".rrr.", "r...r", "r...r", "r...r", ".rrr."]
VOICE = [9, 18, 30, 21, 39, 27, 45, 33, 18, 36, 24, 42, 30, 15, 27, 39, 21, 12, 6]


class Page:
    """One screen on either board: `at(square, round)` picks a height for each."""

    def __init__(self, round_):
        self.s = round_screen() if round_ else Svg(240, 240)
        self.L, self.round = self.s.L, round_

    def at(self, square, round_):
        return self.L.px(round_) if self.round else square

    def mid(self, text, y, size, color=C["silver"], weight=500):
        self.s.text(text, self.L.cx, y, self.L.font(size), color, weight, "middle")

    def art(self, rows, y, dot, color=None):
        self.s.pixels(rows, self.L.cx - len(rows[0]) * dot // 2, y, dot, color)

    def pair(self, left, right, kinds=("secondary", "primary")):
        L, y = self.L, self.at(167, 250)
        x, w = L.span(y, y + L.touch, L.px(4) if self.round else 0)
        half = (w - L.gap) // 2
        button(self.s, x, y, half, left, kinds[0])
        button(self.s, x + w - half, y, half, right, kinds[1])

    def one(self, label, kind="primary"):
        L, y = self.L, self.at(167, 250)
        w = L.px(160) if self.round else L.w - 2 * L.m
        button(self.s, L.cx - w // 2, y, w, label, kind)

    def title(self, text, mark=None, back=False):
        """The title, with the red mark before it while it records."""
        title_bar(self.s, text, back=back)
        if mark:
            import pixfont
            d = self.L.dot(3)
            half = pixfont.width(text, self.L.dot(2)) // 2
            y = self.L.px(50) if self.round else 13
            self.s.pixels(mark, self.L.cx - half - 5 * d - self.L.px(8), y - (5 * d - 7 * self.L.dot(2)) // 2, d)


def start(r):
    g = Page(r)
    g.title("GRAVAR", back=True)
    g.art(CASSETTE, g.at(42, 78), g.L.dot(4))
    g.mid("Grave uma conversa", g.at(128, 172), 18, C["paper"], 650)
    g.mid("A ata chega aqui e no painel.", g.at(150, 196), 14)
    g.one("Começar")
    return g.s


def recording(r, state="live"):
    g = Page(r)
    paused = state == "paused"
    g.title("PAUSADO" if paused else "GRAVANDO", HOLLOW if paused else MARK)
    big_time(g.s, "12:34", g.at(46, 86), g.at(6, 6) if not r else g.L.dot(6), C["silver"] if paused else None)
    bars(g.s, g.at(117, 172), [2] * len(VOICE) if paused else VOICE, C["raised"] if paused else C["orange"])
    if state == "offline":
        g.mid("Sem internet, cabem 28 min", g.at(155, 224), 14, C["orange"])
    else:
        g.mid("Nada é gravado agora" if paused else "Você pode sair desta tela", g.at(155, 224), 14, C["dim"])
    g.pair("Parar", "Continuar" if paused else "Pausar")
    return g.s


def stop(r):
    g = Page(r)
    g.title("GRAVANDO", MARK)
    g.mid("Terminar a gravação?", g.at(84, 130), 19, C["paper"], 650)
    g.mid("São 12 minutos.", g.at(112, 160), 16)
    g.mid("A ata é feita em seguida.", g.at(134, 182), 16)
    g.pair("Voltar", "Terminar")
    return g.s


def writing(r):
    g = Page(r)
    g.title("GRAVAR", back=True)
    g.art(CASSETTE, g.at(42, 78), g.L.dot(4))
    g.mid("Fazendo a ata", g.at(132, 176), 19, C["paper"], 650)
    g.mid("Leva alguns minutos.", g.at(158, 204), 16)
    g.mid("Um aviso chega quando", g.at(184, 230), 16)
    g.mid("ela estiver pronta.", g.at(204, 250), 16)
    return g.s


MINUTES = [("Reunião de vendas", "paper", 650), ("Hoje, 14h05 · 12 min", "dim", 500), None,
           ("Decisões", "yellow", 650), ("Lançar a loja nova na", "paper", 500), ("sexta, só com Pix.", "paper", 500), None,
           ("Tarefas", "yellow", 650), ("Bia: revisar os preços", "paper", 500), ("Rui: avisar a equipe", "paper", 500)]


def minutes(r, first=0):
    g = Page(r)
    L, s = g.L, g.s
    g.title("ATA", back=True)
    y, h = g.at(40, 78), g.at(121, 164)
    x, w = L.span(y, y + h, L.px(6) if r else 0)
    card(s, x, y, w, h)
    line, shown = L.px(19), 0
    ty = y + L.px(20)
    for item in MINUTES[first:]:
        step = line if item else line // 2
        if ty > y + h - L.px(5):
            break
        if item:
            s.text(item[0], x + L.px(10), ty, L.font(15 if item[2] == 650 else 14), C[item[1]], item[2])
        ty, shown = ty + step, shown + 1
    scrollbar_x = x + w - L.px(6)
    part = shown / len(MINUTES)
    s.rect(scrollbar_x, y + L.px(6), L.px(3), h - L.px(12), C["raised"])
    s.rect(scrollbar_x, y + L.px(6) + round((h - L.px(12)) * first / len(MINUTES)), L.px(3), round((h - L.px(12)) * part), C["silver"])
    g.one("Ouvir")
    return s


def keep(r):
    """Once the minutes were read: the sound goes away unless the person wants it."""
    g = Page(r)
    g.title("ATA", back=True)
    g.mid("Guardar o áudio?", g.at(78, 120), 19, C["paper"], 650)
    g.mid("O texto fica guardado.", g.at(108, 150), 15)
    g.mid("Sem resposta, o áudio", g.at(128, 172), 15)
    g.mid("é apagado em 7 dias.", g.at(147, 192), 15)
    g.pair("Só o texto", "Guardar")
    return g.s


def home(r):
    """Another screen while it records: the red mark and the time, a tap away."""
    g = Page(r)
    L, s = g.L, g.s
    if r:
        side = 9 * L.dot(2)
        x = L.cx - (3 * side + 2 * L.px(10)) // 2
        for i, name in enumerate(("bluetooth", "wifi", "battery-full")):
            s.pixels(icons.SYSTEM[name], x + i * (side + L.px(10)), L.px(34), L.dot(2))
    else:
        status_bar(s, "14:17")
    big_time(s, "14:17", g.at(52, 84), 13 if r else 7)
    g.mid("Sex, 26 de dezembro", g.at(126, 188), 17 if r else 16)
    y, h = g.at(150, 214), g.at(62, 66)
    x, w = L.span(y, y + h, L.px(22) if r else 0)
    card(s, x, y, w, h)
    s.pixels(MARK, x + L.px(18), y + (h - 5 * L.dot(6)) // 2, L.dot(6))
    s.text("Gravando", x + L.px(66), y + g.at(26, 28), L.font(15), C["silver"], 500)
    s.text("12:34", x + L.px(66), y + g.at(48, 51), L.font(18), C["paper"], 650)
    return s


def failed(r):
    g = Page(r)
    g.title("GRAVAR", back=True)
    g.art(icons.SYSTEM["warning"], g.at(42, 84), g.L.dot(4))
    g.mid("A ata não saiu", g.at(100, 146), 19, C["paper"], 650)
    g.mid("A conta de voz está sem", g.at(126, 172), 15)
    g.mid("crédito. O áudio está salvo.", g.at(146, 192), 15)
    g.one("Tentar de novo")
    return g.s


SCREENS = [("29-start", start), ("29a-recording", recording), ("29b-offline", lambda r: recording(r, "offline")),
           ("29c-paused", lambda r: recording(r, "paused")), ("29d-stop", stop), ("29e-writing", writing),
           ("29f-minutes", minutes), ("29f-minutes-2", lambda r: minutes(r, 3)), ("29g-home", home), ("29h-failed", failed), ("29i-keep", keep)]


def main():
    out = OUT / "recorder"
    out.mkdir(parents=True, exist_ok=True)
    for board in ("square", "round"):
        tiles = []
        for name, fn in SCREENS:
            svg, png = out / f"{name}-{board}.svg", out / f"{name}-{board}.png"
            svg.write_text(fn(board == "round").svg())
            subprocess.run(["rsvg-convert", str(svg), "-o", str(png)], check=True)
            if board == "round":
                L = ROUND
                subprocess.run(["magick", str(png), "(", "-size", f"{L.w}x{L.h}", "xc:black", "-fill", "white", "-draw",
                                f"circle {L.cx - .5},{L.cy - .5} {L.cx - .5},0", ")", "-alpha", "off", "-compose",
                                "CopyOpacity", "-composite", str(png)], check=True)
            else:
                subprocess.run(["magick", str(png), "-filter", "point", "-resize", "200%", str(png)], check=True)
            tiles.append(str(png))
        subprocess.run(["magick", "montage", *tiles, "-tile", "4x", "-geometry", "+16+16", "-background", "#3A3D44",
                        str(out / f"recorder-{board}.png")], check=True)
        print(out / f"recorder-{board}.png")


if __name__ == "__main__":
    main()
