# Brand

**English** · [Português](brand.pt-BR.md)

How Pockon looks: in the repository, on the gadget's own screens, in plugin stores and in anything the community
makes for it.

## Colors

| Name | Hex | Use |
|---|---|---|
| Lead | `#1A1B1E` | backgrounds: the gadget body, banners, the default screen background |
| Graphite | `#2A2C31` | raised surfaces: cards, tiles, panels on top of Lead |
| Rally yellow | `#FFC20E` | the brand color: the logo mark, the main action, the one thing to look at |
| Silver | `#C3C7CC` | finishing touches: borders, dividers, secondary text, metal details |
| Signal orange | `#FF5A1F` | highlights and accent text: links, selected items, short labels |
| Signal red | `#E5241B` | elements, not text: status dots, recording, errors, small shapes |
| Paper | `#F4F4F2` | body text on dark, and the light background when one is needed |

Contrast, measured with the WCAG formula:

| Color | on Lead | on Graphite | Text allowed |
|---|---|---|---|
| Paper | 15.6:1 | 12.7:1 | any size |
| Rally yellow | 10.6:1 | 8.6:1 | any size (and Lead on yellow, 10.6:1, for buttons) |
| Silver | 10.1:1 | 8.2:1 | any size |
| Signal orange | 5.5:1 | 4.5:1 | any size on Lead, large or bold on Graphite |
| Signal red | 3.8:1 | 3.1:1 | large text only: use it for shapes and status |

Rules:

- One yellow thing per screen or image. Yellow is the focus, not a decoration.
- Orange and red complement, never compete with the yellow: small parts, accents, status.
- Silver only for detail: lines, edges, the metal look. Never large flat areas.
- No gradients on the logo. Matte, solid colors, like painted metal and anodized aluminum.

## Logo

![The Pockon mark on its pixel grid](../assets/brand/grid-spec.png)

A white pixel P with three signal dots leaving its corner: the gadget's screen, switched **on**, in your **pock**et.
It is drawn on a grid of 8 × 10 cells, and every file is built from that grid by
[`assets/brand/build.py`](../assets/brand/build.py).

| File | Use |
|---|---|
| `assets/brand/logo-dark.svg` | the main logo, on dark backgrounds |
| `assets/brand/logo-light.svg` | on light backgrounds (the letter in Lead) |
| `assets/brand/icon.svg` | app icon, avatar, favicon (on Lead) |
| `assets/brand/png/<name>-<size>.png` | 16, 32, 48, 64, 128, 180, 192, 256, 512 and 1024 px |

Pixel-perfect rules:

- One cell is always a whole number of pixels. Scale by whole numbers only (×2, ×3, ...), never by 1.5.
- No anti-aliasing and no smoothing: resize with "nearest neighbor". Every exported PNG holds only the palette
  colors (`magick file.png -format %k info:` gives 5 or fewer).
- Never redraw the mark: change `GRID` in `build.py` and run it again.
- The dots always go yellow, orange, red, from the P outwards. Keep at least one cell of empty space around the mark.

## Boot screen and sound

When the gadget turns on, the logo lights up on a black screen: first the white P, then the three signal dots, one
at a time, from the one closest to the P outwards (yellow, orange, red). Each dot plays one tone as it lights:
"tum, dan, dan", the last one higher. Those three tones are the sound of Pockon turning on.

- The three tones are short, and the third is higher than the second.
- The sequence must not delay the boot: it plays while the core starts, never in front of it.
- The tones are G4, C5 and G5, 250 ms apart; the code is [`gadget/src/boot.c`](../gadget/src/boot.c).

Turning off is the same screen the other way round: the dots go out from the outside in (red, orange, yellow) with
the tones going down ("dan" high, "dan", "tum"), then the P goes out from the bottom up, and the screen goes dark.

## Images

| Image | File | Size | Where it shows |
|---|---|---|---|
| Logo | see [Logo](#logo) | 16 to 1024 | README, avatar, favicon, plugin store |
| Social preview (cover) | `assets/brand/social-preview.png` | 1280 × 640 | the card when someone shares the repository link (Settings → Social preview) |
| README hero | `assets/brand/hero.png` | 1600 × 600 | top of the README |

Keep the important content of the social preview inside the central 1200 × 600: some sites crop the edges.

### Prompts

Written in English because image models follow English best. Generate several and pick one. Never let a generator
draw the logo: place the real files from `assets/brand/` on top.

**Social preview (cover), 1280 × 640**

> Product banner, 2:1. Keep the left third completely empty, plain near-black #1A1B1E, for a logo to be placed later.
> On the right, a photorealistic small square handheld device in matte near-black anodized aluminum (#1A1B1E) with
> silver chamfered edges, a rally yellow side button and a tiny signal orange knob, held at a slight three-quarter
> angle. Its screen is black and shows a crisp pixel-art letter P in white with three small square pixels, yellow,
> orange and red, rising from its top-right corner like a signal. Studio
> lighting, soft reflections, dark graphite #2A2C31 background with a subtle grid, sporty and technical, like a
> motorsport instrument. No other text, no brand logos.

**README hero, 1600 × 600**

> Wide hero image, 8:3. Three small square handheld gadgets in a row, each a different development board in a matte
> near-black aluminum case, floating over a dark graphite #2A2C31 surface. Each screen shows a different app: an agent
> chat waiting for approval with a yellow "Approve" button, a voice conversation with an orange sound wave, a
> notification card with a small red status dot. Thin silver #C3C7CC lines connect the gadgets to a small cloud icon
> at the top, showing they talk to different AI platforms. Rally yellow #FFC20E is the only strong color, orange and
> red only in small details. Clean product render, sharp, no text except what is on the screens, no brand logos.
