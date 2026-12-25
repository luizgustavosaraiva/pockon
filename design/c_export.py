#!/usr/bin/env python3
"""Writes the design system as C for the firmware: gadget/src/ui_assets.c and gadget/include/pockon/ui_assets.h.

The firmware draws from the same sources as the previews: the palette from tokens.py, the icons from icons.py, the
Pockon Pixel font from pixfont.py, and Inter rasterized at the sizes and weights the screens use, by the same renderer
(rsvg-convert) that draws the previews. Inter is drawn once per screen density among the boards (boards/*/*/board.json):
a new board with another density gets its own set of fonts by running this again. Run: python3 design/c_export.py (needs rsvg-convert and ImageMagick)."""
import json, pathlib, subprocess, tempfile

import icons, pixfont
from layout import Layout
from tokens import COLOR

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT_C = ROOT / "gadget" / "src" / "ui_assets.c"
OUT_H = ROOT / "gadget" / "include" / "pockon" / "ui_assets.h"

# Inter as the screens use it: (size px on the reference screen, weight). The firmware names them by that size on
# every board, f<size>_<weight> in a pk_fontset_t; each set holds them at its density's real size.
STYLES = [(12, 500), (14, 500), (14, 600), (15, 500), (15, 600), (15, 650), (16, 600), (17, 600), (18, 650),
          (19, 650), (22, 650)]
# Only the round layouts use these: a density with no round board points them at a near style, for no extra flash.
ROUND_STYLES = {(13, 600): (14, 600), (16, 500): (16, 600), (17, 500): (17, 600), (38, 700): (22, 650)}
CHARS = [chr(c) for c in range(32, 127)] + list("ÁÀÂÃÉÊÍÓÔÕÚÇáàâãéêíóôõúçü…·×°–")
PALETTE = list(COLOR)  # index order of the palette in C
LETTER = {"#": None, "d": "dim", "s": "silver", "y": "yellow", "o": "orange", "r": "red", "k": "lead", "g": "graphite"}


def densities():
    """{density ratio x 100: (Layout, any round board)} of the boards."""
    out = {}
    for f in sorted((ROOT / "boards").glob("*/*/board.json")):
        b = json.loads(f.read_text())
        sc = b["screen"]
        L = Layout(b["id"], sc["width_px"], sc["height_px"], sc["px_per_mm"], sc["round"])
        key = round(L.k * 100)
        out[key] = (L, sc["round"] or key in out and out[key][1])
    return out


def rgb565(hexv):
    r, g, b = int(hexv[1:3], 16), int(hexv[3:5], 16), int(hexv[5:7], 16)
    return ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)


def esc(ch):
    return ch.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def render_alpha(svg_text, w, h, tmp):
    """Renders an SVG and returns its alpha as rows of 0..255."""
    src, png = tmp / "g.svg", tmp / "g.png"
    src.write_text(svg_text)
    subprocess.run(["rsvg-convert", str(src), "-o", str(png)], check=True)
    raw = subprocess.run(["magick", str(png), "-alpha", "extract", "-depth", "8", "gray:-"], check=True,
                         capture_output=True).stdout
    assert len(raw) == w * h, (len(raw), w, h)
    return [raw[y * w:(y + 1) * w] for y in range(h)]


def ink_box(rows, y0, y1):
    xs, ys = [], []
    for y in range(y0, y1):
        r = rows[y]
        for x, a in enumerate(r):
            if a:
                xs.append(x)
                ys.append(y)
    if not xs:
        return None
    return min(xs), min(ys), max(xs) + 1, max(ys) + 1


