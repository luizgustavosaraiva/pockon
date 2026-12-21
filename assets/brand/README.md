# Pockon logo

**English** · [Português](README.pt-BR.md)

This folder is the single source of the Pockon logo. Everything here is generated from one pixel grid in
[`build.py`](build.py), so the logo can always be rebuilt exactly, at any size.

![The mark on its grid](grid-spec.png)

## The idea

A white **P** drawn in pixels, like a letter on the gadget's own screen, with three small square dots leaving its
top-right corner like a signal: the gadget switched **on**, in your **pock**et. The dots go yellow, orange, red,
from the P outwards, and they are also the boot screen: each one lights with a tone (see
[Brand](../../docs/brand.md#boot-screen-and-sound)).

## The grid

The mark is **8 cells wide and 10 cells tall**. Columns are numbered 0 to 7 from the left, rows 0 to 9 from the
top. `P` is the letter, `1`, `2`, `3` are the dots, `.` is empty:

```
     0 1 2 3 4 5 6 7
 0   . . . . 1 . . .
 1   . . . . . . 2 .
 2   P P P P P . . .
 3   P P P P P P . 3
 4   P P . . P P . .
 5   P P . . P P . .
 6   P P P P P P . .
 7   P P P P P . . .
 8   P P . . . . . .
 9   P P . . . . . .
```

Cell by cell:

| Part | Cells (column, row) | Color |
|---|---|---|
| Stem | columns 0–1, rows 2–9 | Paper `#F4F4F2` |
| Top of the bowl | columns 2–4, row 2; columns 2–5, row 3 | Paper |
| Right side of the bowl | columns 4–5, rows 4–5 | Paper |
| Bottom of the bowl | columns 2–5, row 6; columns 2–4, row 7 | Paper |
| Counter (the hole) | columns 2–3, rows 4–5 | empty |
| Dot 1 | (4, 0) | Rally yellow `#FFC20E` |
| Dot 2 | (6, 1) | Signal orange `#FF5A1F` |
| Dot 3 | (7, 3) | Signal red `#E5241B` |

What makes it read as a P: the two cut corners of the bowl, (5, 2) and (5, 7), round the bowl like a pixel font; the
counter is a 2 × 2 square; the stem is 2 cells wide, the same as the bowl's walls. The dots climb in steps of one
row and two columns, then two rows and one column, so they curve away from the P like a wave.

## Building the files

```bash
python3 assets/brand/build.py     # needs rsvg-convert (librsvg)
```

| Output | What it is |
|---|---|
| `logo-dark.svg` | main logo, white P, for dark backgrounds |
| `logo-light.svg` | the P in Lead `#1A1B1E`, for light backgrounds |
| `icon.svg` | white P on a Lead square: app icon, avatar, favicon |
| `png/<name>-<size>.png` | each of the three at 16, 32, 48, 64, 128, 180, 192, 256, 512 and 1024 px |
| `grid-spec.png` | the picture at the top of this page |

The SVG masters use one unit per cell on a 12 × 12 canvas, so they scale cleanly to any multiple of 12. Each PNG
size picks a whole number of pixels per cell and centers the mark on whole pixels:

| Size | Pixels per cell | Mark | Margin (left/right, top/bottom) |
|---|---|---|---|
| 16 | 1 | 8 × 10 | 4, 3 |
| 32 | 2 | 16 × 20 | 8, 6 |
| 48 | 3 | 24 × 30 | 12, 9 |
| 64 | 5 | 40 × 50 | 12, 7 |
| 128 | 10 | 80 × 100 | 24, 14 |
| 180 | 14 | 112 × 140 | 34, 20 |
| 192 | 15 | 120 × 150 | 36, 21 |
| 256 | 20 | 160 × 200 | 48, 28 |
| 512 | 40 | 320 × 400 | 96, 56 |
| 1024 | 80 | 640 × 800 | 192, 112 |

## Banner and social preview

`python3 assets/brand/social.py` builds two images from the same parts (needs a C compiler, `rsvg-convert` and the
Inter font):

| File | Size | Where |
|---|---|---|
| `png/banner.png` | 1600 x 400 | The top of the README |
| `png/social.png` | 1280 x 640 | The image a link to the repository shows on social media and in chats. On GitHub: **Settings › General › Social preview › Edit › Upload an image** |

They use the mark's grid, the gadget's pixel font for the name, Inter for the sentence, the palette and a real
screen of the gadget, drawn by the firmware core (`gadget/tests/render_ui.c`). Run it again when the mark, the
palette or the home screen changes. The script's `SENTENCE` and `ADDRESS` hold the words.

## Rules

1. **Never redraw the logo by hand or with an image generator.** Change `GRID` in `build.py` and run it.
2. **Whole pixels only.** One cell is always 1, 2, 3... pixels. Never scale by 1.5 or any fraction.
3. **No smoothing.** When you resize a PNG, use nearest neighbor (`magick in.png -filter point -resize 400% out.png`).
4. **Check it.** A correct PNG holds only palette colors: `magick file.png -format %k info:` prints 5 or fewer.
5. **Keep the dot order and colors**: yellow, orange, red, from the P outwards.
6. **Leave space**: at least one empty cell around the mark, and never put it on yellow, orange or red.
7. **On light backgrounds** use `logo-light`; never put the white P on white.

## Making a new size

Add a `(canvas size, pixels per cell)` pair to `SIZES` in `build.py`. Pick the largest whole number of pixels per
cell for which the 10 rows take about 80% of the height (`size × 0.8 / 10`, rounded down to a whole number, or a rounder number just below it), then run the script.
