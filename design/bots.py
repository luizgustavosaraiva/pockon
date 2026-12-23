"""The agentes.chat plugin's bots, drawn for Pockon: a body in the agent's own colour, its eyes and what it wears.

Only the plugin uses them (docs/plugin-model.md): the core has no bot. A bot is a grid of 18 x 17 dots, its colour going from light
to deep in four steps mixed by a pattern, with no smoothing, so it is the same at any size."""

COLORS = {"sky": ("#8CC3FF", "#0063D1"), "indigo": ("#7D8BFF", "#3F4FD6"), "violet": ("#AE8CF7", "#6E45D1"),
          "rose": ("#F58AA6", "#C9406A"), "amber": ("#F3C25C", "#C07D0B"), "green": ("#5FCF8B", "#1F8A4C"),
          "teal": ("#4CD0C0", "#0F8F86"), "graphite": ("#9A9A95", "#4A4A47")}  # the platform's own names and values
W, H = 18, 17
BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]
INSET = [4, 2, 1, 1] + [0] * 9 + [0, 0, 1, 3]      # how much each row is cut on the right, and on the left at the top
EYES = {  # from the left eye's corner; the right one is 5 dots along
    "round": ["##", "##", "##", "##"], "wide": ["##", "##", "##", "##", "##"], "dots": ["##", "##"],
    "happy": [".##.", "#..#", "#..#"], "sleepy": ["#..#", ".##."], "closed": ["###"], "love": ["#.#", "###", ".#."]}
WHITE, STEEL, NIGHT = "#F4F4F2", "#C3C7CC", "#2A2C31"
WORN = {  # (first column, first row, rows): over the body, from its top left corner
    "headset": (-2, -3, ["......########........", "....ss........ss......", "...s............s.....", "..s..............s....",
                         ".s................s...", ".s................s...", ".s................s...", "ss................ss..",
                         "ss................ss..", "nss...............ss..", "nns..................", "nns..................",
                         "nn...................", ".n...................", ".nn..................", "..nnnss.............."]),
    "crown": (4, -4, ["y...y...y", "yy.yyy.yy", "yyyyyyyyy", "yryyoyyry"]),
    "antenna": (7, -5, [".rr.", "rrrr", ".rr.", ".ss.", ".ss."]),
}
INK = {"#": STEEL, "s": STEEL, "n": NIGHT, "y": "#FFC20E", "o": "#FF5A1F", "r": "#E5241B"}


def _mix(a, b, t):
    pa, pb = ([int(c[i:i + 2], 16) for i in (1, 3, 5)] for c in (a, b))
    return "#" + "".join(f"{round(x + (y - x) * t):02X}" for x, y in zip(pa, pb))


def bot(s, cx, top, dot, color="sky", eyes="round", worn=None, look=0):
    """`top` is the body's top: what it wears goes above. `look`: dots its eyes move to a side."""
    light, deep = COLORS[color]
    tones = [_mix(light, deep, i / 3) for i in range(4)]
    x0 = cx - W * dot // 2
    for r in range(H):
        left = INSET[r] if r < H // 2 else (1 if r == H - 1 else 0)
        run, tone = left, None
        for c in range(left, W - INSET[r] + 1):
            t = None
            if c < W - INSET[r]:
                v = (r * .85 + c * .15) / H * 3
                t = min(3, int(v) + (v % 1 * 16 > BAYER[r % 4][c % 4]))
            if t != tone:
                if tone is not None:
                    s.rect(x0 + run * dot, top + r * dot, (c - run) * dot, dot, tones[tone])
                run, tone = c, t
    e = EYES[eyes]
    w = len(e[0])
    for ex in (6 - w // 2, 12 - w // 2):
        s.pixels(e, x0 + (ex + look) * dot, top + (9 - len(e) // 2) * dot, dot, WHITE)
    if worn:
        ox, oy, rows = WORN[worn]
        for r, line in enumerate(rows):
            for c, ch in enumerate(line):
                if ch != ".":
                    s.rect(x0 + (ox + c) * dot, top + (oy + r) * dot, dot, dot, INK[ch])
