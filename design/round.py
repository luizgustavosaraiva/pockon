#!/usr/bin/env python3
"""The reference screens on a round panel (Waveshare AMOLED 1.75C, 466 x 466), from the same components as build.py.

What changes on a round screen (docs/design-system.md, Responsive): back in the middle at the top with the title under
it; text centered; a level or a progress is a ring on the edge; - and + stand beside the value, where the screen is
widest; rows are as wide as the circle allows at their height; every app fits on one page.
Run: python3 design/round.py. Output in design/out/round/, design/export/round/ and design/preview/."""
import math, pathlib, shutil, subprocess

import icons, pixfont
from build import (C, EXPORT, OUT, PREVIEW, app_tile, back_mark, big_time, button, card, page_dots, qr, qr_modules, ring, row,
                   scrollbar, title_bar, toast)
from draw import Svg
from layout import board

L = board("waveshare/esp32-s3-touch-amoled-1.75c")
p, F, D = L.px, L.font, L.dot
BLOCKS = 40                 # the ring's blocks, over 270 degrees, open at the bottom
START, SWEEP = 135, 270


def screen():
    return Svg(L.w, L.h, layout=L)


def level(s, part, color=C["yellow"], blocks=BLOCKS):
    on = round(blocks * part)
    ring(s, blocks, [color if i < on else C["raised"] for i in range(blocks)], START, SWEEP)


