#!/usr/bin/env python3
"""Approved 2026-12-21 (decision #45): the lock screen, the endless apps of the round screen, moving with the buttons only, and
holding the screen to talk. Run: python3 design/navigation.py (writes design/preview/navigation.png)."""
import pathlib, subprocess, tempfile

import build, icons
import round as rnd  # design/round.py
from draw import Svg
from tokens import COLOR as C

L, D, F, p = rnd.L, rnd.D, rnd.F, rnd.p


def lock_square():
    s = Svg(240, 240)
    s.pixels(icons.SYSTEM["lock"], 12, 10, 2, C["dim"])
    s.pixels(icons.SYSTEM["battery-full"], 208, 10, 2)
    build.big_time(s, "09:41", 66, 7)
    s.text("Sáb, 20 de dezembro", 120, 142, 16, C["silver"], 500, "middle")
    s.pixels(icons.SYSTEM["bell"], 74, 162, 2, C["yellow"])
    s.text("2 avisos", 100, 177, 15, C["paper"], 600)
    s.text("Arraste para cima", 120, 218, 14, C["dim"], 500, "middle")
    s.grip = True
    return s


def lock_round():
    s = rnd.screen()
    s.pixels(icons.SYSTEM["lock"], L.cx - 9 * D(2) // 2, p(34), D(2), C["dim"])
    rnd.big_time(s, "09:41", p(96), 13)
    rnd.mid(s, "Sáb, 20 de dezembro", p(200), 17, C["silver"])
    s.pixels(icons.SYSTEM["bell"], L.cx - p(48), p(224), D(2), C["yellow"])
    s.text("2 avisos", L.cx - p(48) + 9 * D(2) + p(8), p(239), F(16), C["paper"], 600)
    rnd.mid(s, "Arraste para cima", p(318), 14, C["dim"])
    s.grip = True
    return s


def buttons_square():
    """The one in focus has a yellow border; the buttons on the side say what each does."""
    s = Svg(240, 240)
    build.status_bar(s)
    tiles = [("pomodoro", "Pomodoro"), ("stopwatch", "Cronômetro"), ("timer", "Timer"), ("settings", "Ajustes")]
    for i, (name, label) in enumerate(tiles):
        x, y = 12 + i % 2 * 111, 30 + i // 2 * 98
        if i == 1:
            s.notched(x - 3, y - 3, 111, 98, C["yellow"], 6)
        s.notched(x, y, 105, 92, C["graphite"], 6)
        s.pixels(icons.APPS[name], x + 28, y + 10, 3)
        s.text(label, x + 52, y + 82, 14, C["paper"], 600, "middle")
    return s


def talk_round():
    s = rnd.screen()
    rnd.title_bar(s, "ASSISTENTE")
    logo, d = icons.LOGO, 11
    s.pixels(logo, L.cx - len(logo[0]) * d // 2, p(96), d)
    rnd.mid(s, "Segure a tela e fale", p(222), 20, C["paper"], 650)
    rnd.mid(s, "Solte para enviar. Deslize", p(250), 15, C["silver"])
    rnd.mid(s, "para fora para cancelar.", p(270), 15, C["silver"])
    return s


SHEET = [("1 bloqueio", lock_square), ("2 bloqueio", lock_round), ("3 apps infinitos", rnd.scr_apps),
         ("4 infinitos, arrastando", lambda: rnd.scr_apps(-62, 46)), ("5 só com botões", buttons_square), ("6 segurar para falar", talk_round)]


def main():
    out = pathlib.Path(__file__).parent / "preview" / "navigation.png"
    with tempfile.TemporaryDirectory() as t:
        tiles = []
        for i, (name, fn) in enumerate(SHEET):
            s = fn()
            svg, png = pathlib.Path(t, f"{i}.svg"), pathlib.Path(t, f"{i}.png")
            svg.write_text(s.svg())
            subprocess.run(["rsvg-convert", "-w", "480", "-h", "480", str(svg), "-o", str(png)], check=True)
            if s.w > 240:
                subprocess.run(["magick", str(png), "(", "-size", "480x480", "xc:black", "-fill", "white", "-draw",
                                "circle 240,240 240,0", ")", "-alpha", "off", "-compose", "CopyOpacity", "-composite",
                                str(png)], check=True)
            tiles += ["-label", name, str(png)]
        subprocess.run(["magick", "montage", "-font", "DejaVu-Sans", "-fill", "white", "-pointsize", "22", *tiles, "-tile", "3x",
                        "-geometry", "+20+14", "-background", C["raised"], str(out)], check=True)
    print(out)


if __name__ == "__main__":
    main()
