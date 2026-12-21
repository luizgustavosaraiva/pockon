#!/usr/bin/env python3
"""Builds the repository's banner and its social preview from the brand's own parts, so they never drift from them.

- banner.png (1600 x 400): the top of the README.
- social.png (1280 x 640): the image a link to the repository shows on social media and chats (GitHub: Settings >
  General > Social preview).

The parts: the mark's 8 x 10 grid (build.py), the gadget's pixel font (design/pixfont.py) for the name, Inter for
the sentence, the palette (design/tokens.py), and a real screen of the gadget, drawn by the firmware core itself
(gadget/tests/render_ui.c). Everything sits on whole pixels at whole scales: no blur.

Run: python3 assets/brand/social.py (needs a C compiler, rsvg-convert and the Inter font installed)."""
import base64, pathlib, struct, subprocess, sys, tempfile, zlib

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "design"))
sys.path.insert(0, str(HERE))
import pixfont  # noqa: E402
from build import GRID, LEAD, ORANGE, RED, WHITE, YELLOW  # noqa: E402

GRAPHITE, SILVER, DIM = "#2A2C31", "#C3C7CC", "#858A93"
SENTENCE = ["An open pocket gadget", "for AI agents."]
ADDRESS = "github.com/luizgustavosaraiva/pockon"


def mark(x, y, cell):
    """The logo's cells as SVG rectangles, its top-left at (x, y)."""
    colors = {"P": WHITE, "1": YELLOW, "2": ORANGE, "3": RED}
    return "".join(f'<rect x="{x + c * cell}" y="{y + r * cell}" width="{cell}" height="{cell}" fill="{colors[ch]}"/>'
                   for r, row in enumerate(GRID) for c, ch in enumerate(row) if ch != ".")


def pixel_text(text, x, y, dot, color):
    return "".join(f'<rect x="{a}" y="{b}" width="{w}" height="{h}" fill="{color}"/>'
                   for a, b, w, h in pixfont.rects(text, x, y, dot))


def notch(x, y, w, h, n, color):
    """A rectangle with the design system's stepped corners: two steps of n pixels."""
    pts = [(0, 2 * n), (n, 2 * n), (n, n), (2 * n, n), (2 * n, 0), (w - 2 * n, 0), (w - 2 * n, n), (w - n, n),
           (w - n, 2 * n), (w, 2 * n), (w, h - 2 * n), (w - n, h - 2 * n), (w - n, h - n), (w - 2 * n, h - n),
           (w - 2 * n, h), (2 * n, h), (2 * n, h - n), (n, h - n), (n, h - 2 * n), (0, h - 2 * n)]
    return f'<polygon fill="{color}" points="{" ".join(f"{x + a},{y + b}" for a, b in pts)}"/>'


def screen_png(name, scale):
    """A screen drawn by the firmware core, as a PNG at a whole scale (each pixel a scale x scale block)."""
    with tempfile.TemporaryDirectory() as tmp:
        exe = pathlib.Path(tmp) / "render_ui"
        g = ROOT / "gadget"
        subprocess.run(["cc", "-std=gnu11", "-O1", f"-I{g / 'include'}", g / "src/ui.c", g / "src/gfx.c",
                        g / "src/ui_assets.c", g / "tests/render_ui.c", "-o", exe], check=True)
        subprocess.run([exe, tmp], check=True, stdout=subprocess.DEVNULL)
        data = (pathlib.Path(tmp) / f"{name}.ppm").read_bytes()
    # P6 header: magic, width, height, max value, then RGB bytes.
    parts = data.split(maxsplit=4)
    w, h, rgb = int(parts[1]), int(parts[2]), parts[4]
    rows = []
    for y in range(h):
        line = b"".join(rgb[(y * w + x) * 3:(y * w + x) * 3 + 3] * scale for x in range(w))
        rows += [b"\0" + line] * scale
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    png = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w * scale, h * scale, 8, 2, 0, 0, 0))
           + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b""))
    return w * scale, h * scale, base64.b64encode(png).decode()


def svg(w, h, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" '
            f'shape-rendering="crispEdges"><rect width="{w}" height="{h}" fill="{LEAD}"/>{body}</svg>')


def words(lines, x, y, size, step, color, weight=500):
    return "".join(f'<text x="{x}" y="{y + i * step}" font-family="Inter" font-size="{size}" font-weight="{weight}" '
                   f'fill="{color}">{t}</text>' for i, t in enumerate(lines))


def social():
    """1280 x 640: the brand on the left, the gadget's real home screen on the right."""
    sw, sh, png = screen_png("home-card", 2)  # 480 x 480
    pad = 32
    dx, dy = 1280 - 80 - (sw + 2 * pad), (640 - (sh + 2 * pad)) // 2
    body = mark(80, 112, 14)  # 112 x 140
    body += pixel_text("POCKON", 80, 300, 12, WHITE)  # 7 dots tall: 84 px
    body += words(SENTENCE, 80, 448, 40, 52, SILVER)
    body += words([ADDRESS], 80, 560, 22, 0, DIM)
    body += notch(dx, dy, sw + 2 * pad, sh + 2 * pad, 6, GRAPHITE)
    body += f'<image x="{dx + pad}" y="{dy + pad}" width="{sw}" height="{sh}" href="data:image/png;base64,{png}"/>'
    return svg(1280, 640, body)


def banner():
    """1600 x 400: the mark, the name and the sentence on one line of sight."""
    body = mark(120, 100, 20)  # 160 x 200
    body += pixel_text("POCKON", 360, 108, 14, WHITE)  # 98 px tall
    body += words([" ".join(SENTENCE)], 362, 280, 44, 0, SILVER)
    return svg(1600, 400, body)


def main():
    for name, make in (("social", social), ("banner", banner)):
        out_svg = HERE / f"{name}.svg"
        out_svg.write_text(make())
        subprocess.run(["rsvg-convert", out_svg, "-o", HERE / "png" / f"{name}.png"], check=True)
        print(HERE / "png" / f"{name}.png")


if __name__ == "__main__":
    main()
