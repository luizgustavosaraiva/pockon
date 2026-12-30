#!/usr/bin/env python3
"""Builds the Pockon Design System V1 sheets and reference screens for the 240 x 240 screen.

Everything is drawn from design/tokens.py, design/icons.py and design/pixfont.py, the same sources the firmware will
use, so a screen here is the screen on the gadget. Run: python3 design/build.py (needs rsvg-convert and ImageMagick).
Output in design/out/: each screen at its real size and at 2x (each pixel doubled, no smoothing), and the sheets."""
import json, math, pathlib, shutil, subprocess

import icons, pixfont
from draw import Svg
from tokens import COLOR as C, MARGIN, GAP

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = pathlib.Path(__file__).resolve().parent / "out"
PREVIEW = pathlib.Path(__file__).resolve().parent / "preview"
W = 240


# ---------------------------------------------------------------- components (each draws onto an Svg)

# Each reads the screen's layout (s.L: design/layout.py), so the same component fits every board. `x` and `w` default to
# the width free at that height (on a round screen, inside the circle).

def status_bar(s, time="09:41", wifi="wifi", bt="bluetooth", battery="battery-full"):
    L = s.L
    s.ptext(time, L.m, L.px(6), L.dot(2))
    side = 9 * L.dot(2)
    x = L.w - L.m - side
    for name in (battery, wifi, bt):
        if name:
            s.pixels(icons.SYSTEM[name], x, L.px(3), L.dot(2))
            x -= side + L.px(4)


def back_mark(s, y):
    """Back on a round screen: centered by its ink, not by its grid."""
    L, rows = s.L, icons.SYSTEM["back"]
    cols = [c for r in rows for c, ch in enumerate(r) if ch != "."]
    ink = (min(cols) + max(cols) + 1) * L.dot(2) // 2
    s.pixels(rows, L.cx - ink, y, L.dot(2))


