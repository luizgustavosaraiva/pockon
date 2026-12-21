"""Pockon design tokens for the 240 x 240 screen. Every other file in design/ reads these."""

# Colors. The palette is docs/brand.md's; the three UI greys below it are new and only for the gadget's screens.
COLOR = {
    "lead": "#1A1B1E",      # the brand's dark: text on yellow, the knob of a switch, QR modules, sheets around screens
    "graphite": "#2A2C31",  # surfaces: tiles, rows, cards
    "raised": "#3A3D44",    # a pressed surface, the track of a switch or slider, dividers
    "dim": "#858A93",       # off icons, disabled text, hints (6.1:1 on black, 4.0:1 on graphite)
    "silver": "#C3C7CC",    # secondary text, values
    "paper": "#F4F4F2",     # text and icons
    "yellow": "#FFC20E",    # the one main action, focus, "on"
    "orange": "#FF5A1F",    # accents, selection, "searching"
    "red": "#E5241B",       # recording, errors, the destructive action (as a shape)
    "black": "#000000",     # the ground of every screen: an AMOLED pixel that is off; an LCD's darkest (decision #41)
}

SCREEN = 240         # the reference screen, 1.54" at 8.66 px/mm
DOT = 3              # one pixel-art dot on the reference screen: icons and the pixel font snap to it
TOUCH_MIN = 61       # 7 mm, the smallest touch target
MARGIN = 12          # screen edge to content
GAP = 12             # between tiles and cards
SPACE = [4, 8, 12, 16, 24]
NOTCH = [3, 6]       # pixel-stepped corners instead of round ones: 1 or 2 dots cut at each corner
STATUS_H = 24        # status bar
