# Themes (study)

**English** · [Português](themes.pt-BR.md)

> **A study of 2027-01-01, asked by the owner. Nothing is decided, built or measured yet**, but where it says "measured".

The question: can the look of the whole Pockon change without touching the firmware? A theme of an anime, of a culture, all white, all
black, minimal, pixel art, 1 bit as on a Game Boy, 16 bits.

**It can, in layers.** Writing the whole system again in Lua is not worth it.

## What the owner wants (2027-01-01, it corrects the study below)

- A theme changes **all that is seen**: new icons, letters and menus, not only colors. As a program that changes much of a computer's
  interface.
- The system under it stays as it is: it is polished and saves battery. Only the visual part changes.
- So layer 2 is not only Home and the clock: it has the **menus** too. The theme draws in Lua, and the system in C goes on doing the work.

## How it is today

- The system's screens are in `gadget/src/ui.c`: 5,373 lines of C.
- Nearly all colors come from a table of ten, `pk_palette`, fixed in the firmware.
- Letters come from a set of 15 styles, `pk_fontset_t`; titles and icons, from drawn pixels.
- A plugin with `home:replace` can already be the Home screen.

## The layers

| Layer | What the person changes | How | Expected cost |
|---|---|---|---|
| 1. Theme package | Colors, letters, icons, sounds, background picture | Data only: the same screen in C reads other tables. No Lua | Next to none for colors; letters and pictures take flash |
| 2. Pieces in Lua | Home, clock, app grid, rest screen, animations | The theme draws the piece; if it fails, the system's comes back | That of a plugin in Lua: [measured](lua.md#what-it-costs) |
| 3. All in Lua | Every screen | Writing the 5,373 lines again | High, and risky: a bad theme would leave the person with no way out |

Recommendation: layer 1, then 2. Not 3.

**Always the system's**, at most with the theme's colors: permissions, updates, Wi-Fi, recovery and the way out of the theme. A theme
cannot imitate a permission request or trap the person.

## The examples

| Theme | Layer | Note |
|---|---|---|
| All white, all black, minimal | 1 | On the AMOLED screen, white uses more battery |
| 1 bit, Game Boy | 1 | The ten colors become 2 or 4 shades; danger and warning need another sign besides color |
| Pixel art, 16 bits | 1 and 2 | The screen already has 65,536 colors |
| A country, a culture | 1 and 2 | Background, icons, letters and sounds |
| An anime, a series | 1 and 2 | For their own use, the person decides. In the public store, other people's pictures and names need a license |

## What has to be solved

- The places of `ui.c` that do not follow the color table, and the contrast of each combination.
- A whole background picture takes 113 KiB at 240 x 240 and 424 KiB at 466 x 466, uncompressed. The cost of drawing it under everything has to be measured.
- Letters: the accents and symbols of all the system's languages, in 15 styles, for two screen densities.
- A letter of another width may cut texts: every screen has to be checked.
- How a theme enters the store, and how the person goes back to the original with one gesture, even when the screen is hard to read.

## The smallest first step

Changing only the table of ten colors, in the simulator, with three themes: white, Game Boy and a colorful one. It shows what breaks
before any format or store is designed.