def rasterize(size, weight, tmp):
    """Each glyph's bitmap (4-bit alpha), its offset from the pen and baseline, and its advance in 1/16 px."""
    rh, cw, x0 = size * 3, size * 16, size
    base = lambda i: i * rh + size * 2
    head = f'<svg xmlns="http://www.w3.org/2000/svg" width="{cw}" height="{rh * len(CHARS)}">'
    font = f'font-family="Inter" font-size="{size}" font-weight="{weight}" fill="#fff" xml:space="preserve"'
    glyphs = render_alpha(head + "".join(
        f'<text x="{x0}" y="{base(i)}" {font}>{esc(c)}</text>' for i, c in enumerate(CHARS)) + "</svg>",
        cw, rh * len(CHARS), tmp)
    # Advance: a bar, then the glyph ten times, ending at the right edge; the bar's ink moves left by 10 advances.
    end = cw - size
    lone = render_alpha(head + f'<text x="{end}" y="{base(0)}" text-anchor="end" {font}>|</text></svg>', cw,
                        rh * len(CHARS), tmp)
    bar_left = ink_box(lone, 0, rh)[0]
    tens = render_alpha(head + "".join(
        f'<text x="{end}" y="{base(i)}" text-anchor="end" {font}>|{esc(c * 10)}</text>' for i, c in
        enumerate(CHARS)) + "</svg>", cw, rh * len(CHARS), tmp)
    out = []
    for i, c in enumerate(CHARS):
        row_left = min(x for y in range(i * rh, (i + 1) * rh) for x, a in enumerate(tens[y]) if a)
        adv16 = round((bar_left - row_left) * 16 / 10)
        box = ink_box(glyphs, i * rh, (i + 1) * rh)
        if not box:
            out.append((c, adv16, 0, 0, 0, 0, b""))
            continue
        bx0, by0, bx1, by1 = box
        nib = []
        for y in range(by0, by1):
            nib.extend((glyphs[y][x] * 15 + 127) // 255 for x in range(bx0, bx1))
        if len(nib) % 2:
            nib.append(0)
        data = bytes((nib[k] << 4) | nib[k + 1] for k in range(0, len(nib), 2))
        out.append((c, adv16, bx0 - x0, by0 - base(i), bx1 - bx0, by1 - by0, data))
    return out


def c_bytes(data):
    return ",".join(str(b) for b in data)


def main():
    h, c = [], []
    h += ["// Generated by design/c_export.py from the design system. Do not edit: change design/ and run it again.",
          "#pragma once", "#include <stdint.h>", "", "// Palette, in RGB565.", "enum {"]
    h += [f"  PK_{name.upper()}," for name in PALETTE] + ["  PK_COLORS", "};"]
    h += ["extern const uint16_t pk_palette[PK_COLORS];", "",
          "// Pixel art: rows of characters, as in design/icons.py ('.' empty, '#' the drawing's color, letters pick a",
          "// palette color: d dim, s silver, y yellow, o orange, r red, k lead, g graphite).",
          "typedef struct { const char *name; uint8_t w, h; const char *const *rows; } pk_art_t;",
          "extern const pk_art_t pk_icons[];  // system icons, 9 x 9", "extern const int pk_icon_count;",
          "extern const pk_art_t pk_apps[];   // app icons, 16 x 16", "extern const int pk_app_count;",
          "extern const pk_art_t pk_logo;     // 8 x 10", "",
          "// Pockon Pixel: 5 x 7 caps (width from the rows); top is the first row from the cap top (-2 for accents).",
          "typedef struct { uint32_t cp; int8_t top; uint8_t h; const char *const *rows; } pk_pixglyph_t;",
          "extern const pk_pixglyph_t pk_pixfont[];", "extern const int pk_pixfont_count;", "",
          "// Inter, rasterized: 4-bit alpha, two pixels a byte, high nibble first.",
          "typedef struct { uint32_t cp; uint16_t adv16; int8_t x, y; uint8_t w, h; uint32_t off; } pk_glyph_t;",
          "typedef struct { uint8_t size; uint16_t weight; uint16_t count; const pk_glyph_t *glyphs;",
          "                 const uint8_t *bits; } pk_font_t;"]
    c += ['// Generated by design/c_export.py. Do not edit.', '#include "pockon/ui_assets.h"', "",
          "const uint16_t pk_palette[PK_COLORS] = {" + ", ".join(
              f"0x{rgb565(COLOR[n]):04X}" for n in PALETTE) + "};", ""]

    def art(prefix, name, rows):
        ident = f"{prefix}_{name.replace('-', '_')}"
        c.append(f"static const char *const {ident}[] = {{" + ", ".join(f'"{r}"' for r in rows) + "};")
        return f'{{"{name}", {len(rows[0])}, {len(rows)}, {ident}}}'

    entries = [art("ic", n, r) for n, r in icons.SYSTEM.items()]
    c += [f"const pk_art_t pk_icons[] = {{{', '.join(entries)}}};", f"const int pk_icon_count = {len(entries)};"]
    entries = [art("app", n, r) for n, r in icons.APPS.items()]
    c += [f"const pk_art_t pk_apps[] = {{{', '.join(entries)}}};", f"const int pk_app_count = {len(entries)};"]
    c += [f"const pk_art_t pk_logo = {art('art', 'logo', icons.LOGO)};", ""]

    pg = []
    chars = sorted(set(pixfont.G) | set(pixfont.ACCENTED) | {"Ç"}, key=ord)
    for i, ch in enumerate(chars):
        rows, w = pixfont.glyph(ch)
        top, bottom = min(rows), max(rows)
        full = [rows.get(r, "." * w) for r in range(top, bottom + 1)]
        ident = f"pf_{i}"
        c.append(f"static const char *const {ident}[] = {{" + ", ".join(f'"{r}"' for r in full) + "};")
        pg.append(f"{{{ord(ch)}, {top}, {len(full)}, {ident}}}")
    c += [f"const pk_pixglyph_t pk_pixfont[] = {{{', '.join(pg)}}};", f"const int pk_pixfont_count = {len(pg)};", ""]

    styles = sorted(STYLES + list(ROUND_STYLES))
    h += ["", "// Every Inter style of the screens at one screen density. Named by the size on the reference screen: f17_600 is",
          "// 17 px there and 21 px on a panel 1.21 times as dense. The linker keeps only the set the board points at.",
          "typedef struct { const pk_font_t *" + ", *".join(f"f{z}_{w}" for z, w in styles) + "; } pk_fontset_t;"]
    with tempfile.TemporaryDirectory() as td:
        for key, (L, any_round) in sorted(densities().items()):
            total, names = 0, {}
            for size, weight in STYLES + (list(ROUND_STYLES) if any_round else []):
                name = f"font{key}_{size}_{weight}"
                gl = rasterize(L.font(size), weight, pathlib.Path(td))
                bits, table, off = bytearray(), [], 0
                for (ch, adv, x, y, w, hh, data) in sorted(gl, key=lambda g: ord(g[0])):
                    table.append(f"{{{ord(ch)}, {adv}, {x}, {y}, {w}, {hh}, {off}}}")
                    bits += data
                    off += len(data)
                c += [f"static const pk_glyph_t {name}_g[] = {{{', '.join(table)}}};",
                      f"static const uint8_t {name}_b[] = {{{c_bytes(bits)}}};",
                      f"static const pk_font_t {name} = {{{L.font(size)}, {weight}, {len(table)}, {name}_g, {name}_b}};", ""]
                names[size, weight] = name
                total += len(bits) + 16 * len(table)
            for st, near in ROUND_STYLES.items():
                names.setdefault(st, names[near])
            c += [f"const pk_fontset_t pk_fonts_{key} = {{" + ", ".join(f".f{z}_{w} = &{names[z, w]}" for z, w in styles)
                  + "};", ""]
            h.append(f"extern const pk_fontset_t pk_fonts_{key};  // {L.px_per_mm:g} px/mm")
            print(f"pk_fonts_{key}: {total // 1024} KiB")
    OUT_H.write_text("\n".join(h) + "\n")
    OUT_C.write_text("\n".join(c) + "\n")
    print(f"{OUT_C.relative_to(ROOT)}: {OUT_C.stat().st_size // 1024} KiB of source")


if __name__ == "__main__":
    main()
