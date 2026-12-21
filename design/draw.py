"""Small SVG drawing helpers shared by build.py: pixel art, pixel text, stepped corners, Inter text."""
import pixfont
from tokens import COLOR

LETTER = {"d": COLOR["dim"], "s": COLOR["silver"], "y": COLOR["yellow"], "o": COLOR["orange"], "r": COLOR["red"],
          "k": COLOR["lead"], "g": COLOR["graphite"]}


class Svg:
    def __init__(self, w, h, bg=COLOR["black"]):
        self.w, self.h, self.parts = w, h, []
        if bg:
            self.rect(0, 0, w, h, bg)

    def rect(self, x, y, w, h, fill):
        self.parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}"/>')

    def notched(self, x, y, w, h, fill, notch=3):
        """A rectangle with pixel-stepped corners: `notch` px cut in one step (3) or two steps (6)."""
        if notch <= 0:
            return self.rect(x, y, w, h, fill)
        s = 3 if notch >= 6 else notch
        if notch >= 6:  # two steps: 6 px then 3 px in
            self.rect(x + 6, y, w - 12, h, fill)
            self.rect(x + 3, y + 3, w - 6, h - 6, fill)
            self.rect(x, y + 6, w, h - 12, fill)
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
        return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{self.w}" height="{self.h}" '
                f'viewBox="0 0 {self.w} {self.h}" shape-rendering="crispEdges">' + "".join(self.parts) + "</svg>\n")
