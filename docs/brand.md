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

**Logo**

> Minimal flat vector logo for an open-source pocket gadget for AI agents called "Pockon". The mark is a small
> rounded-square device seen from the front, with a thick bezel and a screen that shows a single bright dot, like an
> eye or a status light, slightly off center. Colors: rally yellow #FFC20E for the device, near-black lead #1A1B1E for
> the screen, a tiny signal orange #FF5A1F dot. Bold geometric shapes, even stroke weight, no gradients, no shadows, no
> text, centered on a plain #1A1B1E background, readable at 16 pixels, icon style like a car badge or a tool brand.

**Logo with the name**

> Horizontal logotype for "Pockon": the same rounded-square device mark on the left, the word "Pockon" on the right in
> a bold geometric sans-serif with slightly squared rounded corners, letters in paper white #F4F4F2 with the "on"
> in rally yellow #FFC20E. Flat vector, solid colors, no gradients, on a near-black #1A1B1E background, lots of empty
> space around it.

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
