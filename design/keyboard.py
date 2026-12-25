#!/usr/bin/env python3
"""A proposal, waiting for the owner's word: Wi-Fi set up on the round gadget itself, with a keyboard.

Ten keys do not fit in 7 mm each on a 1.75" circle, so the whole keyboard is one target: the finger lands anywhere on
it, the key under it grows over the finger, sliding corrects it, and lifting the finger types it. Every character a
Wi-Fi password may have is there (the 95 printable ones of ASCII). The phone stays as the other way.
The square board (240 x 240) goes on with the phone only.
Run: python3 design/keyboard.py. Output in design/out/keyboard/."""
import subprocess

import icons
from build import C, OUT, title_bar
from round import L, D, art, mid, p, rows_list, screen

SHIFT = ["....#....", "...###...", "..#####..", ".#######.", "...###...", "...###...", "...###...", ".........", "........."]
LOCKED = SHIFT[:7] + [".........", "...###..."]
ERASE = [".........", "..#######", ".##.###.#", "###..#..#", "####...##", "###..#..#", ".##.###.#", "..#######", "........."]
EYE = [".........", "..#####..", ".#.....#.", "#..###..#", "#..###..#", ".#.....#.", "..#####..", ".........", "........."]

icons.SYSTEM["phone"] = ["..#####..", "..#...#..", "..#...#..", "..#...#..", "..#...#..", "..#...#..", "..#####..", "..##.##..", "..#####.."]

PAGES = {
    "abc": ["qwertyuiop", "asdfghjkl", "zxcvbnm"],
    "ABC": ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"],
    "123": ["1234567890", "@#$%&*-+=", "!?.,_/:"],
    "#+=": ["()[]{}<>\\|", "'\"`~^;"],
}
TOP, KEY_H, GAP = 154, 62, 4  # of the first row, in the panel's pixels


def keys(page):
    """Every key: (what it says, what it is, x, y, w, h). Each row takes the width the circle has at its height."""
    out = []
    for r, chars in enumerate(PAGES[page] + ([""] if len(PAGES[page]) == 2 else [])):
        y = TOP + r * (KEY_H + GAP)
        x, w = L.span(y, y + KEY_H, -L.m + 6)
        n = max(len(chars), 9 if r < 2 else 0)
        side = 0 if r < 2 else 50
        kw = (w - 2 * side - (GAP if side else 0) * 2 - (n - 1) * GAP) / n if n else 0
        kw = min(kw, 46) if r < 2 else kw
        full = len(chars) * kw + (len(chars) - 1) * GAP
        x0 = L.cx - full / 2
        for i, ch in enumerate(chars):
            out.append((ch, "char", round(x0 + i * (kw + GAP)), y, round(kw), KEY_H))
        if side:
            out.append(("shift" if page in ("abc", "ABC") else "#+=" if page == "123" else "123", "side", x, y, side, KEY_H))
            out.append(("erase", "side", x + w - side, y, side, KEY_H))
    y = TOP + 3 * (KEY_H + GAP)
    x, w = L.span(y, y + KEY_H, -L.m + 6)
    out.append(("abc" if page in ("123", "#+=") else "123", "side", x, y, 66, KEY_H))
    out.append(("espaço", "space", x + 66 + GAP, y, w - 2 * (66 + GAP), KEY_H))
    out.append(("ok", "ok", x + w - 66, y, 66, KEY_H))
    return out


