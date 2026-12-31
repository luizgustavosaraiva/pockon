# Design system

**English** · [Português](design-system.pt-BR.md)

Pockon's screens have their own look, drawn in pixel art like the logo. This page records how that look is made, so
nobody has to guess it again: the rules, the sources, and how to add an icon, a component or a screen. Version 1,
approved on 2026-12-21, for the 240 × 240 screen (1.54", 8.66 px per mm). The same day the round 466 × 466 screens
(AMOLED 1.75", 10.48 px per mm) and the [responsive rules](#responsive) were approved too, on the gadget in hand.

![All the reference screens](../design/preview/board-screens.png)

## Where it lives

Everything is generated from four small Python files in [`design/`](../design). The firmware will read the same
sources, so a screen in a preview is the screen on the gadget, pixel for pixel.

| File | What it holds |
|---|---|
| [`tokens.py`](../design/tokens.py) | colors, the 3 px dot, spacing steps, the 61 px touch minimum, corner steps |
| [`pixfont.py`](../design/pixfont.py) | Pockon Pixel, the 5 × 7 font: capitals, digits, punctuation and Portuguese accents |
| [`icons.py`](../design/icons.py) | 60 system icons (9 × 9) and 9 app icons (16 × 16), plus the logo as the assistant's icon |
| [`draw.py`](../design/draw.py) | the drawing helpers: pixel grids, pixel text, stepped corners, Inter text |
| [`build.py`](../design/build.py) | the components and the reference screens, and the sheets |
| [`layout.py`](../design/layout.py) | how a screen adapts to its board: density, touch, the width free inside a circle ([Responsive](#responsive)) |
| [`round.py`](../design/round.py) | the reference screens on a round panel, from the same components |
| [`chat.py`](../design/chat.py), [`bots.py`](../design/bots.py) | the agentes.chat plugin's screens on both boards, with the agents drawn by the plugin's own code |
| [`firmware.py`](../design/firmware.py) | every screen as the firmware itself draws it, on both shapes ([below](#what-the-firmware-draws)) |
| [`artifact.py`](../design/artifact.py) | keeps the page on claude.ai a copy of this folder: its texts are in `design/artifact/`, and CI fails when a design changes and the page is left behind |
| [`pages/round/`](../design/pages/round) | the page the round screens were approved on |
| [`gestures.py`](../design/gestures.py) | the quick access and the edge gestures, on both shapes |
| [`web.py`](../design/web.py) + [`setup.template.html`](../design/setup.template.html) | the setup page the gadget serves ([setup page](setup-page.md)) |

Build: `python3 design/build.py` (needs `rsvg-convert` and ImageMagick) writes every screen to `design/out/` at its real
size and at 2× (each pixel doubled, never smoothed), and the sheets. `python3 design/web.py` writes
`gadget/web/setup.html`. [`design/export/`](../design/export) holds every icon, screen and sheet as SVG (one square
per pixel, so it opens editable in Figma, Penpot or Paper) and an icon sprite sheet; it is generated, never edited.
The images in [`design/preview/`](../design/preview) are copies kept for these docs.

## The rules

1. **Real pixels.** Icons, the pixel font, corners and bars sit on a grid of 3 px dots. Each dot is a whole block of
   pixels: scale by whole numbers only, never smooth.
2. **Dark, with one color to look at.** The ground is Black. Yellow is the one main action of a screen, and "on".
   Orange marks counts, selection, "searching" and focus mode. Red is recording, error and the destructive action,
   as a shape: red text only from 19 px semibold.
3. **Big for a finger.** No touch target under 7 mm, 61 px. So the app grid holds 4 per page (2 × 2) and lists show
   3 rows at a time, with a scrollbar.
4. **Little text.** A title, one sentence, the buttons. Running text in Inter; titles, labels and numbers in Pockon
   Pixel.
5. **Everything on screen.** When something fails, the screen says what happened and how to fix it.

## Colors

| Token | Hex | Use | Contrast on Black |
|---|---|---|---|
| `black` | `#000000` | the ground of every screen: on an AMOLED that pixel is off and spends nothing ([decision #41](decisions.md)) | |
| `lead` | `#1A1B1E` | the brand's dark: text on yellow, the switch's knob, QR modules | |
| `graphite` | `#2A2C31` | surfaces: app tiles, rows, cards, secondary button | |
| `raised` | `#3A3D44` | pressed, the toggle's and bars' tracks, toast | |
| `dim` | `#858A93` | an icon that is off, disabled text, hints | 6.1:1 (4.0:1 on graphite) |
| `silver` | `#C3C7CC` | secondary text and values | 12.4:1 |
| `paper` | `#F4F4F2` | text and icons | 19.1:1 |
| `yellow` | `#FFC20E` | the main action, "on", focus; Lead text on it at 10.6:1 | |
| `orange` | `#FF5A1F` | counts, selection, searching, focus mode | 6.7:1 |
| `red` | `#E5241B` | recording, error, destructive; Paper text on it at 4.1:1, so 19 px semibold or larger | |

![Colors](../design/preview/sheet-colors.png)

## Type

- **Pockon Pixel**, 5 × 7 dots, the same grid idea as the logo's cells. Always capitals. Drawn at a whole number of
  pixels per dot: 2 for labels and titles, 4 for values, 5 to 7 for big numbers (clock, stopwatch). The zero has no
  slash, so clocks stay clean. Accents sit two rows above the capital; Ç takes a row below.
- **Inter** (OFL) for what is read: rows 17/600, buttons 18/650, notice titles 19/650, body 15/500, captions 14.

![Type](../design/preview/sheet-type.png)

## Icons

Pixel art, like the logo, written as rows of characters in `icons.py`: `.` is empty, `#` takes the icon's color, and
letters pick a token (`d` dim, `s` silver, `y` yellow, `o` orange, `r` red, `k` lead, `g` graphite).

- **System icons:** 9 × 9 dots, drawn at 2 px in the status bar and 3 px in rows and buttons.
- **App icons:** 16 × 16 dots at 3 px, so 48 px on the home grid. One or two accent colors at most.
- **The assistant** uses the logo itself on its 8 × 10 grid, at 4 px.
- **States share one drawing:** on and connected in paper; on but not connected with the arcs dimmed and an orange
  dot; off dimmed with a slash. Wi-Fi and Bluetooth both follow it.
- **No count inside an icon.** A count is the tile's orange badge, outside the drawing (the bell has no dot).

How to add one: draw it on squared paper first, write the rows in `icons.py`, run `build.py`, and look at
`design/out/sheet-icons.png` at 1× and 2×. Keep it centered, one dot of air at the edges, and lines one dot thick.
The script refuses an icon that is not square.

![Icons](../design/preview/sheet-icons.png)

## Components

![Components](../design/preview/sheet-components.png)

| Component | Size | Rule |
|---|---|---|
| Button | 61 px tall, 6 px stepped corners | primary yellow (one per screen), secondary graphite, destructive red, disabled graphite with dim text |
| Icon button | 61 × 61 or larger | a 9 × 9 icon at 3 px |
| Minus and plus | icon buttons | a tap is one step; held, it repeats and speeds up. The timer goes by 1, then 5, then 10 |
| List row | 216 × 62 | icon, label, value in silver, and `>` when it opens another screen; or a toggle |
| Toggle | 44 × 24 inside the row | on: yellow track, Lead knob on the right |
| Segment bar | 9 to 12 px tall | a level (brightness, volume) in yellow, progress (pomodoro) in orange, a usage level colored by how full it is |
| Scrollbar | 3 px in the right margin | shown whenever a list holds more than fits; the thumb is the part on screen |
| App tile | 108 × 92 | a 48 px icon and the name |
| Status bar | 24 px, home only | time in pixel type, then battery, Wi-Fi and Bluetooth |
| Title bar | 40 px | back on the left, the pixel title in the middle, one action on the right |
| Page dots | 6 × 6 | Home only, two of them: Home and the apps |
| Toast | 216 × 52 in raised | a yellow icon and one sentence; leaves by itself |
| QR code | 4 px modules on paper | a quiet zone of 2 modules |

Corners are stepped like pixels instead of rounded: 3 px (badge, toggle, toast) or 6 px (everything else).

## Screens

Home (clock), the apps in their three styles and the screen that picks one, Settings (two scroll positions), Wi-Fi,
Connect by QR, a saved network, Brightness, Volume, Stopwatch,
Timer, Pomodoro, Notice, Approval, Listening, Power off, Toast, New version, Updating, AI limits, Screen time and
Turning off by itself.

- **Picking a time** (Screen time, Turning off by itself): the Brightness layout, the time in pixel type, one
  segment per choice, minus and plus. See [Saving power](power.md).
- **Language** (approved on 2026-12-31): a row for each language, in its own name, and the check on the one in use. Three
  fit whole; with more, it scrolls like the other lists. The first start has no title and no check: a yellow globe says
  what it is, and nobody has to read it.

- **The keyboard** (round screens, [`keyboard.py`](../design/keyboard.py), approved on 2026-12-25): four rows as wide as the glass
  at their height. A key is at least 3.5 mm, less than a finger, so the whole keyboard is one target: the key under the finger shows
  large in yellow above it, sliding corrects and lifting types. OK turns yellow when what was typed is enough.
- **Navigation:** swipe sideways between Home and the apps; tap opens; `<` or a swipe to the right goes back. At
  most one yellow action per screen. The edge gestures, on every screen and board:

  | Drag | What it does |
  |---|---|
  | up from the bottom edge | goes to the apps |
  | down from the top edge | opens the quick access |
  | up from the bottom edge, on the quick access | closes it: back to the screen it was opened on |

  The edge is about 2.8 mm deep (the circle's, on a round screen); a drag that starts further in scrolls as before.
  Home and the quick access have no list to scroll: there these drags start anywhere.
- **Screens move with the finger, in depth.** The screen left goes to the back: it gets smaller and darker until it is
  gone, and the other comes over it. The quick access comes down, the apps come up, back pulls the screen away to the
  right while the one before it returns to the front, and Home and the apps pass side by side. No line between two
  screens: the edge is soft. On letting go the move finishes by itself in up to 0.2 s; going back before letting go
  gives up. The screen changes only on letting go. A tap still opens at once, with no animation.
- **The mark at the bottom** (36 × 3, gray) says "drag me up". It is on every screen where that works, and not on
  Home, an approval or a ringing timer. A list fades out just above it, never under it.
- **A tap reaches past the drawing.** A finger beside or under a button, up to 24 px off (2.8 mm), presses it: at the
  corner of the glass that is where it lands. Above a button the reach is 6 px, for that is its text. A finger may roll
  12 px on a list, 18 on a button and 28 on − and +, and still tap.
- **PWR goes back**, and on Home it turns the screen off.
- **The lock** shows whenever the screen lights again: the time, the date and what is running. A tap there does nothing;
  dragging up (or BOOT or PLUS on a board that has both) returns to where the person was. A notice or an approval opens
  over it. PWR turns the screen off again.
- **The person picks how the apps are shown**, in Settings › Apps. It changes at once and is kept. No style has pages to
  count, so any number of apps fits; a plugin is one app, and what it brings is inside it.

  | Style | How it works | Default on |
  |---|---|---|
  | Endless | a honeycomb dragged in any direction, and the apps come back around. The one in the middle is the largest and has its name; toward the edge they shrink and darken. Letting go carries on a little and always stops with one in the middle | round screens |
  | Grid | two columns that scroll down. On a round screen a row shrinks and darkens toward the top and the bottom | square screens |
  | List | one row an app, with its icon and name | |

  In every style the bottom edge goes up to Home and the left edge back to it.
- **A saved network** has two buttons: Connect (yellow) goes to it now and makes it the first one from then on; Forget
  (red). While it connects the button is off; when it does not work the reason takes the place of the name. The network
  in use has only Forget.
- **A plugin** is an app with screens of its own, and a row in Settings › Plugins: its switch, Use as Home, its
  permissions, its own settings and Remove. One that froze or broke says so there in orange, with what to do, and that
  screen opens by itself once ([Plugins](plugins.md)).
- **Allow?** comes before a new plugin runs: icon, name, who signed it and what it wants to use, an icon a line. Signed,
  Without the signature, it says who made it and that Pockon did not review it. Allow is yellow in both.
- **Memory**, in Settings: a bar for the plugins, one for the apps and one for the system, with what is free.
- **Working** (24): a long work of the brain, on Home and in the Assistant as a card with the logo, and on a screen of its own with
  three blocks that light in turn, what it is doing and Parar (Stop). With more than one, "1 de 2" and Próximo (Next). Its result is a notice with OK and
  Ouvir (Listen), in yellow.
- **Agents** (22) is a drawing for the future agentes.chat plugin; it is not in the firmware.
- **Everything works without touching the glass** on a board with PLUS, BOOT and PWR. The item the buttons are on has a
  yellow border (white around a yellow or red button); touching the screen hides it.

  | Button | Press | Hold (0.6 s) | On a screen with − and + |
  |---|---|---|---|
  | PLUS | next item (in the endless apps the next one comes to the middle), then Home or the apps | Ajustes | more; held, faster |
  | BOOT | opens it | Assistente | less; held, faster |
  | PWR | back | turns the gadget off (2.5 s) | saves and goes back |

  A press does only what is highlighted: with nothing highlighted, the first one shows it. So a blind press never
  answers an approval nor installs an update.
- An approval that waits for an answer and a ringing timer stay: no gesture closes or covers them.
- **Quick access:** Wi-Fi, Som (sound) and Economia (saving) are switches, yellow when on; Brilho, Volume and Ajustes
  open their screen. Square: tiles. Round: icons in a circle around the time and the battery. Som off silences
  clicks, notices and approvals; the timer, the pomodoro and finding the gadget still ring. With Wi-Fi off, notices
  and approvals do not arrive: the Wi-Fi screen says so, and adding a network turns it on. Bluetooth gets its switch
  when the firmware has Bluetooth.

![The edge gestures and the quick access](../design/preview/gestures.png)

- **Talking to the Assistant:** the logo invites; the yellow microphone and the orange wave listen; the red bin says that
  letting go cancels; three blocks think; the answer scrolls with the voice, whose progress is the bar at the bottom
  (the ring on a round screen). Without a voice to use, the microphone is crossed out and the screen says what to do.
  See [Voice](voice.md).
- **Default apps:** Assistant, Notices, Pomodoro, Stopwatch, Timer, Alarm, My day, Settings, Flashlight, Clock.
- **Connect by QR:** the gadget opens its own network and shows a QR; the phone joins it and opens the
  [setup page](setup-page.md).
- **Linking like a TV** (approved on 2026-12-28, [`first.py`](../design/first.py)): 1 of 2, the Wi-Fi; 2 of 2, the dashboard, with a QR code and
  six numbers. Without a dashboard, the question "Got a dashboard?" and the QR code that teaches how to make one. Silent, its address in yellow
  with Address and Try again. Left for later, the card "No dashboard yet" on Home.

![The first start on the square board](../design/preview/first-square.png)

- **The dashboards kept** (approved on 2026-12-31, [`panels.py`](../design/panels.py)): like the networks of the Wi-Fi. The one in use has the
  yellow check, the others a cloud, and the last row is a new one: by the phone, or typed on a glass with room for the keyboard.
  From the tap on **Connect** until the dashboard answers, the P's three dots light one after the other.
- **QR codes are pure black on pure white,** the one place outside the palette: a camera reads them better.

![The dashboards kept, on the square board](../design/preview/panels-square.png)

## Responsive

> The rules and the round screens below were approved on 2026-12-21.

One set of components draws every board, each at its own resolution. A component reads the screen's layout
([`layout.py`](../design/layout.py)), made from the `screen` in the board's `board.json`; no size is typed per board.

| Rule | How | 240 × 240 | Round 466 × 466 |
|---|---|---|---|
| Lengths and Inter's sizes | reference size × density ratio (px/mm ÷ 8.66), rounded | 15 px text | 18 px text |
| A pixel-art dot | a whole number of pixels, at most a quarter px under the exact size | 3 px, 2 px | 4 px, 3 px |
| Touch target | 7 mm | 61 px | 74 px |
| Width | the screen less the margins; on a round one, the chord at that height | 216 px | changes with the height |

So text and buttons measure about the same in millimetres on every board, and a bigger screen shows more, not
bigger.

What a round screen changes:

- **Back** sits in the middle at the top with the title under it: a circle has no corner for it. Text is centered.
- **A level or a progress is a ring** of square blocks on the edge, open at the bottom; a choice is one arc each. The
  blocks stay upright, on whole pixels. Text keeps inside the ring (`pk_span_in`), and the scrollbar waits until it is gone.
- **Minus and plus** stand beside the value, where the circle is widest.
- **List rows** are as wide as the circle allows at their height, and the scrollbar is a short arc on the right.
- **The apps start in the Endless style**, a honeycomb with the Assistant in the middle: icons straight on black, no
  tiles.
- **AI limits stay as bars**, all of one width so they compare at a glance: rings side by side were hard to read.

![The screens on a round panel](../design/preview/board-round.png)

Build: `python3 design/round.py`.

In the firmware the same rules are in [`pockon/layout.h`](../gadget/include/pockon/layout.h), and every screen in
[`ui.c`](../gadget/src/ui.c) is written once, for the reference screen. **For a new board:** write its `board.json`,
run `python3 design/c_export.py` (it draws the fonts for its density if they do not exist yet) and fill `BOARD_PANEL`
in its `board_<id>.c`. [`render_ui`](../gadget/tests/render_ui.c) draws every screen in both shapes and fails when a
word leaves the round glass. A wide and short screen has no layout of its own yet.

## What the firmware draws

The images above are the design. These come from the gadget's own code (`ui.c`), with the same example data on both
shapes: a new version must not lose any of it. `python3 design/firmware.py` draws them again.

![Every screen on 240 × 240](../design/preview/firmware-square.png)

![Every screen on the round 466 × 466](../design/preview/firmware-round.png)

## For plugin authors

A plugin can draw its own screens, inside these rules: colors from the tokens, the 61 px touch minimum, the pixel
font at whole pixels, one yellow action per screen, and every text from the translations. The [API](core-api.md) gives
the same title, buttons and colors the core's own screens have.

### The agentes.chat plugin

Approved by the owner on 2026-12-23, as the first visual version, and built in [`plugins/agentes-chat`](../plugins/agentes-chat). A first
drawing was refused: it had drawn the agents anew. Now they are the platform's own: a port
in C ([`bot.c`](../plugins/agentes-chat/bot.c)) of the drawing agentes.chat uses, with its body, dots, eyes, expressions, accessories, turn
and stickers. These pictures are made by that code. Beside the original in a browser, at 112 and 224 px, the mean difference is under
0.4%, at the edges of the shapes. On purpose, the hat, the cap and the headphones are lighter here, as the ground is pure black.

- The colour is the agent's: the header's band, the main button, the bars and the page dots. The core's yellow only marks the person's words, a date and the new value of a setting.
- The agent is alive on every screen: it breathes, looks around, listens, thinks, speaks, celebrates and sleeps.
- What it wears never leaves the screen nor covers the status bar: a tall hat makes the body smaller.
- A long request or a proposed agent is accepted only after it was read to the end; refusing is always possible. What does not fit is
  decided in the app.
- A tap on the agent opens the last conversation with it (27 to 27b); a tap on the name below opens the list of agents.
- The decisions that only the app showed (28 to 28f): a vote, an event, a mission's choice and command, a team and settings. These and the
  last conversation were approved by the owner on 2026-12-25.

![On the square board](../design/preview/chat-square.png)

![On the round board](../design/preview/chat-round.png)

Build: `python3 design/chat.py`; with `--film`, also the film of them moving. Needs a C compiler.

## Recorder

Screens 29 to 29i, of the core ([Recorder](recorder.md)), approved by the owner on 2026-12-25.

- Red means only one thing: the microphone is recording. A full mark while it records, a ring while paused.
- The time is the biggest thing on the screen, and the bars move with the voice, so that anyone sees that it hears.
- Whoever leaves the screen still sees the red mark, on Home and on the lock screen.
- What is missing or went wrong shows with the reason and the way out.

![On the square board](../design/preview/recorder-square.png)

![On the round board](../design/preview/recorder-round.png)

Build: `python3 design/recorder.py`.

## Notices

Screens 30 to 30f, of the core ([Notices](notices.md)), approved by the owner on 2026-12-27.

- One notice at a time, with the icon and the name of who sent it, and how many come after it.
- What waits for a decision has two buttons and is yellow in the list and on Home.
- Over what the person is using, only a band.

![On the square board](../design/preview/notices-square.png)

![On the round board](../design/preview/notices-round.png)

Build: `python3 design/notices.py`.

## My day, and a Wi-Fi with no internet

Screens 31 to 32f, of the core ([The brain](brain.md#routines-lists-and-notes)), approved by the owner on 2026-12-28.

- A row has two lines: what it is, and how it stands. Orange marks what is for today; what is paused is dim.
- What is done in a list is a yellow box with a tick, and its words go dim; the row stays where it was.
- An answer that came from the internet says from where, under it.
- With no internet the Wi-Fi's icon is whole, in orange: red is for recording and errors, yellow for the action.

![On the square board](../design/preview/day-square.png)

![On the round board](../design/preview/day-round.png)

Build: `python3 design/day.py`.
