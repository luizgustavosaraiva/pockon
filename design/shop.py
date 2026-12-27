#!/usr/bin/env python3
"""Draws the pictures that the store shows of a plugin (docs/plugin-package.md) from pictures of the gadget's screen.

  design/shop.py plugins/tucano            store/banner.png, from round-1.png and the last round picture, or from the icon
  design/shop.py plugins/tucano --hero     store/hero.png too, for the store's highlight

It needs ImageMagick (`magick`). Who prefers can draw both by hand: only their size matters."""
import argparse, subprocess, sys, tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from draw import LETTER  # noqa: E402
from tokens import COLOR  # noqa: E402

RAISED, DIM = COLOR["raised"], COLOR["dim"]


def magick(*a):
    subprocess.run(["magick", *map(str, a)], check=True)


def device(screen, side, out):
    """The round gadget: its screen inside the case's two rings."""
    pad = round(side * 0.04)
    whole, mid = side + 2 * pad, (side + 2 * pad) / 2
    ring = lambda r: f"circle {mid},{mid} {mid},{mid - r}"
    magick("-size", f"{whole * 2}x{whole * 2}", "xc:none", "-scale", "100%", "-draw",
           f"scale 2,2 fill {DIM} {ring(mid - 1)} fill {RAISED} {ring(mid - pad * .3)} fill black {ring(side / 2)}", "-resize", f"{whole}x{whole}",
           "(", screen, "-resize", f"{side}x{side}", "(", "-size", f"{side}x{side}", "xc:black", "-fill", "white", "-draw",
           f"circle {side / 2},{side / 2} {side / 2},0", ")", "-alpha", "off", "-compose", "CopyOpacity", "-composite", ")",
           "-compose", "over", "-gravity", "center", "-composite", out)


def canvas(w, h, items, out):
    a = ["-size", f"{w}x{h}", "xc:black"]
    for picture, x, y in items:
        a += [picture, "-gravity", "NorthWest", "-geometry", f"{x:+d}{y:+d}", "-composite"]
    magick(*a, "-dither", "None", "-colors", "255", "-strip", "-define", "png:compression-level=9", out)


def icon(folder, side, out):
    png = folder / "icon.png"
    if png.exists():
        return magick(png, "-resize", f"{side}x{side}", out)
    rows = (folder / "icon.txt").read_text().split()
    colors = {**LETTER, "#": COLOR["paper"]}
    dot = side // len(rows)
    draw = " ".join(f"fill {colors[c]} rectangle {x * dot},{y * dot} {x * dot + dot - 1},{y * dot + dot - 1}"
                    for y, r in enumerate(rows) for x, c in enumerate(r) if c in colors)
    magick("-size", f"{len(rows[0]) * dot}x{len(rows) * dot}", "xc:none", "-draw", draw, out)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("folder", type=Path)
    p.add_argument("--hero", action="store_true")
    a = p.parse_args()
    store = a.folder / "store"
    screens = sorted(store.glob("round-*.png"))
    with tempfile.TemporaryDirectory() as tmp:
        t = Path(tmp)
        if len(screens) > 1:
            device(screens[0], 600, t / "a.png"), device(screens[-1], 600, t / "b.png")
            canvas(1200, 500, [(t / "a.png", 50, 40), (t / "b.png", 1200 - 50 - 648, 40)], store / "banner.png")
        else:
            icon(a.folder, 320, t / "i.png")
            canvas(1200, 500, [(t / "i.png", 440, 90)], store / "banner.png")
        if a.hero:
            device(screens[1], 480, t / "a.png"), device(screens[0], 560, t / "b.png")
            canvas(960, 640, [(t / "a.png", 0, 92), (t / "b.png", 320, 18)], store / "hero.png")


if __name__ == "__main__":
    main()