def scr_keyboard(page, typed, network="Casa", hidden=False, pressed=None, locked=False, ready=None, title=None):
    s = screen()
    s.pixels(icons.SYSTEM["back"], L.cx - 9, 12, D(2) - 1)
    s.text(title or f"Senha de {network}", L.cx, 56, L.font(14), C["silver"], 500, "middle")
    x, w = L.span(72, 136, 0)
    s.notched(x, 72, w, 64, C["graphite"], 6)
    shown = "•" * (len(typed) - 1) + typed[-1:] if hidden else typed
    cut = 14
    shown = shown if len(shown) <= cut else "…" + shown[-cut + 1:]
    s.text(shown, x + 18, 112, L.font(17), C["paper"], 600)
    if not typed:
        s.text("Digite a senha", x + 26, 112, L.font(16), C["dim"], 500)
        s.rect(x + 18, 90, 3, 28, C["yellow"])
    s.pixels(EYE, x + w - 18 - 27, 91, 3, C["silver"] if hidden else C["yellow"])
    ready = len(typed) >= 8 if ready is None else ready
    for label, kind, kx, ky, kw, kh in keys(page):
        bg, fg = C["graphite"], C["paper"]
        if kind == "side" or kind == "space":
            fg = C["silver"]
        if kind == "ok":
            bg, fg = (C["yellow"], C["lead"]) if ready else (C["graphite"], C["dim"])
        if label == "shift" and page == "ABC":
            bg, fg = C["raised"], C["yellow"]
        if label == pressed:
            bg = C["raised"]
        s.notched(kx, ky, kw, kh, bg, 3)
        rows = {"shift": LOCKED if locked else SHIFT, "erase": ERASE}.get(label) if kind == "side" else None
        if rows:
            s.pixels(rows, kx + (kw - 27) // 2, ky + (kh - 27) // 2, 3, fg)
        elif kind == "ok":
            s.pixels(icons.SYSTEM["check"], kx + (kw - 27) // 2, ky + (kh - 27) // 2, 3, fg)
        else:
            size = L.font(20) if kind == "char" else L.font(14)
            s.text(label, kx + kw // 2, ky + kh // 2 + (8 if kind == "char" else 6), size, fg, 600, "middle")
    if pressed:  # over the finger, drawn last
        _, _, kx, ky, kw, kh = next(k for k in keys(page) if k[0] == pressed)
        bw, bh = 84, 92
        bx, by = kx + kw // 2 - bw // 2, ky - bh - 6
        s.notched(bx - 4, by - 4, bw + 8, bh + 8, C["black"], 6)
        s.notched(bx, by, bw, bh, C["yellow"], 6)
        s.text(pressed, bx + bw // 2, by + bh // 2 + 18, L.font(38), C["lead"], 700, "middle")
    return s


def scr_networks():
    return rows_list("ADICIONAR", [dict(label="Casa", icon="wifi"), dict(label="Escritório", icon="wifi"),
                                   dict(label="Café Aberto", icon="wifi"), dict(label="Pelo celular", icon="phone")], 0, 6)


def scr_networks_end():
    return rows_list("ADICIONAR", [dict(label="Café Aberto", icon="wifi"), dict(label="Pelo celular", icon="phone"),
                                   dict(label="Outra rede", icon="plus"), dict(label="Procurar", icon="reset", chevron=False)], 2, 6)


def scr_looking():
    s = screen()
    title_bar(s, "ADICIONAR")
    art(s, "wifi-searching", p(88), D(6))
    mid(s, "Procurando redes…", p(178), 20, C["paper"], 650)
    return s


SCREENS = [("25-looking", scr_looking), ("25a-networks", scr_networks), ("25b-networks-end", scr_networks_end),
           ("25c-empty", lambda: scr_keyboard("abc", "")),
           ("25d-pressed", lambda: scr_keyboard("abc", "min", pressed="h")),
           ("25e-capitals", lambda: scr_keyboard("ABC", "Minhacasa", locked=True)),
           ("25f-numbers", lambda: scr_keyboard("123", "Minhacasa20")),
           ("25g-symbols", lambda: scr_keyboard("#+=", "Minhacasa2026", hidden=True)),
           ("25h-name", lambda: scr_keyboard("abc", "iPhone da Bia", title="Nome da rede"))]


def main():
    typed = {ch for page in PAGES.values() for row in page for ch in row} | {" "}
    missing = {chr(c) for c in range(32, 127)} - typed
    if missing:
        raise SystemExit(f"keyboard.py: no key for {sorted(missing)}")
    out = OUT / "keyboard"
    out.mkdir(parents=True, exist_ok=True)
    tiles = []
    for name, fn in SCREENS:
        svg, png, seen = out / f"{name}.svg", out / f"{name}.png", out / f"{name}-seen.png"
        svg.write_text(fn().svg())
        subprocess.run(["rsvg-convert", str(svg), "-o", str(png)], check=True)
        subprocess.run(["magick", str(png), "(", "-size", f"{L.w}x{L.h}", "xc:black", "-fill", "white", "-draw",
                        f"circle {L.cx - .5},{L.cy - .5} {L.cx - .5},0", ")", "-alpha", "off", "-compose", "CopyOpacity",
                        "-composite", str(seen)], check=True)
        tiles.append(str(seen))
    subprocess.run(["magick", "montage", *tiles, "-tile", "3x", "-geometry", "+20+20", "-background", "#3A3D44",
                    str(out / "keyboard.png")], check=True)
    small = min(k[4] for page in PAGES for k in keys(page) if k[1] == "char")
    print(f"{out / 'keyboard.png'}: the narrowest key is {small} px, {small / L.px_per_mm:.1f} mm")


if __name__ == "__main__":
    main()
