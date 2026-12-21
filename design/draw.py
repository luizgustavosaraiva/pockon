"""Small SVG drawing helpers shared by build.py: pixel art, pixel text, stepped corners, Inter text."""
import pixfont
from layout import REFERENCE
from tokens import COLOR

LETTER = {"d": COLOR["dim"], "s": COLOR["silver"], "y": COLOR["yellow"], "o": COLOR["orange"], "r": COLOR["red"],
          "k": COLOR["lead"], "g": COLOR["graphite"]}


class Svg:
    def __init__(self, w, h, bg=COLOR["black"], layout=REFERENCE):
        self.w, self.h, self.L, self.parts = w, h, layout, []
        self.grip = False  # the mark at the bottom: drag up to the apps (drawn last, over a list)
        if bg:
            self.rect(0, 0, w, h, bg)

    def rect(self, x, y, w, h, fill):
        self.parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}"/>')

    def notched(self, x, y, w, h, fill, notch=3):
        """A rectangle with pixel-stepped corners: `notch` px cut in one step (3) or two steps (6), a step being one
        pixel-art dot of the screen (3 px on the reference one)."""
        if notch <= 0:
            return self.rect(x, y, w, h, fill)
        s = self.L.dot(3)
        if notch >= 6:  # two steps
            self.rect(x + 2 * s, y, w - 4 * s, h, fill)
            self.rect(x + s, y + s, w - 2 * s, h - 2 * s, fill)
            self.rect(x, y + 2 * s, w, h - 4 * s, fill)
        else:
            self.rect(x + s, y, w - 2 * s, h, fill)
            self.rect(x, y + s, w, h - 2 * s, fill)

    def pixels(self, rows, x, y, dot, color=None):
        """Draws a pixel-art grid; '#' takes `color` (paper by default)."""
        fg = color or COLOR["paper"]
        for r, row in enumerate(rows):
            for c, ch in enumerate(row):
                if ch == ".":
                    continue
                self.rect(x + c * dot, y + r * dot, dot, dot, fg if ch == "#" else LETTER[ch])

    def ptext(self, text, x, y, dot, color=None, anchor="start"):
        """Pockon Pixel text with its cap top at y."""
        w = pixfont.width(text, dot)
        if anchor == "middle":
            x -= w // 2
        elif anchor == "end":
            x -= w
        for (rx, ry, rw, rh) in pixfont.rects(text, x, y, dot):
            self.rect(rx, ry, rw, rh, color or COLOR["paper"])
        return w

    def text(self, s, x, y, size, color=None, weight=500, anchor="start"):
        """Inter text; y is the baseline."""
        s = s.replace("&", "&amp;").replace("<", "&lt;")
        self.parts.append(f'<text x="{x}" y="{y}" font-family="Inter" font-size="{size}" font-weight="{weight}" '
                          f'fill="{color or COLOR["paper"]}" text-anchor="{anchor}">{s}</text>')

    def raw(self, s):
        self.parts.append(s)

    def svg(self):
        if self.grip:
            L, self.grip = self.L, False
            w, h = L.px(36), L.px(3)
            y = L.h - L.px(16 if L.round else 5)
            over = h if L.round else L.px(2)
            self.rect(L.w // 2 - w // 2 - h, y - over, w + 2 * h, L.h - y + h, COLOR["black"])
            self.rect(L.w // 2 - w // 2, y, w, h, COLOR["dim"])
        return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{self.w}" height="{self.h}" '
                f'viewBox="0 0 {self.w} {self.h}" shape-rendering="crispEdges">' + "".join(self.parts) + "</svg>\n")
