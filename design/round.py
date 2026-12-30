#!/usr/bin/env python3
"""The reference screens on a round panel (Waveshare AMOLED 1.75C, 466 x 466), from the same components as build.py.

What changes on a round screen (docs/design-system.md, Responsive): back in the middle at the top with the title under
it; text centered; a level or a progress is a ring on the edge; - and + stand beside the value, where the screen is
widest; rows are as wide as the circle allows at their height; the apps start as the endless honeycomb.
Run: python3 design/round.py. Output in design/out/round/, design/export/round/ and design/preview/."""
import math, pathlib, shutil, subprocess

import icons, pixfont
from build import (APPS, MEMORY, NIVEL, can, level_dial, FACE, agent_row, APP_STYLES, C, DICE, EXPORT, OUT, PREVIEW, REPLY, app_art, app_tile, back_mark, bars, big_time, button, card, die,
                   honeycomb, language_row, page_dots, qr, qr_modules,
                   ring, row, scrollbar, segments, title_bar, toast)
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

def scr_face(date="Sáb, 20 de dezembro", focus="Foco"):
    s = screen()
    side = 9 * D(2)
    x = L.cx - (3 * side + 2 * p(10)) // 2
    for i, name in enumerate(("bluetooth", "wifi", "battery-full")):
        s.pixels(icons.SYSTEM[name], x + i * (side + p(10)), p(34), D(2))
    big_time(s, "09:41", p(84), 13)
    mid(s, date, p(188), 17, C["silver"])
    y, h = p(214), p(66)
    x, w = L.span(y, y + h, p(22))
    card(s, x, y, w, h)
    s.pixels(icons.APPS["pomodoro"], x + p(14), y + (h - 16 * D(3)) // 2, D(3))
    s.text(focus, x + p(82), y + p(28), F(15), C["silver"], 500)
    s.ptext("18:20", x + p(82), y + p(38), D(2), C["orange"])
    s.pixels(icons.SYSTEM["pause"], x + w - p(18) - 9 * D(3), y + (h - 9 * D(3)) // 2, D(3))
    page_dots(s, 2, 0, p(312))
    return s


def scr_apps(dx=0, dy=0):
    """The apps on a honeycomb that goes on in every direction (build.py, honeycomb)."""
    s = screen()
    honeycomb(s, L.cx, L.cy - 14, 138, 262, 150, (6, 5, 3), dx, dy)
    if not dx and not dy:  # still: the name of the one in the middle; while it moves, none
        mid(s, "Assistente", L.cy + 50, 15, C["paper"], 650)
    s.grip = True
    return s


def scr_apps_grid():
    """Two columns that scroll down; toward the top and the bottom a row shrinks and darkens, where the circle is narrow."""
    s = screen()
    title_bar(s, "APPS")
    for i, (name, label) in enumerate(APPS[:6]):
        cy = p(74) + p(46) + i // 2 * p(98)
        k = 1 - max(0, abs(cy - L.cy) - p(63)) * .4 / p(70)
        tw, th, gap = p(136), p(92), p(6)
        s.parts.append(f'<g opacity="{k:.2f}" transform="translate({L.cx} {cy}) scale({k:.3f}) translate({-L.cx} {-cy})">')
        app_tile(s, L.cx + (gap // 2 if i % 2 else -gap // 2 - tw), cy - th // 2, tw, th, name, label)
        s.parts.append("</g>")
    scrollbar(s, 0, 0, 0, 2, 4)
    return s


def scr_apps_list():
    s = screen()
    title_bar(s, "APPS")
    for i, (name, label) in enumerate(APPS[:4]):
        y, h, art = p(74) + i * p(68), p(62), app_art(name)
        dot = D(3) if name == "assistant" else D(2)
        x, w = L.span(y, y + h, p(8))
        s.notched(x, y, w, h, C["graphite"], 6)
        s.pixels(art, x + p(30) - len(art[0]) * dot // 2, y + (h - len(art) * dot) // 2, dot)
        s.text(label, x + p(58), y + h // 2 + p(6), F(15), C["paper"], 600)
    scrollbar(s, 0, 0, 0, 4, 8)
    return s


def scr_app_style():
    s = screen()
    title_bar(s, "ESTILO DOS APPS")
    for i, label in enumerate(APP_STYLES):
        y = p(90) + i * p(68)
        x, w = L.span(y, y + p(62), p(12))
        row(s, y, label, "check" if not i else None, chevron=False, x=x, w=w)
    return s


def scr_network():
    s = screen()
    title_bar(s, "REDE")
    art(s, "wifi", p(88), D(6), C["dim"])
    mid(s, "Hotspot", p(172), 22, C["paper"], 650)
    mid(s, "Salva", p(198), 16, C["silver"])
    x, w = L.span(p(256), p(256) + L.touch, p(4))
    bw = (w - L.gap) // 2
    button(s, x, p(256), bw, "Esquecer", "danger")
    button(s, x + w - bw, p(256), bw, "Conectar")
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


def scr_settings_en():
    return rows_list("SETTINGS", [dict(label="Wi-Fi", icon="wifi", value="Home"),
                                  dict(label="Language", icon="language", value="EN"),
                                  dict(label="Screen off", icon="sleep", value="30 s"),
                                  dict(label="Volume", icon="speaker", chevron=False)], 0, 10)


def languages(s, y, chosen):
    for i in range(2):
        x, w = L.span(y, y + p(62), p(14))
        row(s, y, x=x, w=w, **language_row(i, chosen))
        y += p(68)
    return s


def scr_language():
    s = screen()
    title_bar(s, "IDIOMA")
    return languages(s, p(104), 0)


def scr_first_start():
    s = screen()
    art(s, "language", p(34), D(4), C["yellow"])
    s.ptext("IDIOMA", L.cx, p(86), D(2), C["paper"], "middle")
    s.ptext("LANGUAGE", L.cx, p(108), D(2), C["silver"], "middle")
    return languages(s, p(140), None)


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
    x, w = L.span(p(256), p(256) + L.touch, p(14))
    button(s, x, p(256), L.touch, None, "secondary", icon="stop")
    button(s, x + L.touch + p(6), p(256), w - 2 * (L.touch + p(6)), "Pausar", "primary")
    button(s, x + w - L.touch, p(256), L.touch, None, "secondary", icon="skip")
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


def scr_talk():
    s = screen()
    title_bar(s, "ASSISTENTE")
    d = D(9)
    s.pixels(icons.LOGO, L.cx - len(icons.LOGO[0]) * d // 2, p(96), d)
    mid(s, "Segure a tela e fale", p(222), 19, C["paper"], 650)
    mid(s, "Solte para enviar. Deslize", p(250), 15, C["silver"])
    mid(s, "para fora para cancelar.", p(270), 15, C["silver"])
    return s


LEVELS = [6, 12, 21, 33, 24, 42, 30, 18, 36, 54, 39, 24, 45, 60, 42, 27, 48, 33, 18, 30, 21, 12, 6]


def scr_listening(cancel=False):
    s = screen()
    title_bar(s, "ASSISTENTE", back=False)
    art(s, "trash" if cancel else "mic", p(84), D(6), C["red" if cancel else "yellow"])
    bars(s, p(196), LEVELS, C["raised" if cancel else "orange"])
    mid(s, "Solte para cancelar" if cancel else "Ouvindo…", p(256), 19, C["paper"], 650)
    mid(s, "Volte o dedo para continuar" if cancel else "Solte para enviar", p(282), 14, C["dim"])
    return s


def scr_talk_cancel():
    return scr_listening(True)


def scr_thinking():
    s = screen()
    title_bar(s, "ASSISTENTE")
    mid(s, "Que horas é a reunião", p(124), 17, C["silver"])
    mid(s, "de amanhã?", p(148), 17, C["silver"])
    b = D(3) * 4
    for i in range(3):
        s.rect(L.cx - b // 2 + (i - 1) * 2 * b, p(196), b, b, C["yellow" if i == 1 else "raised"])
    mid(s, "Pensando…", p(256), 19, C["paper"], 650)
    return s


def scr_reply():
    """The voice goes round the edge as it plays; the text goes up with it."""
    s = screen()
    title_bar(s, "ASSISTENTE")
    level(s, .45)
    mid(s, "Que horas é a reunião de amanhã?", p(92), 14, C["dim"])
    for i, line in enumerate(REPLY):
        mid(s, line, p(126) + i * p(25), 17, C["paper"])
    art(s, "speaker", p(270), D(2), C["yellow"])
    return s


def scr_talk_failed():
    s = screen()
    title_bar(s, "ASSISTENTE")
    art(s, "warning", p(90), D(4))
    mid(s, "Não deu certo", p(172), 19, C["paper"], 650)
    mid(s, "Gemini recusou a chave.", p(202), 16, C["silver"])
    mid(s, "Troque em IA, no painel.", p(224), 16, C["silver"])
    mid(s, "Segure para tentar de novo", p(282), 14, C["dim"])
    return s


def scr_talk_setup():
    s = screen()
    title_bar(s, "ASSISTENTE")
    art(s, "mic-off", p(90), D(6), C["silver"])
    mid(s, "Falta ligar a IA", p(184), 19, C["paper"], 650)
    for i, line in enumerate(["No painel, abra IA e coloque", "uma conta de modelo", "e uma de voz."]):
        mid(s, line, p(214) + i * p(22), 16, C["silver"])
    return s


def work_card(s, y, title="Comparar voos"):
    h = p(66)
    x, w = L.span(y, y + h, p(22))
    card(s, x, y, w, h)
    s.pixels(icons.LOGO, x + p(18), y + (h - 10 * D(5)) // 2, D(5))
    s.text("Trabalhando", x + p(82), y + p(28), F(15), C["silver"], 500)
    s.text(title, x + p(82), y + p(50), F(16), C["paper"], 600)


def scr_work_home():
    s = screen()
    side = 9 * D(2)
    x = L.cx - (3 * side + 2 * p(10)) // 2
    for i, name in enumerate(("bluetooth", "wifi", "battery-full")):
        s.pixels(icons.SYSTEM[name], x + i * (side + p(10)), p(34), D(2))
    big_time(s, "09:41", p(84), 13)
    mid(s, "Sáb, 20 de dezembro", p(188), 17, C["silver"])
    work_card(s, p(214))
    page_dots(s, 2, 0, p(312))
    return s


def scr_work_talk():
    s = screen()
    title_bar(s, "ASSISTENTE")
    d = D(7)
    s.pixels(icons.LOGO, L.cx - len(icons.LOGO[0]) * d // 2, p(86), d)
    mid(s, "Segure a tela e fale", p(194), 19, C["paper"], 650)
    work_card(s, p(214))
    return s


def scr_work(several=False):
    s = screen()
    title_bar(s, "TRABALHANDO")
    b = D(3) * 4
    for i in range(3):
        s.rect(L.cx - b // 2 + (i - 1) * 2 * b, p(100), b, b, C["yellow" if i == 1 else "raised"])
    mid(s, "Comparar voos", p(156), 22, C["paper"], 650)
    mid(s, "Recife a Lisboa em março", p(188), 16, C["silver"])
    if several:
        mid(s, "1 de 2", p(238), 14, C["dim"])
        pair(s, "Parar", "Próximo")
    else:
        w = p(160)
        button(s, L.cx - w // 2, p(256), w, "Parar", "secondary")
    return s


def scr_work_result():
    s = message("AVISO", "bell", C["orange"], "Pockon", "Comparar voos", ["O melhor é o de terça, direto,", "por R$ 3.120."])
    pair(s, "OK", "Ouvir")
    return s


def bars_list(s, items):
    y, h = p(80), p(72)
    x, w = L.span(y, y + 3 * h, p(10))  # one width for all, so the bars compare
    for name, used, note, color in items:
        s.text(name, x, y + p(18), F(17), C["paper"], 600)
        s.ptext(f"{used}%", x + w, y + p(4), D(2), C["paper"], "end")
        segments(s, x, y + p(28), w, 20, round(used / 5), color, p(12), D(2))
        s.text(note, x, y + p(58), F(14), C["silver"], 500)
        y += h + p(6)
    return s


def scr_plugins():
    return rows_list("PLUGINS", [dict(label="Dado", icon="plugin", value="Ligado"),
                                 dict(label="Clima", icon="plugin", value="Desligado"),
                                 dict(label="Ônibus", icon="plugin", value="Falhou", value_color=C["orange"])], 0, 3)


def scr_plugins_none():
    s = screen()
    title_bar(s, "PLUGINS")
    art(s, "plugin", p(90), D(6), C["yellow"])
    mid(s, "Nenhum plugin", p(178), 22, C["paper"], 650)
    for i, line in enumerate(["Um plugin dá novas funções", "ao Pockon. Instale um pelo", "painel."]):
        mid(s, line, p(208) + i * p(22), 16, C["silver"])
    return s


def plugin_head(s, name, version, lines, color=C["silver"]):
    title_bar(s, "PLUGIN")
    d = D(4)
    s.pixels(DICE, L.cx - 8 * d, p(74), d)
    mid(s, name, p(166), 22, C["paper"], 650)
    mid(s, version, p(187), 15, C["silver"])
    for i, line in enumerate(lines):
        mid(s, line, p(212) + i * p(20), 15, color)


def scr_plugin():
    s = screen()
    title_bar(s, "PLUGIN")
    s.pixels(DICE, L.cx - 8 * D(3), p(74), D(3))
    mid(s, "Dado", p(142), 19, C["paper"], 650)
    mid(s, "1.0.0 · 8 KB", p(161), 14, C["silver"])
    for y, it in ((p(172), dict(label="Ligado", icon="power", on=True)), (p(240), dict(label="Tela inicial", icon="home", on=False))):
        x, w = L.span(y, y + p(62), p(8))
        row(s, y, x=x, w=w, **it)
    scrollbar(s, 0, 0, 0, 3, 6)
    return s


def scr_plugin_2():
    return rows_list("PLUGIN", [dict(label="Permissões", icon="shield", value="2"), dict(label="Ajustes dele", icon="settings"),
                                dict(label="Remover", icon="trash", chevron=False)], 3, 6)


def scr_plugin_failed():
    s = screen()
    title_bar(s, "PLUGIN")
    s.pixels(DICE, L.cx - 8 * D(3), p(74), D(3))
    mid(s, "Dado", p(142), 19, C["paper"], 650)
    mid(s, "1.0.0 · 8 KB", p(161), 14, C["silver"])
    for i, line in enumerate(["Travou e foi desligado. Ligue de", "novo ou instale outra versão."]):
        mid(s, line, p(188) + i * p(20), 15, C["orange"])
    y = p(228)
    x, w = L.span(y, y + p(62), p(8))
    row(s, y, "Desligado", "power", on=False, x=x, w=w)
    scrollbar(s, 0, 0, 0, 3, 6)
    return s


def permissions_head(s, note, color):
    title_bar(s, "PERMITIR?", back=False)
    s.pixels(NIVEL, L.cx - 8 * D(3), p(70), D(3))
    mid(s, "Nível", p(138), 19, C["paper"], 650)
    mid(s, note, p(157), 14, color)


def scr_permissions():
    s = screen()
    permissions_head(s, "Revisado pelo Pockon", C["silver"])
    for i, (icon, words) in enumerate((("motion", "Sentir o movimento"), ("bell", "Mostrar avisos"), ("home", "Ser a tela inicial"))):
        can(s, L.cx - p(88), p(188) + i * p(26), icon, words, D(2))
    pair(s, "Recusar", "Permitir")
    return s


def scr_permissions_unsigned():
    s = screen()
    permissions_head(s, "de Maria", C["silver"])
    for i, line in enumerate(["Não revisado pelo Pockon.", "Permita se confia no autor."]):
        mid(s, line, p(186) + i * p(22), 16, C["silver"])
    can(s, L.cx - p(88), p(233), "motion", "Sentir o movimento", D(2))
    pair(s, "Recusar", "Permitir")
    return s


def scr_level():
    s = screen()
    title_bar(s, "NÍVEL")
    level_dial(s, L.cx - p(94), p(76), p(188), 5, -3, C["paper"])
    s.ptext("4.2°", L.cx, p(276), D(4), C["paper"], "middle")
    return s


def scr_memory():
    s = screen()
    title_bar(s, "MEMÓRIA")
    return bars_list(s, [(n, u, t, C[c]) for n, u, t, c in MEMORY])


def scr_plugin_remove():
    s = screen()
    title_bar(s, "REMOVER?", back=False)
    art(s, "trash", p(84), D(6), C["red"])
    mid(s, "Dado", p(178), 22, C["paper"], 650)
    mid(s, "O que ele guardou também sai.", p(206), 16, C["silver"])
    pair(s, "Cancelar", "Remover", "danger")
    return s


def scr_plugin_app():
    s = screen()
    title_bar(s, "DADO")
    side = p(144)
    die(s, L.cx - side // 9 * 9 // 2, p(92), side, 5)
    one(s, "Jogar", w=p(190))
    return s


def scr_agent():
    s = screen()
    title_bar(s, "AGENTES")
    y = p(74) + (p(256) - p(74) - p(118)) // 2
    s.pixels(FACE, L.cx - 4 * D(5), y, D(5), C["paper"])
    mid(s, "Lodi", y + p(66), 22, C["paper"], 650)
    mid(s, "Braço direito", y + p(86), 14, C["silver"])
    mid(s, "Responde ao segurar para falar", y + p(110), 14, C["yellow"])
    one(s, "Trocar")
    return s


def scr_agent_list():
    s = screen()
    title_bar(s, "QUEM RESPONDE")
    for i, (name, role) in enumerate([("Pockon", "O assistente do Pockon"), ("Lodi", "Braço direito")]):
        y = p(74) + p(24) + i * p(67)
        x, w = L.span(y, y + L.touch)
        agent_row(s, x, y, w, L.touch, name, role, i == 1, F(14), F(16))
    button(s, L.cx - p(80), p(256), p(160), "Mais", "secondary")
    return s


def scr_agent_off():
    s = screen()
    title_bar(s, "AGENTES")
    y = p(74) + (p(256) - p(74)) // 3
    mid(s, "Falta conectar", y, 22, C["paper"], 650)
    for i, line in enumerate(["No painel, abra agentes.chat e aperte", "Conectar."]):
        mid(s, line, y + p(24) + p(20) * i, 16, C["silver"])
    one(s, "Tentar de novo")
    return s


def scr_power():
    s = screen()
    title_bar(s, "DESLIGAR?", back=False)
    art(s, "power", p(88), D(6), C["red"])
    mid(s, "O Pockon vai desligar.", p(192), 17, C["silver"])
    pair(s, "Cancelar", "Desligar", "danger")
    return s


def scr_limits():
    """A row per service, as on the square screen: the name and the number, a bar, when it renews."""
    s = screen()
    title_bar(s, "LIMITES")
    items = [("Claude Code", 72, "Renova às 14:00", C["orange"]), ("Codex", 35, "Renova amanhã às 09:00", C["yellow"]),
             ("Gemini", 92, "Renova em 40 min", C["red"])]
    return bars_list(s, items)


def scr_toast():
    s = scr_settings()
    toast(s, "Wi-Fi conectado", y=p(212))
    return s


SCREENS = [("01-face", scr_face), ("02-apps", scr_apps), ("02b-apps-grid", scr_apps_grid),
           ("02c-apps-list", scr_apps_list), ("02d-app-style", scr_app_style), ("04-settings", scr_settings), ("05-wifi", scr_wifi),
           ("05b-wifi-setup", scr_wifi_setup), ("05c-network", scr_network), ("06-brightness", scr_brightness), ("06b-volume", scr_volume),
           ("07-stopwatch", scr_stopwatch), ("08-timer", scr_timer), ("09-pomodoro", scr_pomodoro),
           ("10-notice", scr_notice), ("11-approval", scr_approval), ("12-listening", scr_listening),
           ("12a-talk", scr_talk), ("12b-talk-cancel", scr_talk_cancel), ("12c-thinking", scr_thinking), ("12d-reply", scr_reply),
           ("12e-talk-failed", scr_talk_failed), ("12f-talk-setup", scr_talk_setup),
           ("21-plugins", scr_plugins), ("21a-plugins-none", scr_plugins_none), ("21b-plugin", scr_plugin),
           ("21c-plugin-failed", scr_plugin_failed), ("21d-plugin-remove", scr_plugin_remove), ("21e-plugin-app", scr_plugin_app),
           ("21f-plugin-2", scr_plugin_2), ("21g-permissions", scr_permissions),
           ("21h-permissions-unsigned", scr_permissions_unsigned), ("21i-level", scr_level), ("23-memory", scr_memory),
           ("22-agent", scr_agent), ("22a-agent-list", scr_agent_list), ("22b-agent-off", scr_agent_off),
           ("24-work", scr_work), ("24a-works", lambda: scr_work(True)), ("24b-work-home", scr_work_home),
           ("24c-work-talk", scr_work_talk), ("24d-work-result", scr_work_result),
           ("13-power", scr_power), ("14-toast", scr_toast), ("15-update-found", scr_update_found),
           ("16-updating", scr_updating), ("17-limits", scr_limits), ("18-screen-time", scr_screen_time),
           ("19-auto-off", scr_auto_off), ("20-language", scr_language), ("20b-first-start", scr_first_start),
           ("20c-settings-en", scr_settings_en)]


def main():
    out, export = OUT / "round", EXPORT / "round"
    out.mkdir(parents=True, exist_ok=True)
    export.mkdir(parents=True, exist_ok=True)
    import keyboard  # it draws with this file's helpers
    tiles = []
    for name, fn in SCREENS + keyboard.SCREENS:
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
