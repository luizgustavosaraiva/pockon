# The site's 3D

**English** · [Português](site-3d.pt-BR.md)

How the gadgets that turn on [pockon.com](https://pockon.com) are made, so that anyone can redo them or add a board.

## English images

From `site/`, run `bun 3d/english.ts` to rebuild the English stills from the packed films. It uses the same Home screens in the design system as the Portuguese stills, with the date and Focus label from the gadget catalog. No Blender render is needed. Run `bun share.ts` to refresh the static sharing pictures, then `bun build.ts`. For `img/panel-en.webp`, capture Brain › Lists and notes in English with sample data only, at 390 CSS pixels wide and double resolution.

## In one paragraph

Each board is a model that a script builds in Blender, from the maker's size drawing and photos. Blender renders it frame by frame **with the screen off**, on a transparent background, and writes down where the glass is in each frame. The page shows those frames as the person scrolls, and lays over the glass a **live screen**: the gadget's own interface, compiled for the browser. Nothing on the screen is a drawing made for the site.

## The parts

| File | What it does |
|---|---|
| `site/3d/round.py` | The model of the Waveshare ESP32-S3-Touch-AMOLED-1.75C, with the materials both use |
| `site/3d/square.py` | The model of the Waveshare ESP32-S3-Touch-LCD-1.54 |
| `site/3d/scroll.py` | Lights, camera and movement: `take` (the home page, 288 frames, where the gadget opens and the plugin falls into place), `round` and `square` (a turn of each board, 48 frames) |
| `site/3d/pack.ts` | Turns the frames into the WebP files in `site/film/`, and makes the still pictures in `site/img/` |
| `site/gadget/web.c`, `build.sh` | The gadget's interface for the browser (`pockon.wasm`) |
| `site/src/gadget.ts` | Shows the frames and lays the live screen on the glass |

## Making it again

It was made with Blender 5.3.1 and a graphics card that has OptiX. From `site/`:

```sh
for t in take round square; do
  blender -b --disable-autoexec --python-exit-code 1 -P 3d/scroll.py -- $t --out <folder> --size 1440 --spp 64
done
bun 3d/pack.ts <folder>
```

- To look at a few frames first: `--size 640 --spp 24 --only 0,50,106`.
- A frame that is already in the folder is skipped, so a render that stopped goes on from there. `--again` makes them anew.
- Only one render at a time, with nothing else heavy on the graphics card.
- The rendered PNGs stay out of the repository. The packed files in `site/film/` go in.

## Adding a board

1. **Gather** the size drawing (width, height, depth, corners, the glass and the part that lights up) and photos of the front, the back and the sides with buttons and connectors.
2. **Model** it in a file of its own, like `square.py`: 1 unit is 10 mm, the screen faces +Z, its top is +Y, and `build()` returns the parent of all the parts. The glass is a part apart, black.
3. **Check** some frames beside the photos before the whole render: the proportion of the glass, the corners, and which side each button is on.
4. **Name** it in `scroll.py` (its turn, its lights) and in `pack.ts`, then render and pack.
5. **List** it in `site/boards.ts`, with its texts in `site/src/texts.en.json` and `site/src/texts.pt-BR.json`.
6. The owner approves the pictures, then `site/deploy.sh`.

The Spotpear ESP32-S3-AI-1.54-MUMA has no model yet: it waits for photos. Its screen has the same 240 by 240 pixels as the Waveshare 1.54, so the live screen is the same one.

## What was learned

- The screen is rendered off and laid on later: a new version of the interface asks for no new render.
- The buttons of the Waveshare 1.54 are on top, not at the side. Look at the photos, do not guess.
- Both boards are seen from the same distance, so their sizes compare truly.
- One file for each take, with the frames one after the other, lets the first show while the others arrive. Phones get a smaller one (720 px).
