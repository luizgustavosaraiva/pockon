#!/usr/bin/env python3
"""Carries the design system into the service's web app (service/web), so the dashboard looks like the gadget.

Writes, from tokens.py, pixfont.py and icons.py:
  service/web/src/design/theme.css  the palette as Tailwind theme colors and as shadcn's variables (one dark theme,
                                    as on the gadget), and the pixel-stepped corners as the `notch` utilities
  service/web/public/favicon.svg    the logo
  service/web/src/design/pixel.json the Pockon Pixel glyphs, the system and app icons and the logo, as rows of dots,
                                    drawn by the app's <PixelText>, <PixelIcon> and <Logo>

Run: python3 design/dashboard.py  (CI checks that the committed files match)"""
import json, pathlib

import icons
import pixfont
from draw import LETTER, Svg
from tokens import COLOR, NOTCH

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "service" / "web" / "src" / "design"

# shadcn's variables, each one a color of the palette: the components keep their behavior and take our look.
SHADCN = {
    "background": "lead", "foreground": "paper",
    "card": "graphite", "card-foreground": "paper",
    "popover": "graphite", "popover-foreground": "paper",
    "primary": "yellow", "primary-foreground": "lead",
    "secondary": "raised", "secondary-foreground": "paper",
    "muted": "graphite", "muted-foreground": "silver",
    "accent": "raised", "accent-foreground": "paper",
    "destructive": "red", "destructive-foreground": "paper",
    "border": "raised", "input": "raised", "ring": "yellow",
    "chart-1": "yellow", "chart-2": "orange", "chart-3": "red", "chart-4": "silver", "chart-5": "dim",
    "sidebar": "lead", "sidebar-foreground": "paper", "sidebar-primary": "yellow",
    "sidebar-primary-foreground": "lead", "sidebar-accent": "graphite", "sidebar-accent-foreground": "paper",
    "sidebar-border": "graphite", "sidebar-ring": "yellow",
}

# Every character the dashboard may write in Pockon Pixel: titles are short and in capitals.
CHARS = ("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,:;!?-+/%()'\"#&_<>=*@"
         + "ÁÀÂÃÉÊÍÓÔÕÚÇ")


def notch(depth, step):
    """A clip-path polygon with each corner cut as a staircase of `step` px, `depth` px deep: the gadget's corners."""
    stair = [(0, depth)]  # top left, from the left edge to the top edge: (0,6) (3,6) (3,3) (6,3) (6,0)
    x, y = 0, depth
    while y > 0:
        x += step
        stair.append((x, y))
        y -= step
        stair.append((x, y))

    def at(x, y, right, bottom):
        xs = (f"calc(100% - {x}px)" if x else "100%") if right else f"{x}px"
        ys = (f"calc(100% - {y}px)" if y else "100%") if bottom else f"{y}px"
        return f"{xs} {ys}"

    pts = [at(x, y, False, False) for x, y in stair]
    pts += [at(x, y, True, False) for x, y in reversed(stair)]
    pts += [at(x, y, True, True) for x, y in stair]
    pts += [at(x, y, False, True) for x, y in reversed(stair)]
    return "polygon(" + ", ".join(pts) + ")"


def theme_css():
    lines = ["/* Made by design/dashboard.py from design/tokens.py: change the tokens, not this file. */", ""]
    lines.append("@theme inline {")
    for k in COLOR:
        lines.append(f"  --color-{k}: var(--pk-{k});")
    for k in SHADCN:
        lines.append(f"  --color-{k}: var(--{k});")
    lines.append("  --font-sans: \"Inter Variable\", Inter, system-ui, sans-serif;")
    lines.append("  --radius-sm: 0px;\n  --radius-md: 0px;\n  --radius-lg: 0px;\n  --radius-xl: 0px;")
    lines.append("}")
    lines.append("")
    lines.append(":root {")
    for k, v in COLOR.items():
        lines.append(f"  --pk-{k}: {v};")
    for k, v in SHADCN.items():
        lines.append(f"  --{k}: var(--pk-{v});")
    lines.append("  --radius: 0px;")
    lines.append("  color-scheme: dark;")
    lines.append("}")
    lines.append("")
    small, big = NOTCH
    lines.append("/* Pixel corners, as on the gadget: 1 or 2 dots of 3 px cut at each corner. */")
    lines.append(f"@utility notch {{ clip-path: {notch(big, 3)}; }}")
    lines.append(f"@utility notch-sm {{ clip-path: {notch(small, 3)}; }}")
    return "\n".join(lines) + "\n"


def pixel_json():
    glyphs = {}
    for ch in CHARS:
        rows, w = pixfont.glyph(ch)
        glyphs[ch] = {"w": w, "rows": {str(k): v for k, v in rows.items()}}
    return {
        "colors": {k: v for k, v in LETTER.items()},
        "glyphs": glyphs,
        "icons": icons.SYSTEM | icons.DASHBOARD,
        "apps": icons.APPS,
        "logo": icons.LOGO,
    }


def favicon():
    rows, dot = icons.LOGO, 4
    w, h = len(rows[0]) * dot, len(rows) * dot
    side = max(w, h) + 2 * dot
    s = Svg(side, side, COLOR["lead"])
    s.pixels(rows, (side - w) // 2, (side - h) // 2, dot)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{side}" height="{side}" viewBox="0 0 {side} {side}" '
            f'shape-rendering="crispEdges">{"".join(s.parts)}</svg>\n')


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    pub = ROOT / "service" / "web" / "public"
    pub.mkdir(parents=True, exist_ok=True)
    (pub / "favicon.svg").write_text(favicon())
    (OUT / "theme.css").write_text(theme_css())
    (OUT / "pixel.json").write_text(json.dumps(pixel_json(), ensure_ascii=False, separators=(",", ":")) + "\n")
    for f in ("theme.css", "pixel.json"):
        p = OUT / f
        print(f"{p.relative_to(ROOT)}: {p.stat().st_size / 1024:.1f} KiB")


if __name__ == "__main__":
    main()
