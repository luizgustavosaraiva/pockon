#!/usr/bin/env python3
"""Builds every Pockon logo file from one pixel grid, so each size is pixel perfect.

The mark is 8 cells wide and 10 cells tall. Every export uses a whole number of pixels per cell and no
anti-aliasing, so edges stay sharp at any size. Run: python3 assets/brand/build.py (needs rsvg-convert)."""
import pathlib, subprocess

HERE = pathlib.Path(__file__).resolve().parent

WHITE, YELLOW, ORANGE, RED, LEAD = "#F4F4F2", "#FFC20E", "#FF5A1F", "#E5241B", "#1A1B1E"

# Rows from top to bottom. P = the letter, 1/2/3 = the signal dots, from the one closest to the P outwards.
GRID = [
    "....1...",
    "......2.",
    "PPPPP...",
    "PPPPPP.3",
    "PP..PP..",
    "PP..PP..",
    "PPPPPP..",
    "PPPPP...",
    "PP......",
    "PP......",
]
W, H = len(GRID[0]), len(GRID)

# Integer scales: (canvas size, pixels per cell). The mark sits centered on whole pixels.
SIZES = [(16, 1), (32, 2), (48, 3), (64, 5), (128, 10), (180, 14), (192, 15), (256, 20), (512, 40), (1024, 80)]

VARIANTS = {
    # name: (letter color, dot colors, background or None for transparent)
    "logo-dark": (WHITE, (YELLOW, ORANGE, RED), None),    # main logo, for dark backgrounds
    "logo-light": (LEAD, (YELLOW, ORANGE, RED), None),    # for light backgrounds
    "icon": (WHITE, (YELLOW, ORANGE, RED), LEAD),          # app icon, avatar, favicon
}


def cells(letter, dots):
    for y, row in enumerate(GRID):
        for x, ch in enumerate(row):
            if ch == "P":
                yield x, y, letter
            elif ch in "123":
                yield x, y, dots[int(ch) - 1]


def svg(size, scale, letter, dots, background):
    ox, oy = (size - W * scale) // 2, (size - H * scale) // 2
    paths = {}
    for x, y, color in cells(letter, dots):
        paths.setdefault(color, []).append(f"M{ox + x * scale} {oy + y * scale}h{scale}v{scale}h-{scale}z")
    body = "".join(f'<path fill="{c}" d="{"".join(d)}"/>' for c, d in paths.items())
    bg = f'<rect width="{size}" height="{size}" fill="{background}"/>' if background else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {size} {size}" '
            f'shape-rendering="crispEdges">{bg}{body}</svg>\n')


def main():
    for name, (letter, dots, background) in VARIANTS.items():
        # The master SVG: one unit per cell, a one-cell margin on the long side, scales cleanly to any multiple of 12.
        (HERE / f"{name}.svg").write_text(svg(12, 1, letter, dots, background))
        for size, scale in SIZES:
            src = svg(size, scale, letter, dots, background)
            out = HERE / "png" / f"{name}-{size}.png"
            subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), "-o", str(out)], input=src.encode(), check=True)


if __name__ == "__main__":
    main()