def title_bar(s, title, back=True, right=None):
    """Inner screens: back on the left (a 40 px wide target down the first 40 px), the title in pixel type. On a round
    screen the corners are gone: back sits in the middle at the top, the title under it."""
    L = s.L
    s.grip = title != "APROVAR?"
    if L.round:
        if back:
            back_mark(s, L.px(20))
        s.ptext(title, L.cx, L.px(50), L.dot(2), C["paper"], "middle")
        return
    if back:
        s.pixels(icons.SYSTEM["back"], L.px(6), L.px(7), L.dot(3))
    s.ptext(title, L.w // 2, L.px(13), L.dot(2), C["paper"], "middle")
    if right:
        s.pixels(icons.SYSTEM[right], L.w - L.px(6) - 9 * L.dot(3), L.px(7), L.dot(3))


def button(s, x, y, w, label, kind="primary", h=None, icon=None):
    L = s.L
    h = h or L.touch
    bg, fg = {"primary": (C["yellow"], C["lead"]), "secondary": (C["graphite"], C["paper"]),
              "danger": (C["red"], C["paper"]), "disabled": (C["graphite"], C["dim"])}[kind]
    s.notched(x, y, w, h, bg, 6)
    if icon and not label:
        side = 9 * L.dot(3)
        s.pixels(icons.SYSTEM[icon], x + (w - side) // 2, y + (h - side) // 2, L.dot(3), fg)
        return
    size = L.font(19 if kind == "danger" else 18)
    s.text(label, x + w // 2, y + h // 2 + L.px(7), size, fg, 650, "middle")


def toggle(s, x, y, on):
    """44 x 24, inside a row that is the real touch target."""
    p = s.L.px
    s.notched(x, y, p(44), p(24), C["yellow"] if on else C["raised"], 3)
    s.rect(x + p(24 if on else 4), y + p(4), p(16), p(16), C["lead"] if on else C["dim"])


def row(s, y, label, icon=None, value=None, chevron=True, on=None, h=None, value_color=None, x=None, w=None):
    L, p = s.L, s.L.px
    h = h or p(62)
    if x is None:
        x, w = L.span(y, y + h)
    s.notched(x, y, w, h, C["graphite"], 6)
    right = x + w - p(12)
    x += p(12)
    if icon:
        s.pixels(icons.SYSTEM[icon], x, y + (h - 9 * L.dot(3)) // 2, L.dot(3))
        x += 9 * L.dot(3) + p(12)
    s.text(label, x, y + h // 2 + p(6), L.font(17), C["paper"], 600)
    if on is not None:
        toggle(s, right - p(44), y + (h - p(24)) // 2, on)
        return
    if chevron:
        s.pixels(icons.SYSTEM["next"], right - 9 * L.dot(2), y + (h - 9 * L.dot(2)) // 2, L.dot(2), C["dim"])
        right -= 9 * L.dot(2) + p(6)
    if value:
        s.text(value, right, y + h // 2 + p(6), L.font(15), value_color or C["silver"], 500, "end")


def scrollbar(s, y, h, first, visible, total):
    """A 3 px bar in the right margin: the track is the list's height, the thumb shows which part is on screen. On a
    round screen it follows the edge: a short arc on the right."""
    L = s.L
    if L.round:
        n = 10
        shown = max(3, round(n * visible / total))
        start = round((n - shown) * first / max(1, total - visible))
        ring(s, n, [C["silver"] if start <= i < start + shown else C["raised"] for i in range(n)], -24, 48,
             block=L.dot(3) + 2, edge=L.px(4))
        return
    x = L.w - L.px(6)
    s.rect(x, y, 3, h, C["raised"])
    th = max(12, h * visible // total)
    ty = y + (h - th) * first // max(1, total - visible)
    s.rect(x, ty, 3, th, C["silver"])


def qr_modules(data):
    """The QR code's modules from qrencode (error correction M), as rows of '#' and ' '."""
    out = subprocess.run(["qrencode", "-t", "ASCII", "-m", "0", "-l", "M", "-o", "-", data], check=True,
                         capture_output=True, text=True).stdout.splitlines()
    return [r[::2] for r in out if r]


def qr(s, rows, x, y, module):
    """Draws QR modules as whole blocks of `module` px, on paper with a 2-module quiet zone. Returns the side."""
    n, q = len(rows), 2 * module
    s.rect(x, y, n * module + 2 * q, n * module + 2 * q, C["paper"])
    for r, line in enumerate(rows):
        for c, ch in enumerate(line):
            if ch == "#":
                s.rect(x + q + c * module, y + q + r * module, module, module, C["lead"])
    return n * module + 2 * q


def page_dots(s, n, active, y=None):
    L = s.L
    y = L.px(228) if y is None else y
    d = L.px(6)
    x = L.w // 2 - (n * d + (n - 1) * d) // 2
    for i in range(n):
        s.rect(x + i * 2 * d, y, d, d, C["paper"] if i == active else C["raised"])


def segments(s, x, y, w, count, filled, color=None, h=12, gap=3):
    seg = (w - gap * (count - 1)) / count
    for i in range(count):
        sx = round(x + i * (seg + gap))
        ex = round(x + i * (seg + gap) + seg)
        s.rect(sx, y, ex - sx, h, (color or C["yellow"]) if i < filled else C["raised"])


def ring(s, n, colors, start, sweep, block=None, edge=None):
    """Segments for a round screen: `n` square blocks along the edge, `edge` px from it, from the angle `start` (0 at
    the right, clockwise, degrees) over `sweep`. Blocks stay upright, on whole pixels, as pixel art."""
    L = s.L
    block, edge = block or L.dot(3) * 3, L.px(6) if edge is None else edge
    r = L.r - edge - block / 2
    for i in range(n):
        a = math.radians(start + sweep * (i / (n - 1) if sweep < 360 else i / n))
        s.rect(round(L.cx + r * math.cos(a) - block / 2), round(L.cy + r * math.sin(a) - block / 2), block, block,
               colors[i])


def app_tile(s, x, y, w, h, name, label, badge=None):
    """The icon over its name; a tile much wider than tall puts them side by side."""
    L, p = s.L, s.L.px
    s.notched(x, y, w, h, C["graphite"], 6)
    rows, dot = (icons.LOGO, L.dot(4)) if name == "assistant" else (icons.APPS[name], L.dot(3))
    iw, ih = len(rows[0]) * dot, len(rows) * dot
    if w > h * 1.5:
        s.pixels(rows, x + p(12) + (16 * L.dot(3) - iw) // 2, y + (h - ih) // 2, dot)
        s.text(label, x + p(20) + 16 * L.dot(3), y + h // 2 + p(5), L.font(15), C["paper"], 600)
    else:
        s.pixels(rows, x + (w - iw) // 2, y + p(8 if name == "assistant" else 10), dot)
        s.text(label, x + w // 2, y + h - p(10), L.font(14), C["paper"], 600, "middle")
    if badge:
        d = L.dot(2)
        bw = pixfont.width(badge, d) + p(8)
        s.notched(x + w - bw - p(6), y + p(6), bw, p(22), C["orange"], 3)
        s.ptext(badge, x + w - bw // 2 - p(6), y + p(6) + (p(22) - 7 * d) // 2, d, C["lead"], "middle")


def big_time(s, text, y, dot=6, color=None, small=None):
    w = pixfont.width(text, dot) + (pixfont.width(small, dot // 2) + dot if small else 0)
    x = (s.L.w - w) // 2
    x += s.ptext(text, x, y, dot, color) + dot
    if small:
        s.ptext(small, x, y + 4 * dot, dot // 2, C["silver"])


def card(s, x, y, w, h, color=None):
    s.notched(x, y, w, h, color or C["graphite"], 6)


def toast(s, text, icon="check", y=None):
    L, p = s.L, s.L.px
    y, h = L.px(176) if y is None else y, p(52)
    x, w = L.span(y, y + h)
    card(s, x, y, w, h, C["raised"])
    s.pixels(icons.SYSTEM[icon], x + p(12), y + (h - 9 * L.dot(3)) // 2, L.dot(3), C["yellow"])
    s.text(text, x + p(24) + 9 * L.dot(3), y + p(32), L.font(16), C["paper"], 600)


# ---------------------------------------------------------------- screens

def scr_face(date="Sáb, 20 de dezembro", focus="Foco"):
    s = Svg(W, W)
    status_bar(s)
    big_time(s, "09:41", 52, 7)
    s.text(date, W // 2, 126, 16, C["silver"], 500, "middle")
    card(s, MARGIN, 150, W - 2 * MARGIN, 62)
    s.pixels(icons.APPS["pomodoro"], MARGIN + 10, 157, 3)
    s.text(focus, MARGIN + 70, 176, 15, C["silver"], 500)
    s.ptext("18:20", MARGIN + 70, 186, 2, C["orange"])
    s.pixels(icons.SYSTEM["pause"], W - MARGIN - 39, 167, 3)
    page_dots(s, 2, 0)
    return s


APPS = [("assistant", "Assistente"), ("notices", "Avisos"), ("pomodoro", "Pomodoro"), ("stopwatch", "Cronômetro"),
        ("timer", "Timer"), ("alarm", "Alarme"), ("reminders", "Meu dia"), ("settings", "Ajustes")]
APP_STYLES = ("Infinito", "Grade", "Lista")


def app_art(name):
    return icons.LOGO if name == "assistant" else icons.APPS[name]


def scr_apps_grid():
    """Two columns that scroll down, as long as there are apps: no pages to count."""
    s = Svg(W, W)
    title_bar(s, "APPS")
    tw, th = (W - 2 * MARGIN - GAP) // 2, 92
    for i, (name, label) in enumerate(APPS[:4]):
        app_tile(s, MARGIN + i % 2 * (tw + GAP), 40 + i // 2 * (th + 6), tw, th, name, label)
    scrollbar(s, 40, 194, 0, 2, 4)
    return s


def scr_apps_list():
    s = Svg(W, W)
    title_bar(s, "APPS")
    for i, (name, label) in enumerate(APPS[:3]):
        y, art, dot = 40 + i * 66, app_art(name), 4 if name == "assistant" else 3
        s.notched(MARGIN, y, W - 2 * MARGIN, 62, C["graphite"], 6)
        s.pixels(art, MARGIN + 34 - len(art[0]) * dot // 2, y + (62 - len(art) * dot) // 2, dot)
        s.text(label, MARGIN + 68, y + 37, 17, C["paper"], 600)
    scrollbar(s, 40, 194, 0, 3, 8)
    return s


def honeycomb(s, cx, cy, step, reach, near, dots, dx=0, dy=0):
    """The apps go on in every direction and come back around, the one in the middle the largest. `dots`: the size of a
    pixel in the middle, beside it and toward the edge."""
    for r in range(-3, 4):
        for q in range(-3, 4):
            x, y = cx + dx + q * step + (r % 2) * step / 2, cy + dy + r * step * .95
            far = math.hypot(x - cx, y - cy)
            if far > reach:
                continue
            name = APPS[(q - (r - r % 2) // 2 + 3 * r) % 8][0]  # an app never has itself beside it, and all 8 are near
            dot, art = dots[0] if far < step * .45 else dots[1] if far < near else dots[2], app_art(name)
            if name == "assistant":
                dot += 1
            s.parts.append(f'<g opacity="{1 if far < near else .55}">')
            s.pixels(art, round(x - len(art[0]) * dot / 2), round(y - len(art) * dot / 2), dot)
            s.parts.append("</g>")


def scr_apps_endless():
    s = Svg(W, W)
    honeycomb(s, W / 2, W / 2 - 8, 80, 170, 100, (3, 3, 2))
    s.text("Assistente", W // 2, 159, 14, C["paper"], 650, "middle")
    s.grip = True
    return s


def scr_app_style():
    s = Svg(W, W)
    title_bar(s, "ESTILO DOS APPS")
    for i, label in enumerate(APP_STYLES):
        row(s, 40 + i * 66, label, "check" if i == 1 else None, chevron=False)
    return s


def scr_network():
    """A saved network: the person may connect to it now, or forget it. In use, only forgetting is left."""
    s = Svg(W, W)
    title_bar(s, "REDE")
    s.text("Hotspot", MARGIN, 72, 19, C["paper"], 650)
    s.text("Salva", MARGIN, 100, 15, C["silver"], 500)
    button(s, MARGIN, 171, 102, "Esquecer", "danger")
    button(s, W - MARGIN - 102, 171, 102, "Conectar", "primary")
    return s


def scr_settings():
    s = Svg(W, W)
    title_bar(s, "AJUSTES")
    row(s, 40, "Wi-Fi", "wifi", "Casa")
    row(s, 106, "Bluetooth", "bluetooth", on=True)
    row(s, 172, "Brilho", "brightness", "70%")
    scrollbar(s, 40, 194, 0, 3, 7)  # 3 of 7 rows on screen
    return s


def scr_settings_2():
    s = Svg(W, W)
    title_bar(s, "AJUSTES")
    row(s, 40, "Volume", "speaker", "60%")
    row(s, 106, "Idioma", "language", "PT-BR")
    row(s, 172, "Apps", "apps", "Grade")
    scrollbar(s, 40, 194, 3, 3, 7)
    return s


def scr_settings_en():
    s = Svg(W, W)
    title_bar(s, "SETTINGS")
    row(s, 40, "Wi-Fi", "wifi", "Home")
    row(s, 106, "Language", "language", "EN")
    row(s, 172, "Screen off", "sleep", "30 s")
    return s


LANGUAGES = ["Português", "English"]


def language_row(i, chosen):
    """One row per language, each in its own words; the check marks the one in use."""
    return dict(label=LANGUAGES[i], icon="check" if i == chosen else None, chevron=False)


def scr_language():
    s = Svg(W, W)
    title_bar(s, "IDIOMA")
    for i in range(2):
        row(s, 56 + i * 68, **language_row(i, 0))
    return s


def scr_first_start():
    """A gadget out of the box asks the language before anything else: the title is in every one, none is chosen."""
    s = Svg(W, W)
    s.pixels(icons.SYSTEM["language"], W // 2 - 18, 10, 4, C["yellow"])
    s.ptext("IDIOMA", W // 2, 56, 2, C["paper"], "middle")
    s.ptext("LANGUAGE", W // 2, 76, 2, C["silver"], "middle")
    for i in range(2):
        row(s, 104 + i * 68, **language_row(i, None))
    return s


def scr_wifi():
    s = Svg(W, W)
    title_bar(s, "WI-FI")
    row(s, 40, "Wi-Fi", None, on=True)
    row(s, 106, "Casa", "wifi", "Conectado", chevron=False, value_color=C["yellow"])
    row(s, 172, "Escritório", "wifi-searching", None)
    return s


def scr_brightness():
    s = Svg(W, W)
    title_bar(s, "BRILHO")
    s.pixels(icons.SYSTEM["brightness"], W // 2 - 27, 50, 6, C["yellow"])
    s.ptext("70%", W // 2, 108, 4, C["paper"], "middle")
    segments(s, MARGIN, 150, W - 2 * MARGIN, 10, 7)
    button(s, MARGIN, 171, 102, None, "secondary", icon="minus")
    button(s, W - MARGIN - 102, 171, 102, None, "secondary", icon="plus")
    return s


def scr_volume():
    s = Svg(W, W)
    title_bar(s, "VOLUME")
    s.pixels(icons.SYSTEM["speaker"], W // 2 - 27, 50, 6, C["paper"])
    s.ptext("60%", W // 2, 108, 4, C["paper"], "middle")
    segments(s, MARGIN, 150, W - 2 * MARGIN, 10, 6)
    button(s, MARGIN, 171, 102, None, "secondary", icon="minus")
    button(s, W - MARGIN - 102, 171, 102, None, "secondary", icon="plus")
    return s


def scr_wifi_setup():
    s = Svg(W, W)
    title_bar(s, "CONECTAR")
    # The gadget opens its own network; the QR joins the phone to it, and the phone then opens the setup page.
    rows = qr_modules("WIFI:T:WPA;S:Pockon-4F2A;P:k7m2p9qx;;")
    module = 4
    side = (len(rows) + 4) * module
    qr(s, rows, (W - side) // 2, 42, module)
    s.text("Aponte a câmera do celular", W // 2, 42 + side + 22, 15, C["paper"], 600, "middle")
    s.text("Rede Pockon-4F2A", W // 2, 42 + side + 42, 14, C["silver"], 500, "middle")
    return s


def scr_stopwatch():
    s = Svg(W, W)
    title_bar(s, "CRONÔMETRO")
    big_time(s, "02:14", 62, 6, small="37")
    s.text("Volta 3 · 00:41,20", W // 2, 138, 15, C["silver"], 500, "middle")
    button(s, MARGIN, 167, 102, "Volta", "secondary")
    button(s, W - MARGIN - 102, 167, 102, "Pausar", "primary")
    return s


def scr_timer():
    s = Svg(W, W)
    title_bar(s, "TIMER")
    big_time(s, "05:00", 62, 6)
    s.text("minutos", W // 2, 136, 15, C["silver"], 500, "middle")
    button(s, MARGIN, 167, 61, None, "secondary", icon="minus")
    button(s, MARGIN + 61 + 6, 167, W - 2 * MARGIN - 2 * 67, "Iniciar", "primary")
    button(s, W - MARGIN - 61, 167, 61, None, "secondary", icon="plus")
    return s


def scr_pomodoro():
    s = Svg(W, W)
    title_bar(s, "POMODORO")
    s.ptext("FOCO · 2 DE 4", W // 2, 46, 2, C["orange"], "middle")
    big_time(s, "18:20", 70, 6)
    segments(s, MARGIN, 128, W - 2 * MARGIN, 25, 7, C["orange"], h=12, gap=2)
    button(s, MARGIN, 167, 61, None, "secondary", icon="stop")
    button(s, MARGIN + 67, 167, W - 2 * MARGIN - 134, "Pausar", "primary")
    button(s, W - MARGIN - 61, 167, 61, None, "secondary", icon="skip")
    return s


def scr_notice():
    s = Svg(W, W)
    title_bar(s, "AVISO", right="close")
    s.pixels(icons.SYSTEM["bell"], MARGIN, 50, 2, C["orange"])
    s.text("Claude Code", MARGIN + 26, 64, 14, C["silver"], 500)
    s.text("Testes terminaram", MARGIN, 96, 19, C["paper"], 650)
    s.text("142 passaram, nenhum falhou,", MARGIN, 122, 15, C["silver"], 500)
    s.text("em 2 min 10 s.", MARGIN, 142, 15, C["silver"], 500)
    button(s, MARGIN, 167, W - 2 * MARGIN, "OK", "primary")
    return s


def scr_approval():
    s = Svg(W, W)
    title_bar(s, "APROVAR?", back=False)
    s.pixels(icons.SYSTEM["lock"], MARGIN, 50, 2, C["yellow"])
    s.text("Claude Code", MARGIN + 26, 64, 14, C["silver"], 500)
    s.text("Rodar npm publish?", MARGIN, 96, 19, C["paper"], 650)
    s.text("Publica a versão 1.4.0 do", MARGIN, 122, 15, C["silver"], 500)
    s.text("pacote no registro.", MARGIN, 142, 15, C["silver"], 500)
    button(s, MARGIN, 167, 102, "Negar", "secondary")
    button(s, W - MARGIN - 102, 167, 102, "Aprovar", "primary")
    return s


# ---- talking to the Assistant (docs/voice.md): hold, speak, let go; it hears, thinks and answers in text and voice

HEARD = "Que horas é a reunião de amanhã?"
REPLY = ["A reunião com a equipe é", "amanhã às dez da manhã.", "Quer que eu avise quinze", "minutos antes, para você",
         "chegar com calma?"]
LEVELS = [6, 12, 21, 30, 18, 27, 36, 24, 15, 30, 21, 12, 6]


def bars(s, y, heights, color):
    """How loud it is, now and a moment ago: blocks about the middle line `y`."""
    L = s.L
    b = L.dot(3) * 2
    step = b * 3 // 2
    x = L.cx - (len(heights) * step - b // 2) // 2
    for i, h in enumerate(heights):
        h = max(b, L.px(h))
        s.rect(x + i * step, y - h // 2, b, h, color)


def scr_talk():
    s = Svg(W, W)
    title_bar(s, "ASSISTENTE")
    s.pixels(icons.LOGO, W // 2 - 32, 46, 8)
    s.text("Segure a tela e fale", W // 2, 164, 19, C["paper"], 650, "middle")
    s.text("Solte para enviar. Deslize", W // 2, 192, 15, C["silver"], 500, "middle")
    s.text("para fora para cancelar.", W // 2, 212, 15, C["silver"], 500, "middle")
    return s


def scr_listening(cancel=False):
    s = Svg(W, W)
    title_bar(s, "ASSISTENTE", back=False)
    s.pixels(icons.SYSTEM["trash" if cancel else "mic"], W // 2 - 27, 48, 6, C["red" if cancel else "yellow"])
    bars(s, 134, LEVELS, C["raised" if cancel else "orange"])
    s.text("Solte para cancelar" if cancel else "Ouvindo…", W // 2, 184, 18, C["paper"], 650, "middle")
    s.text("Volte o dedo para continuar" if cancel else "Solte para enviar", W // 2, 208, 14, C["dim"], 500, "middle")
    return s


def scr_talk_cancel():
    return scr_listening(True)


def scr_thinking():
    s = Svg(W, W)
    title_bar(s, "ASSISTENTE")
    s.text("Que horas é a reunião", W // 2, 78, 17, C["silver"], 500, "middle")
    s.text("de amanhã?", W // 2, 101, 17, C["silver"], 500, "middle")
    for i in range(3):  # three blocks, one lit at a time
        s.rect(W // 2 - 30 + i * 24, 142, 12, 12, C["yellow" if i == 1 else "raised"])
    s.text("Pensando…", W // 2, 196, 18, C["paper"], 650, "middle")
    return s


def scr_reply():
    s = Svg(W, W)
    title_bar(s, "ASSISTENTE")
    s.text("Que horas é a reunião de am…", MARGIN, 56, 14, C["dim"], 500)
    for i, line in enumerate(REPLY):
        s.text(line, MARGIN, 82 + i * 23, 17, C["paper"], 500)
    s.pixels(icons.SYSTEM["speaker"], MARGIN, 210, 2, C["yellow"])
    segments(s, MARGIN + 28, 215, W - 2 * MARGIN - 28, 25, 11, C["yellow"], h=8, gap=2)
    return s


def scr_talk_failed():
    s = Svg(W, W)
    title_bar(s, "ASSISTENTE")
    s.pixels(icons.SYSTEM["warning"], W // 2 - 18, 48, 4)
    s.text("Não deu certo", W // 2, 116, 19, C["paper"], 650, "middle")
    for i, line in enumerate(["Gemini recusou a chave.", "Troque em IA, no painel."]):
        s.text(line, W // 2, 144 + i * 20, 15, C["silver"], 500, "middle")
    s.text("Segure para tentar de novo", W // 2, 216, 14, C["dim"], 500, "middle")
    return s


def scr_talk_setup():
    s = Svg(W, W)
    title_bar(s, "ASSISTENTE")
    s.pixels(icons.SYSTEM["mic-off"], W // 2 - 27, 48, 6, C["silver"])
    s.text("Falta ligar a IA", W // 2, 136, 19, C["paper"], 650, "middle")
    for i, line in enumerate(["No painel, abra IA e coloque", "uma conta de modelo", "e uma de voz."]):
        s.text(line, W // 2, 164 + i * 20, 15, C["silver"], 500, "middle")
    return s


# ---- the brain at work (docs/brain.md): a long work on Home, on the Assistant and on its own screen; its result

WORK = "Comparar voos"


def work_card(s, y, title=WORK, label="Trabalhando"):
    card(s, MARGIN, y, W - 2 * MARGIN, 62)
    s.pixels(icons.LOGO, MARGIN + 14, y + 6, 5)
    s.text(label, MARGIN + 70, y + 26, 15, C["silver"], 500)
    s.text(title, MARGIN + 70, y + 47, 16, C["paper"], 600)


def scr_work_home():
    s = Svg(W, W)
    status_bar(s)
    big_time(s, "09:41", 52, 7)
    s.text("Sáb, 20 de dezembro", W // 2, 126, 16, C["silver"], 500, "middle")
    work_card(s, 150)
    page_dots(s, 2, 0)
    return s


def scr_work_talk():
    s = Svg(W, W)
    title_bar(s, "ASSISTENTE")
    s.pixels(icons.LOGO, W // 2 - 24, 46, 6)
    s.text("Segure a tela e fale", W // 2, 136, 19, C["paper"], 650, "middle")
    work_card(s, 156)
    return s


def scr_work(several=False):
    s = Svg(W, W)
    title_bar(s, "TRABALHANDO", right=None)
    for i in range(3):  # three blocks, one lit at a time
        s.rect(W // 2 - 30 + i * 24, 52, 12, 12, C["yellow" if i == 1 else "raised"])
    s.text(WORK, W // 2, 96, 19, C["paper"], 650, "middle")
    s.text("Recife a Lisboa em março", W // 2, 122, 15, C["silver"], 500, "middle")
    if several:
        s.text("1 de 2", W // 2, 150, 14, C["dim"], 500, "middle")
        button(s, MARGIN, 167, 102, "Parar", "secondary")
        button(s, W - MARGIN - 102, 167, 102, "Próximo", "primary")
    else:
        button(s, MARGIN, 167, W - 2 * MARGIN, "Parar", "secondary")
    return s


def scr_work_result():
    s = Svg(W, W)
    title_bar(s, "AVISO", right="close")
    s.pixels(icons.SYSTEM["bell"], MARGIN, 50, 2, C["orange"])
    s.text("Pockon", MARGIN + 26, 64, 14, C["silver"], 500)
    s.text(WORK, MARGIN, 96, 19, C["paper"], 650)
    s.text("O melhor é o de terça, direto,", MARGIN, 122, 15, C["silver"], 500)
    s.text("por R$ 3.120.", MARGIN, 142, 15, C["silver"], 500)
    button(s, MARGIN, 167, 102, "OK", "secondary")
    button(s, W - MARGIN - 102, 167, 102, "Ouvir", "primary")
    return s


# ---- plugins (docs/plugins.md): what is installed, each one's switch, and the screen of the sample one

DICE = (ROOT / "plugins/dice/icon.txt").read_text().split()
NIVEL = (ROOT / "plugins/level/icon.txt").read_text().split()
HUNG = ["Travou e foi desligado.", "Ligue de novo ou instale", "outra versão."]


def scr_plugins():
    s = Svg(W, W)
    title_bar(s, "PLUGINS")
    row(s, 40, "Dado", "plugin", "Ligado")
    row(s, 106, "Clima", "plugin", "Desligado")
    row(s, 172, "Ônibus", "plugin", "Falhou", value_color=C["orange"])
    return s


def scr_plugins_none():
    s = Svg(W, W)
    title_bar(s, "PLUGINS")
    s.pixels(icons.SYSTEM["plugin"], W // 2 - 27, 52, 6, C["yellow"])
    s.text("Nenhum plugin", W // 2, 132, 18, C["paper"], 650, "middle")
    for i, line in enumerate(["Um plugin dá novas funções", "ao Pockon. Instale um pelo", "painel."]):
        s.text(line, W // 2, 158 + i * 20, 15, C["silver"], 500, "middle")
    return s


def plugin_head(s, name, version, lines, color=C["silver"]):
    title_bar(s, "PLUGIN")
    s.pixels(DICE, MARGIN, 48, 3)
    s.text(name, MARGIN + 60, 68, 19, C["paper"], 650)
    s.text(version, MARGIN + 60, 90, 15, C["silver"], 500)
    for i, line in enumerate(lines):
        s.text(line, MARGIN, 118 + i * 20, 15, color, 500)


def scr_plugin():
    """A list, so what a plugin can do has room to grow: its state, what it may use, its place on Home."""
    s = Svg(W, W)
    title_bar(s, "PLUGIN")
    s.pixels(DICE, MARGIN, 46, 3)
    s.text("Dado", MARGIN + 60, 66, 19, C["paper"], 650)
    s.text("1.0.0 · 8 KB", MARGIN + 60, 87, 15, C["silver"], 500)
    row(s, 104, "Ligado", "power", on=True)
    row(s, 170, "Tela inicial", "home", on=False)
    scrollbar(s, 40, 200, 0, 3, 6)
    return s


def scr_plugin_2():
    """The same list, scrolled to its end."""
    s = Svg(W, W)
    row(s, 38, "Permissões", "shield", "2")
    title_bar(s, "PLUGIN")
    row(s, 104, "Ajustes dele", "settings")
    row(s, 170, "Remover", "trash", chevron=False)
    scrollbar(s, 40, 200, 3, 3, 6)
    return s


def scr_plugin_failed():
    s = Svg(W, W)
    plugin_head(s, "Dado", "1.0.0 · 8 KB", HUNG, C["orange"])
    row(s, 172, "Desligado", "power", on=False)
    scrollbar(s, 40, 200, 0, 3, 6)
    return s


# What a plugin asks for before it runs. Each line: the icon and words of a permission (gadget/include/pockon/permissions.h).
def can(s, x, y, icon, words, dot):
    s.pixels(icons.SYSTEM[icon], x, y - 7 * dot, dot, C["yellow"])
    s.text(words, x + 9 * dot + s.L.px(10), y, s.L.font(16), C["paper"], 500)


def scr_permissions():
    s = Svg(W, W)
    title_bar(s, "PERMITIR?", back=False)
    s.pixels(NIVEL, MARGIN, 38, 2)
    s.text("Nível", MARGIN + 42, 53, 18, C["paper"], 650)
    s.text("Revisado pelo Pockon", MARGIN + 42, 70, 14, C["silver"], 500)
    can(s, MARGIN + 4, 102, "motion", "Sentir o movimento", 2)
    can(s, MARGIN + 4, 128, "bell", "Mostrar avisos", 2)
    can(s, MARGIN + 4, 154, "home", "Ser a tela inicial", 2)
    button(s, MARGIN, 167, 102, "Recusar", "secondary")
    button(s, W - MARGIN - 102, 167, 102, "Permitir", "primary")
    return s


def scr_permissions_unsigned():
    s = Svg(W, W)
    title_bar(s, "PERMITIR?", back=False)
    s.pixels(NIVEL, MARGIN, 38, 2)
    s.text("Nível", MARGIN + 42, 53, 18, C["paper"], 650)
    s.text("de Maria", MARGIN + 42, 70, 14, C["silver"], 500)
    for i, line in enumerate(["Não revisado pelo Pockon.", "Permita se confia no autor."]):
        s.text(line, MARGIN, 98 + i * 20, 15, C["silver"], 500)
    can(s, MARGIN + 4, 141, "motion", "Sentir o movimento", 2)
    button(s, MARGIN, 167, 102, "Recusar", "secondary")
    button(s, W - MARGIN - 102, 167, 102, "Permitir", "primary")
    return s


# Settings > Memory: what is in use, as the AI limits: a name, a number, a bar, and what is free.
MEMORY = [("Plugins", 12, "Livre: 6,1 MB de 6,9 MB", "yellow"), ("Memória dos apps", 21, "Livre: 6,3 MB de 8 MB", "yellow"),
          ("Memória do sistema", 74, "Livre: 88 KB de 342 KB", "orange")]


def scr_memory():
    s = Svg(W, W)
    title_bar(s, "MEMÓRIA")
    for i, (name, used, note, color) in enumerate(MEMORY):
        limit_row(s, 42 + 62 * i, name, used, note, C[color], (14, "silver"))
    return s


def scr_plugin_remove():
    s = Svg(W, W)
    title_bar(s, "REMOVER?", back=False)
    s.pixels(icons.SYSTEM["trash"], W // 2 - 27, 44, 6, C["red"])
    s.text("Dado", W // 2, 124, 18, C["paper"], 650, "middle")
    s.text("O que ele guardou também sai.", W // 2, 148, 15, C["silver"], 500, "middle")
    button(s, MARGIN, 167, 102, "Cancelar", "secondary")
    button(s, W - MARGIN - 102, 167, 102, "Remover", "danger")
    return s


PIPS = {5: [(0, 0), (2, 0), (1, 1), (0, 2), (2, 2)]}


def die(s, x, y, side, value):
    """A die of 9 x 9 steps, its pips a step wide."""
    u = side // 9
    s.notched(x, y, 9 * u, 9 * u, C["paper"], 6)
    for c, r in PIPS[value]:
        s.rect(x + (1 + 3 * c) * u, y + (1 + 3 * r) * u, u, u, C["orange"])


def scr_plugin_app():
    """A plugin's own screen has the core's title and button: it looks like the rest of the gadget."""
    s = Svg(W, W)
    title_bar(s, "DADO")
    die(s, W // 2 - 54, 44, 108, 5)
    button(s, MARGIN, 167, W - 2 * MARGIN, "Jogar", "primary")
    return s


def level_dial(s, x, y, side, dx, dy, color):
    """The Level plugin: a bubble in a square well, all in whole steps. Yellow when it is flat."""
    u = side // 27
    s.notched(x, y, 27 * u, 27 * u, C["graphite"], 6)
    for k in range(27):
        if not 9 <= k <= 17:
            s.rect(x + 13 * u, y + k * u, u, u, C["raised"])
            s.rect(x + k * u, y + 13 * u, u, u, C["raised"])
    s.notched(x + 9 * u, y + 9 * u, 9 * u, 9 * u, C["raised"], 3)
    s.notched(x + (10 + dx) * u, y + (10 + dy) * u, 7 * u, 7 * u, color, 3)


def scr_level():
    s = Svg(W, W)
    title_bar(s, "NÍVEL")
    level_dial(s, W // 2 - 67, 44, 135, 5, -3, C["paper"])
    s.ptext("4.2°", W // 2, 192, 4, C["paper"], "middle")
    return s


# ---- the agentes.chat plugin (docs/agentes-chat.md): who answers when the person holds to talk

FACE = ["...yy...", "...##...", "########", "#......#", "#.o..o.#", "#......#", "########", ".##....."]  # as in its main.c


def agent_row(s, x, y, w, h, name, role, on, small=14, body=15):
    p = s.L.px
    s.notched(x, y, w, h, C["graphite"], 6)
    s.text(name, x + p(14), y + p(26), body, C["yellow"] if on else C["paper"], 500)
    s.text(role, x + p(14), y + p(46), small, C["silver"], 500)
    if on:
        s.pixels(icons.SYSTEM["check"], x + w - p(32), y + h // 2 - p(9), s.L.dot(2), C["yellow"])


def scr_agent():
    s = Svg(W, W)
    title_bar(s, "AGENTES")
    s.pixels(FACE, W // 2 - 20, 44, 5, C["paper"])
    s.text("Lodi", W // 2, 110, 18, C["paper"], 650, "middle")
    s.text("Braço direito", W // 2, 130, 14, C["silver"], 500, "middle")
    s.text("Responde ao segurar para falar", W // 2, 154, 14, C["yellow"], 500, "middle")
    button(s, MARGIN, 167, W - 2 * MARGIN, "Trocar", "primary")
    return s


def scr_agent_list():
    s = Svg(W, W)
    title_bar(s, "QUEM RESPONDE")
    agent_row(s, MARGIN, 40, W - 2 * MARGIN, 61, "Pockon", "O assistente do Pockon", False)
    agent_row(s, MARGIN, 103, W - 2 * MARGIN, 61, "Lodi", "Braço direito", True)
    button(s, MARGIN, 167, W - 2 * MARGIN, "Mais", "secondary")
    return s


def scr_agent_off():
    s = Svg(W, W)
    title_bar(s, "AGENTES")
    s.text("Falta conectar", W // 2, 82, 18, C["paper"], 650, "middle")
    for i, line in enumerate(["No painel, abra agentes.chat e", "aperte Conectar."]):
        s.text(line, W // 2, 106 + 20 * i, 15, C["silver"], 500, "middle")
    button(s, MARGIN, 167, W - 2 * MARGIN, "Tentar de novo", "primary")
    return s


def scr_power():
    s = Svg(W, W)
    title_bar(s, "DESLIGAR?", back=False)
    s.pixels(icons.SYSTEM["power"], W // 2 - 27, 52, 6, C["red"])
    s.text("O Pockon vai desligar.", W // 2, 140, 15, C["silver"], 500, "middle")
    button(s, MARGIN, 167, 102, "Cancelar", "secondary")
    button(s, W - MARGIN - 102, 167, 102, "Desligar", "danger")
    return s


def scr_update_found():
    s = Svg(W, W)
    title_bar(s, "ATUALIZAR")
    s.pixels(icons.SYSTEM["update"], MARGIN, 50, 2, C["yellow"])
    s.text("Versão nova", MARGIN + 26, 64, 14, C["silver"], 500)
    s.text("Pockon 1.1.0", MARGIN, 96, 19, C["paper"], 650)
    s.text("Você tem a 1.0.0. São 1,2 MB,", MARGIN, 122, 15, C["silver"], 500)
    s.text("leva cerca de 1 minuto.", MARGIN, 142, 15, C["silver"], 500)
    button(s, MARGIN, 167, 102, "Depois", "secondary")
    button(s, W - MARGIN - 102, 167, 102, "Atualizar", "primary")
    return s


def scr_updating():
    s = Svg(W, W)
    title_bar(s, "ATUALIZANDO", back=False)
    s.pixels(icons.SYSTEM["update"], W // 2 - 27, 48, 6, C["yellow"])
    s.ptext("64%", W // 2, 112, 4, C["paper"], "middle")
    segments(s, MARGIN, 150, W - 2 * MARGIN, 25, 16, C["yellow"], gap=2)
    s.text("Baixando 1.1.0", W // 2, 188, 15, C["paper"], 600, "middle")
    s.text("Não desligue o Pockon", W // 2, 210, 14, C["dim"], 500, "middle")
    return s


def option_screen(title, icon, value, count, index):
    """A time picked from a few: the Brilho layout, one segment per choice (gadget/src/ui.c option_screen)."""
    s = Svg(W, W)
    title_bar(s, title)
    s.pixels(icons.SYSTEM[icon], W // 2 - 27, 50, 6, C["yellow"])
    s.ptext(value, W // 2, 108, 4, C["paper"], "middle")
    segments(s, MARGIN, 150, W - 2 * MARGIN, count, index + 1)
    button(s, MARGIN, 171, 102, None, "secondary", icon="minus")
    button(s, W - MARGIN - 102, 171, 102, None, "secondary", icon="plus")
    return s


def scr_screen_time():
    return option_screen("TELA APAGA", "sleep", "30 S", 6, 1)


def scr_auto_off():
    return option_screen("DESLIGAMENTO", "timer", "5 MIN", 5, 0)


def limit_row(s, y, name, used, reset, color, small=(12, "dim")):
    s.text(name, MARGIN, y + 14, 15, C["paper"], 600)
    s.text(f"{used}%", W - MARGIN, y + 14, 15, C["paper"], 650, "end")  # the colour lives in the bar
    segments(s, MARGIN, y + 22, W - 2 * MARGIN, 20, used // 5, color, h=9, gap=2)
    s.text(reset, MARGIN, y + 47 + (small[0] == 12) * 3, small[0], C[small[1]], 500)


def scr_limits():
    s = Svg(W, W)
    title_bar(s, "LIMITES")
    # The level colours step with the use: yellow up to 69 %, orange to 89 %, red from 90 %.
    limit_row(s, 42, "Claude Code", 72, "Renova às 14:00 · janela de 5 h", C["orange"])
    limit_row(s, 104, "Codex", 35, "Renova amanhã às 09:00", C["yellow"])
    limit_row(s, 166, "Gemini", 92, "Renova em 40 min", C["red"])
    return s


def scr_toast():
    s = scr_settings()
    toast(s, "Wi-Fi conectado")
    return s


SCREENS = [
    ("01-face", "Início", scr_face), ("02-apps-grid", "Apps em grade", scr_apps_grid),
    ("02b-apps-list", "Apps em lista", scr_apps_list), ("02c-apps-endless", "Apps sem fim", scr_apps_endless),
    ("02d-app-style", "Estilo dos apps", scr_app_style), ("04-settings", "Ajustes", scr_settings),
    ("04b-settings-2", "Ajustes, rolado", scr_settings_2), ("05-wifi", "Wi-Fi", scr_wifi), ("06-brightness", "Brilho", scr_brightness),
    ("06b-volume", "Volume", scr_volume), ("05b-wifi-setup", "Conectar Wi-Fi", scr_wifi_setup),
    ("05c-network", "Rede salva", scr_network),
    ("07-stopwatch", "Cronômetro", scr_stopwatch), ("08-timer", "Timer", scr_timer),
    ("09-pomodoro", "Pomodoro", scr_pomodoro), ("10-notice", "Aviso", scr_notice),
    ("11-approval", "Aprovação", scr_approval), ("12-listening", "Ouvindo", scr_listening),
    ("12a-talk", "Segurar para falar", scr_talk), ("12b-talk-cancel", "Soltar para cancelar", scr_talk_cancel),
    ("12c-thinking", "Pensando", scr_thinking), ("12d-reply", "Resposta", scr_reply),
    ("12e-talk-failed", "Não deu certo", scr_talk_failed), ("12f-talk-setup", "Falta ligar a IA", scr_talk_setup),
    ("21-plugins", "Plugins", scr_plugins), ("21a-plugins-none", "Nenhum plugin", scr_plugins_none),
    ("21b-plugin", "Plugin", scr_plugin), ("21c-plugin-failed", "Plugin que falhou", scr_plugin_failed),
    ("21d-plugin-remove", "Remover plugin", scr_plugin_remove), ("21e-plugin-app", "Tela de um plugin", scr_plugin_app),
    ("21f-plugin-2", "Plugin, rolado", scr_plugin_2), ("21g-permissions", "Permissões de um plugin", scr_permissions),
    ("21h-permissions-unsigned", "Plugin não revisado", scr_permissions_unsigned), ("21i-level", "Plugin Nível", scr_level),
    ("23-memory", "Memória", scr_memory),
    ("22-agent", "Quem responde", scr_agent), ("22a-agent-list", "Escolher o agente", scr_agent_list),
    ("22b-agent-off", "Falta conectar o agentes.chat", scr_agent_off),
    ("24-work", "Trabalhando", scr_work), ("24a-works", "Dois trabalhos", lambda: scr_work(True)),
    ("24b-work-home", "Trabalho no Início", scr_work_home), ("24c-work-talk", "Trabalho no Assistente", scr_work_talk),
    ("24d-work-result", "Resultado, com Ouvir", scr_work_result),
    ("13-power", "Desligar", scr_power), ("14-toast", "Toast", scr_toast),
    ("15-update-found", "Versão nova", scr_update_found), ("16-updating", "Atualizando", scr_updating),
    ("17-limits", "Limites da IA", scr_limits), ("18-screen-time", "Tela apaga", scr_screen_time),
    ("19-auto-off", "Desligamento", scr_auto_off), ("20-language", "Idioma", scr_language),
    ("20b-first-start", "Primeiro início", scr_first_start), ("20c-settings-en", "Ajustes em inglês", scr_settings_en),
]


# ---------------------------------------------------------------- sheets

def sheet_icons():
    cols, cell = 8, 78
    names = list(icons.SYSTEM)
    rows = (len(names) + cols - 1) // cols
    s = Svg(cols * cell, rows * cell + 110)
    for i, n in enumerate(names):
        x, y = (i % cols) * cell, (i // cols) * cell
        s.pixels(icons.SYSTEM[n], x + (cell - 27) // 2, y + 10, 3)
        s.text(n, x + cell // 2, y + 62, 10, C["silver"], 400, "middle")
    y0 = rows * cell + 6
    apps = list(icons.APPS) + ["assistant"]
    for i, n in enumerate(apps):
        x = i * 62 + 4
        s.notched(x, y0, 58, 58, C["graphite"], 6)
        if n == "assistant":
            s.pixels(icons.LOGO, x + 13, y0 + 9, 4)
        else:
            s.pixels(icons.APPS[n], x + 5, y0 + 5, 3)
        s.text(n, x + 29, y0 + 76, 10, C["silver"], 400, "middle")
    return s


def sheet_type():
    s = Svg(720, 470)
    glyphs = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    s.ptext(glyphs, 20, 24, 3)
    s.ptext("0123456789 .,:!?-+%/'()·", 20, 66, 3)
    s.ptext("ÁÀÂÃÉÊÍÓÔÕÚÇ", 20, 114, 3)
    s.text("Pockon Pixel · 5 × 7 dots · labels 2 px, titles 2–3 px, numbers 4–7 px", 20, 160, 13, C["silver"], 400)
    y = 182
    s.ptext("AJUSTES", 20, y, 2, C["paper"]); s.text("title · 2 px", 260, y + 12, 13, C["dim"], 400)
    s.ptext("FOCO · 2 DE 4", 20, y + 30, 2, C["orange"]); s.text("label · 2 px", 260, y + 42, 13, C["dim"], 400)
    s.ptext("09:41", 20, y + 64, 7); s.text("number · 7 px", 260, y + 100, 13, C["dim"], 400)
    s.ptext("70%", 450, y + 64, 4); s.text("value · 4 px", 450, y + 124, 13, C["dim"], 400)
    y = 330
    for size, weight, name, sample in [(19, 650, "heading 19/650", "Testes terminaram"),
                                       (17, 600, "row 17/600", "Bluetooth"), (18, 650, "button 18/650", "Aprovar"),
                                       (15, 500, "body 15/500", "142 passaram, nenhum falhou."),
                                       (14, 600, "tile 14/600", "Cronômetro")]:
        s.text(sample, 20, y, size, C["paper"], weight)
        s.text("Inter " + name, 360, y, 13, C["dim"], 400)
        y += 28
    return s


def sheet_components():
    s = Svg(760, 560)
    lab = lambda t, x, y: s.text(t, x, y, 12, C["dim"], 400)
    lab("buttons · 61 px tall", 20, 22)
    button(s, 20, 30, 150, "Aprovar", "primary")
    button(s, 180, 30, 150, "Negar", "secondary")
    button(s, 340, 30, 150, "Desligar", "danger")
    button(s, 500, 30, 150, "Enviar", "disabled")
    button(s, 660, 30, 48, None, "secondary", icon="plus")
    lab("toggle on / off", 20, 118)
    toggle(s, 20, 126, True)
    toggle(s, 80, 126, False)
    lab("segments: level, progress", 160, 118)
    segments(s, 160, 130, 200, 10, 7)
    segments(s, 380, 130, 320, 25, 7, C["orange"], gap=2)
    lab("list rows · 62 px", 20, 180)
    # rows are 216 wide (the screen minus margins); draw two side by side
    for (ox, oy, kw) in [(8, 188, dict(label="Wi-Fi", icon="wifi", value="Casa")),
                         (368, 188, dict(label="Bluetooth", icon="bluetooth", on=True)),
                         (8, 258, dict(label="Escritório", icon="wifi-searching", value=None)),
                         (368, 258, dict(label="Brilho", icon="brightness", value="70%"))]:
        sub = Svg(W, 62, None)
        row(sub, 0, **kw)
        s.raw(f'<g transform="translate({ox},{oy})">' + "".join(sub.parts) + "</g>")
    lab("app tiles · 108 × 92, with a count badge", 20, 344)
    for i, (n, l, b) in enumerate([("assistant", "Assistente", None), ("notices", "Avisos", "3"),
                                   ("pomodoro", "Pomodoro", None), ("stopwatch", "Cronômetro", None)]):
        sub = Svg(108, 92, None)
        app_tile(sub, 0, 0, 108, 92, n, l, b)
        s.raw(f'<g transform="translate({20 + i * 120},352)">' + "".join(sub.parts) + "</g>")
    lab("status bar", 508, 344)
    sub = Svg(W, 24, C["black"])
    status_bar(sub, wifi="wifi-searching", bt="bluetooth-connected", battery="battery-charging")
    s.raw('<g transform="translate(508,352)">' + "".join(sub.parts) + "</g>")
    lab("page dots", 508, 400)
    sub = Svg(W, 10, None)
    page_dots(sub, 3, 1, 0)
    s.raw('<g transform="translate(508,408)">' + "".join(sub.parts) + "</g>")
    lab("toast", 20, 468)
    sub = Svg(W, 56, None)
    toast(sub, "Wi-Fi conectado", y=0)
    s.raw('<g transform="translate(8,476)">' + "".join(sub.parts) + "</g>")
    lab("scrollbar", 280, 468)
    sub = Svg(W, 70, None)
    scrollbar(sub, 0, 70, 2, 3, 7)
    s.raw('<g transform="translate(60,476)">' + "".join(sub.parts) + "</g>")
    lab("corners: 3 px and 6 px steps", 470, 468)
    s.notched(470, 480, 60, 40, C["graphite"], 3)
    s.notched(545, 480, 60, 40, C["graphite"], 6)
    return s


def sheet_colors():
    s = Svg(720, 150)
    for i, (name, hexv) in enumerate(C.items()):
        x = 12 + i * 78
        s.rect(x, 14, 66, 66, hexv)
        s.raw(f'<rect x="{x}.5" y="14.5" width="65" height="65" fill="none" stroke="{C["raised"]}"/>')
        s.text(name, x, 100, 13, C["paper"], 600)
        s.text(hexv, x, 118, 12, C["silver"], 400)
    return s


# ---------------------------------------------------------------- export pack (committed, for design tools)

EXPORT = pathlib.Path(__file__).resolve().parent / "export"


def export_pack():
    """design/export/: every icon, screen and sheet as SVG (opens editable in Figma, Penpot or Paper, one square per
    pixel), plus a sprite sheet of all icons as PNG with its map. Generated: edit the sources, never these files."""
    for sub in ("icons/system", "icons/apps", "screens", "sheets"):
        (EXPORT / sub).mkdir(parents=True, exist_ok=True)
    for name, rows in icons.SYSTEM.items():
        s = Svg(27, 27, None)
        s.pixels(rows, 0, 0, 3)
        (EXPORT / "icons/system" / f"{name}.svg").write_text(s.svg())
    for name, rows in icons.APPS.items():
        s = Svg(48, 48, None)
        s.pixels(rows, 0, 0, 3)
        (EXPORT / "icons/apps" / f"{name}.svg").write_text(s.svg())
    s = Svg(32, 40, None)
    s.pixels(icons.LOGO, 0, 0, 4)
    (EXPORT / "icons/apps" / "assistant.svg").write_text(s.svg())
    for name, _, fn in SCREENS:
        (EXPORT / "screens" / f"{name}.svg").write_text(fn().svg())
    for name, fn in [("icons", sheet_icons), ("type", sheet_type), ("components", sheet_components),
                     ("colors", sheet_colors)]:
        (EXPORT / "sheets" / f"{name}.svg").write_text(fn().svg())

    # Sprite sheet: system icons at 3 px on a 27 px grid, then the app icons at 3 px on a 48 px grid, transparent.
    cols = 12
    sys_names, app_names = list(icons.SYSTEM), list(icons.APPS)
    sys_rows = -(-len(sys_names) // cols)
    app_cols = cols * 27 // 48
    app_rows = -(-len(app_names) // app_cols)
    w, h = cols * 27, sys_rows * 27 + app_rows * 48
    sheet, sprite_map = Svg(w, h, None), {"system": {}, "apps": {}}
    for i, n in enumerate(sys_names):
        x, y = (i % cols) * 27, (i // cols) * 27
        sheet.pixels(icons.SYSTEM[n], x, y, 3)
        sprite_map["system"][n] = {"x": x, "y": y, "w": 27, "h": 27}
    for i, n in enumerate(app_names):
        x, y = (i % app_cols) * 48, sys_rows * 27 + (i // app_cols) * 48
        sheet.pixels(icons.APPS[n], x, y, 3)
        sprite_map["apps"][n] = {"x": x, "y": y, "w": 48, "h": 48}
    svg = EXPORT / "sprite.svg"
    svg.write_text(sheet.svg())
    subprocess.run(["rsvg-convert", str(svg), "-o", str(EXPORT / "sprite.png")], check=True)
    (EXPORT / "sprite.json").write_text(json.dumps(sprite_map, indent=1) + "\n")


# ---------------------------------------------------------------- output

def render(name, s, scale=2):
    svg = OUT / f"{name}.svg"
    svg.write_text(s.svg())
    one = OUT / f"{name}.png"
    subprocess.run(["rsvg-convert", str(svg), "-o", str(one)], check=True)
    if scale > 1:
        subprocess.run(["magick", str(one), "-filter", "point", "-resize", f"{scale * 100}%",
                        str(OUT / f"{name}@{scale}x.png")], check=True)


def main():
    OUT.mkdir(exist_ok=True)
    for name, _, fn in SCREENS:
        render("screen-" + name, fn())
    for name, fn in [("icons", sheet_icons), ("type", sheet_type), ("components", sheet_components),
                     ("colors", sheet_colors)]:
        render("sheet-" + name, fn(), scale=1)
    # all screens on one board, at 2x; the board and the sheets are also kept in design/preview/ for the docs
    tiles = [str(OUT / f"screen-{n}@2x.png") for n, _, _ in SCREENS]
    subprocess.run(["magick", "montage", *tiles, "-tile", "5x", "-geometry", "+16+16", "-background", C["lead"],
                    str(OUT / "board-screens.png")], check=True)
    PREVIEW.mkdir(exist_ok=True)
    for name in ["board-screens", "sheet-icons", "sheet-type", "sheet-components", "sheet-colors"]:
        shutil.copyfile(OUT / f"{name}.png", PREVIEW / f"{name}.png")
    export_pack()


if __name__ == "__main__":
    main()