def choices(s, count, index):
    """One arc per choice, the chosen and the ones before it lit."""
    per, gap = BLOCKS // count - 1, 14  # degrees between arcs, clearly more than between blocks
    n = per * count
    colors = [C["yellow"] if i // per <= index else C["raised"] for i in range(n)]
    step = (SWEEP - (count - 1) * gap) / count
    for c in range(count):
        ring(s, per, colors[c * per:(c + 1) * per], START + c * (step + gap), step)


def mid(s, text, y, size, color=C["paper"], weight=500):
    s.text(text, L.cx, y, F(size), color, weight, "middle")


def art(s, name, y, dot, color=None):
    rows = icons.SYSTEM[name]
    s.pixels(rows, L.cx - len(rows[0]) * dot // 2, y, dot, color)


def pair(s, left, right, kind="primary", y=None, inset=p(4)):
    """Two buttons side by side near the bottom, as wide as the circle allows there (`inset`: clear of a ring)."""
    y = y or p(256)
    x, w = L.span(y, y + L.touch, inset)
    bw = (w - L.gap) // 2
    button(s, x, y, bw, left, "secondary")
    button(s, x + w - bw, y, bw, right, kind)


def one(s, label, y=None, w=None):
    y, w = y or p(256), w or p(160)
    button(s, L.cx - w // 2, y, w, label)


def sides(s, y):
    """- and + at the left and right, where the screen is widest."""
    w = L.touch
    x, full = L.span(y, y + L.touch, p(10))
    button(s, x, y, w, None, "secondary", icon="minus")
    button(s, x + full - w, y, w, None, "secondary", icon="plus")


# ---------------------------------------------------------------- screens

def scr_face():
    s = screen()
    side = 9 * D(2)
    x = L.cx - (3 * side + 2 * p(10)) // 2
    for i, name in enumerate(("bluetooth", "wifi", "battery-full")):
        s.pixels(icons.SYSTEM[name], x + i * (side + p(10)), p(34), D(2))
    big_time(s, "09:41", p(84), 13)
    mid(s, "Sáb, 20 de dezembro", p(188), 17, C["silver"])
    y, h = p(214), p(66)
    x, w = L.span(y, y + h, p(22))
    card(s, x, y, w, h)
    s.pixels(icons.APPS["pomodoro"], x + p(14), y + (h - 16 * D(3)) // 2, D(3))
    s.text("Foco", x + p(82), y + p(28), F(15), C["silver"], 500)
    s.ptext("18:20", x + p(82), y + p(38), D(2), C["orange"])
    s.pixels(icons.SYSTEM["pause"], x + w - p(18) - 9 * D(3), y + (h - 9 * D(3)) // 2, D(3))
    page_dots(s, 2, 0, p(312))
    return s


def scr_apps():
    """Eight apps on one page: three, two wide ones in the middle, three."""
    s = screen()
    tw, th, g = 108, 104, 8
    y0 = L.cy - (3 * th + 2 * g) // 2
    three = lambda y, items: [app_tile(s, L.cx - (3 * tw + 2 * g) // 2 + i * (tw + g), y, tw, th, *it)
                              for i, it in enumerate(items)]
    three(y0, [("pomodoro", "Pomodoro"), ("stopwatch", "Cronômetro"), ("timer", "Timer")])
    y = y0 + th + g
    x, w = L.span(y, y + th, -p(4))
    bw = (w - g) // 2
    app_tile(s, x, y, bw, th, "assistant", "Assistente")
    app_tile(s, x + bw + g, y, bw, th, "notices", "Avisos", "3")
    three(y + th + g, [("alarm", "Alarme"), ("reminders", "Lembretes"), ("settings", "Ajustes")])
    page_dots(s, 2, 1, p(342))
    return s


def scr_apps_round():
    """The other proposal: no tiles, the icons straight on black (fewer lit pixels), in a circle around the
    assistant."""
    s = screen()
    logo, d = icons.LOGO, 8
    s.pixels(logo, L.cx - len(logo[0]) * d // 2, L.cy - 48, d)
    mid(s, "Assistente", L.cy + 56, 15, C["paper"], 600)
    items = [("notices", "Avisos"), ("pomodoro", "Pomodoro"), ("stopwatch", "Cronômetro"), ("timer", "Timer"),
             ("alarm", "Alarme"), ("reminders", "Lembretes"), ("settings", "Ajustes")]
    for i, (name, label) in enumerate(items):
        a = math.radians(-90 + i * 360 / len(items))
        x, y = round(L.cx + 158 * math.cos(a)), round(L.cy + 152 * math.sin(a))
        s.pixels(icons.APPS[name], x - 8 * D(3), y - 42, D(3))
        s.text(label, x, y + 40, F(13), C["paper"], 600, "middle")
    d = D(2)
    s.notched(L.cx + 20, L.cy - 196, 24, 27, C["orange"], 3)
    s.ptext("3", L.cx + 32, L.cy - 193, d, C["lead"], "middle")
    return s


def rows_list(title, items, first, total):
    s = screen()
    title_bar(s, title)
    y = p(74)
    for it in items:
        h = p(62)
        x, w = L.span(y, y + h, p(8))
        row(s, y, x=x, w=w, **it)
        y += h + p(6)
    if total > len(items):
        scrollbar(s, 0, 0, first, len(items), total)
    return s


def scr_settings():
    return rows_list("AJUSTES", [dict(label="Wi-Fi", icon="wifi", value="Casa"),
                                 dict(label="Bluetooth", icon="bluetooth", on=True),
                                 dict(label="Brilho", icon="brightness", value="70%"),
                                 dict(label="Volume", icon="speaker", chevron=False)], 0, 10)


def scr_wifi():
    return rows_list("WI-FI", [dict(label="Wi-Fi", on=True),
                               dict(label="Casa", icon="wifi", value="Conectado", chevron=False,
                                    value_color=C["yellow"]),
                               dict(label="Escritório", icon="wifi-searching")], 0, 3)


def scr_wifi_setup():
    s = screen()
    title_bar(s, "CONECTAR")
    rows = qr_modules("WIFI:T:WPA;S:Pockon-4F2A;P:k7m2p9qx;;")
    module = 7
    side = (len(rows) + 4) * module
    qr(s, rows, L.cx - side // 2, p(70), module)
    mid(s, "Aponte a câmera do celular", p(70) + side + p(24), 15, C["paper"], 600)
    mid(s, "Rede Pockon-4F2A", p(70) + side + p(44), 14, C["silver"])
    return s


def adjust(title, icon, value, color=C["yellow"]):
    s = screen()
    title_bar(s, title)
    art(s, icon, p(82), D(6), color)
    s.ptext(value, L.cx, p(172), 7, C["paper"], "middle")
    sides(s, p(161))
    return s


def scr_brightness():
    s = adjust("BRILHO", "brightness", "70%")
    level(s, .7)
    return s


def scr_volume():
    s = adjust("VOLUME", "speaker", "60%", C["paper"])
    level(s, .6)
    return s


def scr_screen_time():
    s = adjust("TELA APAGA", "sleep", "30 S")
    choices(s, 6, 1)
    return s


def scr_auto_off():
    s = adjust("DESLIGAMENTO", "timer", "5 MIN")
    choices(s, 5, 0)
    return s


def scr_stopwatch():
    s = screen()
    title_bar(s, "CRONÔMETRO")
    ring(s, 60, [C["yellow"] if i <= 14 else C["raised"] for i in range(60)], -90, 360, block=D(3) * 2)
    big_time(s, "02:14", p(118), 10, small="37")
    mid(s, "Volta 3 · 00:41,20", p(214), 16, C["silver"])
    pair(s, "Volta", "Pausar", inset=p(14))
    return s


def scr_timer():
    s = screen()
    title_bar(s, "TIMER")
    level(s, 5 / 60)
    art(s, "timer", p(84), D(6), C["yellow"])
    big_time(s, "05:00", L.cy - 24, 7)
    mid(s, "minutos", p(232), 15, C["silver"])
    sides(s, p(161))
    one(s, "Iniciar", p(254), p(130))
    return s


def scr_pomodoro():
    s = screen()
    title_bar(s, "POMODORO")
    level(s, .27, C["orange"])
    s.ptext("FOCO · 2 DE 4", L.cx, p(90), D(2), C["orange"], "middle")
    big_time(s, "18:20", p(126), 11)
    pair(s, "Pular", "Pausar", inset=p(14))
    return s


def message(title, icon, color, who, head, lines, back=True):
    s = screen()
    title_bar(s, title, back=back)
    d, w = D(2), len(who) * F(14) * 0.55
    x = L.cx - (9 * d + p(8) + w) // 2
    s.pixels(icons.SYSTEM[icon], int(x), p(88), d, color)
    s.text(who, int(x) + 9 * d + p(8), p(102), F(14), C["silver"], 500)
    mid(s, head, p(142), 22, C["paper"], 650)
    for i, line in enumerate(lines):
        mid(s, line, p(176) + i * p(22), 16, C["silver"])
    return s


def scr_notice():
    s = message("AVISO", "bell", C["orange"], "Claude Code", "Testes terminaram",
                ["142 passaram, nenhum falhou,", "em 2 min 10 s."])
    one(s, "OK")
    return s


def scr_approval():
    s = message("APROVAR?", "lock", C["yellow"], "Claude Code", "Rodar npm publish?",
                ["Publica a versão 1.4.0 do", "pacote no registro."], back=False)
    pair(s, "Negar", "Aprovar")
    return s


def scr_update_found():
    s = message("ATUALIZAR", "update", C["yellow"], "Versão nova", "Pockon 1.1.0",
                ["Você tem a 1.0.0. São 1,2 MB,", "leva cerca de 1 minuto."])
    pair(s, "Depois", "Atualizar")
    return s


def scr_updating():
    s = screen()
    title_bar(s, "ATUALIZANDO", back=False)
    level(s, .64)
    art(s, "update", p(86), D(6), C["yellow"])
    s.ptext("64%", L.cx, p(172), 7, C["paper"], "middle")
    mid(s, "Baixando 1.1.0", p(250), 16, C["paper"], 600)
    mid(s, "Não desligue o Pockon", p(274), 14, C["dim"])
    return s


def scr_listening():
    s = screen()
    title_bar(s, "ASSISTENTE")
    art(s, "mic", p(84), D(6), C["yellow"])
    heights = [6, 12, 21, 33, 24, 42, 30, 18, 36, 54, 39, 24, 45, 60, 42, 27, 48, 33, 18, 30, 21, 12, 6]
    b = D(2) * 3
    x = L.cx - (len(heights) * b * 3 // 2 - b // 2) // 2
    for i, h in enumerate(heights):
        s.rect(x + i * b * 3 // 2, p(196) - h // 2, b, h, C["orange"])
    mid(s, "Ouvindo…", p(256), 20, C["paper"], 650)
    mid(s, "Solte o botão para enviar", p(282), 14, C["dim"])
    return s


def scr_power():
    s = screen()
    title_bar(s, "DESLIGAR?", back=False)
    art(s, "power", p(88), D(6), C["red"])
    mid(s, "O Pockon vai desligar.", p(192), 17, C["silver"])
    pair(s, "Cancelar", "Desligar", "danger")
    return s


def scr_limits():
    """One ring per service, the busiest outside; the names and numbers in the middle."""
    s = screen()
    items = [("Gemini", 92, C["red"]), ("Claude Code", 72, C["orange"]), ("Codex", 35, C["yellow"])]
    b = D(3) * 3
    for i, (_, used, color) in enumerate(items):
        n = BLOCKS - 5 * i
        ring(s, n, [color if j < round(n * used / 100) else C["raised"] for j in range(n)], START, SWEEP,
             edge=p(6) + i * (b + p(5)))
    back_mark(s, p(60))
    s.ptext("LIMITES", L.cx, p(86), D(2), C["paper"], "middle")
    for i, (name, used, color) in enumerate(items):
        y = p(136) + i * p(32)
        s.rect(L.cx - p(82), y - p(10), p(10), p(10), color)
        s.text(name, L.cx - p(64), y, F(16), C["paper"], 600)
        s.text(f"{used}%", L.cx + p(82), y, F(16), C["paper"], 650, "end")
    mid(s, "Gemini renova", p(244), 14, C["silver"])
    mid(s, "em 40 min", p(262), 14, C["silver"])
    return s


def scr_toast():
    s = scr_settings()
    toast(s, "Wi-Fi conectado", y=p(212))
    return s


SCREENS = [("01-face", scr_face), ("02-apps", scr_apps), ("02b-apps-circle", scr_apps_round), ("04-settings", scr_settings), ("05-wifi", scr_wifi),
           ("05b-wifi-setup", scr_wifi_setup), ("06-brightness", scr_brightness), ("06b-volume", scr_volume),
           ("07-stopwatch", scr_stopwatch), ("08-timer", scr_timer), ("09-pomodoro", scr_pomodoro),
           ("10-notice", scr_notice), ("11-approval", scr_approval), ("12-listening", scr_listening),
           ("13-power", scr_power), ("14-toast", scr_toast), ("15-update-found", scr_update_found),
           ("16-updating", scr_updating), ("17-limits", scr_limits), ("18-screen-time", scr_screen_time),
           ("19-auto-off", scr_auto_off)]


def main():
    out, export = OUT / "round", EXPORT / "round"
    out.mkdir(parents=True, exist_ok=True)
    export.mkdir(parents=True, exist_ok=True)
    tiles = []
    for name, fn in SCREENS:
        svg = export / f"{name}.svg"
        svg.write_text(fn().svg())
        png, seen = out / f"{name}.png", out / f"{name}-seen.png"
        subprocess.run(["rsvg-convert", str(svg), "-o", str(png)], check=True)
        # as seen on the glass: only the circle, on the sheet's grey
        subprocess.run(["magick", str(png), "(", "-size", f"{L.w}x{L.h}", "xc:black", "-fill", "white", "-draw",
                        f"circle {L.cx - .5},{L.cy - .5} {L.cx - .5},0", ")", "-alpha", "off", "-compose", "CopyOpacity", "-composite",
                        str(seen)], check=True)
        tiles.append(str(seen))
    PREVIEW.mkdir(exist_ok=True)
    subprocess.run(["magick", "montage", *tiles, "-tile", "5x", "-geometry", "+20+20", "-background", "#3A3D44",
                    str(PREVIEW / "board-round.png")], check=True)


if __name__ == "__main__":
    main()
