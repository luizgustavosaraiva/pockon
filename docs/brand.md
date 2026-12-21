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

## Boot screen and sound

When the gadget turns on, the logo lights up on a black screen: first the white P, then the three signal dots, one
at a time, from the one closest to the P outwards (yellow, orange, red). Each dot plays one tone as it lights:
"tum, dan, dan", the last one higher. Those three tones are the sound of Pockon turning on.

- The three tones are short, and the third is higher than the second.
- The sequence must not delay the boot: it plays while the core starts, never in front of it.
- The tone pitches and the timing will be fixed when the boot screen is built; until then this is the reference.

## Images

| Image | File | Size | Where it shows |
|---|---|---|---|
| Logo | `assets/brand/logo.svg`, `logo-512.png` | square, 1024 to export | README, avatar, favicon, plugin store |
| Social preview (cover) | `assets/brand/social-preview.png` | 1280 × 640 | the card when someone shares the repository link (Settings → Social preview) |
| README hero | `assets/brand/hero.png` | 1600 × 600 | top of the README |

Keep the important content of the social preview inside the central 1200 × 600: some sites crop the edges.

### Prompts

Written in English because image models follow English best. Generate several, pick one, then redraw the logo as a
vector (SVG): a generated image is a starting point, not the final logo.

The logo plays with the name: **Pock**et + **on** (switched on), and the letter **P**. Four directions to try:

**Logo A: the P is the power button**

> Premium logo mark for "Pockon", an open-source pocket gadget for AI agents. A bold, geometric capital letter P
> whose round bowl is drawn as a power symbol: an open ring with a short vertical bar cutting into its top, and the
> bar continues straight down to become the stem of the P. So the mark reads as both "P" and "on". Rally yellow
> #FFC20E letter with a thin silver #C3C7CC inner bevel line, a small signal orange #FF5A1F notch where the bar meets
> the ring, like a lit indicator. Thick confident strokes, squared-off rounded terminals, perfectly balanced negative
> space, flat vector with crisp edges, centered on near-black #1A1B1E. Feels like a motorsport team badge or a premium
> power tool brand. Readable at 16 px. No gradients, no 3D, no extra text, no generic square.

**Logo B: the P is the gadget**

> Logo mark: the capital letter P formed by a tiny handheld gadget. The bowl of the P is the device's square screen,
> with rounded corners and a near-black #1A1B1E display; on the screen, two small rounded rectangles as friendly
> eyes, one of them a bright rally yellow #FFC20E and the other signal orange #FF5A1F, giving the device a face. The
> stem of the P is the device's grip, in rally yellow, with three tiny silver #C3C7CC grip lines and a small red
> #E5241B button on its side. Clean industrial design language, flat vector with one subtle highlight line, bold
> silhouette, centered on #1A1B1E, works as an app icon. No gradients, no extra text.

**Logo C: switched on in your pocket**

> Logo mark: a stylized jeans back pocket shape (a shield with a pointed bottom) in graphite #2A2C31 with dashed
> silver #C3C7CC stitching along its edge. A small square gadget peeks out of the pocket's top, its screen glowing
> rally yellow #FFC20E with a minimal power symbol cut out in near-black. A tiny signal orange #FF5A1F dot on the
> pocket like a rivet. Bold, simple shapes, flat vector, sporty and playful, centered on #1A1B1E, recognizable as a
> small icon. No gradients, no realistic fabric texture, no extra text.

**Logo D: the wordmark**

> Wordmark "pockon" in lowercase, a custom bold geometric sans-serif with squared-off rounded corners, paper white
> #F4F4F2. The first "o" is a tiny square screen with rounded corners, like the gadget seen from the front. The
> second "o", in "on", is a power symbol in rally yellow #FFC20E, as if the word is switching on. The dot of light on
> the power symbol in signal orange #FF5A1F. Tight, even letter spacing, strong horizontal rhythm, flat vector on
> near-black #1A1B1E, lots of empty space. Spell the word exactly: p-o-c-k-o-n.

Tips: generate each direction several times and ask for "logo sheet, 4 variations" to see options side by side. Ask
for the mark alone first; image models often misspell words, so the wordmark is usually redrawn by hand.

**Social preview (cover), 1280 × 640**

> Product banner, 2:1. On the left, large bold text "Pockon" in paper white with "on" in rally yellow #FFC20E, and
> under it a smaller line in silver #C3C7CC: "The open pocket gadget for AI agents". On the right, a photorealistic
> small square handheld device in matte near-black anodized aluminum (#1A1B1E) with silver chamfered edges, a rally
> yellow side button and a tiny signal orange knob, held at a slight three-quarter angle. Its screen shows a simple
> home screen: a large clock, a round yellow microphone button and two small round icons in orange and red. Studio
> lighting, soft reflections, dark graphite #2A2C31 background with a subtle grid, sporty and technical, like a
> motorsport instrument. No other text, no brand logos.

**README hero, 1600 × 600**

> Wide hero image, 8:3. Three small square handheld gadgets in a row, each a different development board in a matte
> near-black aluminum case, floating over a dark graphite #2A2C31 surface. Each screen shows a different app: an agent
> chat waiting for approval with a yellow "Approve" button, a voice conversation with an orange sound wave, a
> notification card with a small red status dot. Thin silver #C3C7CC lines connect the gadgets to a small cloud icon
> at the top, showing they talk to different AI platforms. Rally yellow #FFC20E is the only strong color, orange and
> red only in small details. Clean product render, sharp, no text except what is on the screens, no brand logos.
