"""How a screen adapts to its board, like a responsive site: every size comes from the screen's pixels, density and
shape, never from a number typed per board. The firmware follows the same rules (docs/design-system.md, Responsive).

Sizes are written for the reference screen (240 x 240 at 8.66 px/mm) and turned into each screen's pixels, so a thing
has the same size in millimetres on every board:
  px(n)    lengths and Inter's sizes: n times the density ratio, rounded
  dot(n)   one dot of pixel art or of the pixel font: a whole number of pixels, never more than a quarter smaller
  touch    the smallest target, 7 mm
  span()   the usable width between two heights: the whole screen less the margins or, on a round one, the chord"""
import json, math, pathlib

import tokens


class Layout:
    BASE = 8.66  # px/mm of the reference screen

    def __init__(self, name, w, h, px_per_mm, round=False):
        self.name, self.w, self.h, self.round, self.px_per_mm = name, w, h, round, px_per_mm
        self.k = px_per_mm / self.BASE
        self.m, self.gap = self.px(tokens.MARGIN), self.px(tokens.GAP)
        self.touch = max(self.px(tokens.TOUCH_MIN), math.ceil(7 * px_per_mm))
        self.cx, self.cy, self.r = w // 2, h // 2, min(w, h) // 2

    def px(self, n):
        return n if self.k == 1 else int(n * self.k + 0.5)

    font = px

    def dot(self, n):
        return n if self.k == 1 else max(1, math.ceil(n * self.k - 0.25))

    def span(self, y0, y1, inset=0):
        """(x, width) free between the heights y0 and y1, `inset` px further in than the margin."""
        if not self.round:
            return self.m + inset, self.w - 2 * (self.m + inset)
        far = max(abs(y0 - self.cy), abs(y1 - self.cy))
        half = int(math.sqrt(max(0, self.r * self.r - far * far))) - self.m - inset
        return self.cx - half, 2 * half


def board(path):
    """The layout of a board, from its board.json (width, height, density and shape of the panel)."""
    d = json.loads((pathlib.Path(__file__).resolve().parent.parent / "boards" / path / "board.json").read_text())
    s = d["screen"]
    return Layout(d["id"], s["width_px"], s["height_px"], s["px_per_mm"], s["round"])


REFERENCE = Layout("reference", tokens.SCREEN, tokens.SCREEN, Layout.BASE)
