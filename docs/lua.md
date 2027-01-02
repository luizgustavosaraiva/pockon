# Plugins in Lua

**English** · [Português](lua.pt-BR.md)

> **On trial, in the branch `feat/lua-plugins`.** No released firmware has this yet, and the names may change.

A plugin may be a text, `main.lua`, in the place of compiled code. The same package serves every board, and who makes it
needs no compiler. The rest is the same as for [any plugin](plugin-model.md): manifest, permissions, icon, texts, sounds,
signature and the [translator](translators.md) in the service.

## Where each thing runs

| Part | Where it is | What it does |
|---|---|---|
| The Lua 5.5 engine | In the firmware, once | Runs every plugin in Lua |
| `main.lua` | In the package, in the flash's plugin area | Screens, touches, time, sounds, sensors |
| What the plugin uses while it runs | External memory (PSRAM), up to the manifest's `ram_kb` | Given back when it leaves the screen |
| `translator.js` | In Pockon's service | Internet, login, heavy work; it sends the gadget only what is ready |

Lua alone reads no sensor, makes no HTTP request and opens no JSON: it has only what Pockon gives it, in `pk`.

## What the plugin knows about the gadget

`pk.device()` answers at once, so one plugin serves every board:

| Field | What it is |
|---|---|
| `board`, `version`, `api`, `language` | Model, Pockon's version, the API's version, language |
| `width_px`, `height_px`, `px_per_cm`, `round`, `colors` | The screen: pixels, density, whether it is round, how many colors |
| `motion` | Whether there is a motion sensor |
| `battery` (absent when unknown), `charging`, `online` | How it is now |
| `ram`, `ram_used` | The plugin's memory, in bytes |
| `can["motion:read"]` | Each permission, whether it was given |

`pk.canvas()` gives the room to draw, in units (`w`, `h`, `top`, `bottom`, `touch`, `round`): the same size for the eye on every screen.

## What the gadget has

| Resource | LCD-1.54 | AMOLED-1.75C | MUMA 1.54 | In Lua |
|---|---|---|---|---|
| Screen | 240 x 240 | 466 x 466, round | 240 x 240 | Yes, any color, font and background |
| Touch | Yes | Yes | Yes | Yes: `pk.area`, `tap`, and the whole movement in `drag` |
| Motion (gravity) | Yes | Yes, axes to confirm | None | `pk.motion()`, with `motion:read` |
| Gyroscope | It has one | It has one | None | **Not yet**: the system does not read it |
| Speaker | Yes | Yes | Yes | `pk.cue`, `pk.play`, `pk.say` |
| Microphone | Yes | Yes | Yes | Only the words: `pk.listen`, `heard`. Not the sound itself |
| Battery and charging | Yes | Yes | Yes | `pk.device()` |
| Buttons | BOOT, PLUS, PWR | BOOT, PWR | BOOT, PWR | Only through the system's focus, not read directly |
| Wi-Fi | Yes | Yes | Yes | `online`; requests go through the translator |
| Bluetooth | The chip has it | The chip has it | The chip has it | **Not yet**: Pockon does not turn it on |
| Pins, I2C, files | Yes | Yes | Yes | No, on purpose: they are the system's |

## What the system offers

All of the [API](core-api.md) but `provide` and `capability`, which trade functions in C between plugins.

| For | In `pk` |
|---|---|
| Colors and shapes | `rgb` `tone` `rect` `circle` `ring` `art` `icon` `lens` `fade` |
| Letters | `text` `width` `paragraph` `pixel_text` `pixel_width` `readable`; `write` with a font of the package |
| Screen | `canvas` `device` `pixels` `span` `title` `status` `button` `area` `redraw` `redraw_rows` |
| Moving around | `push` `pop` `pages` `fixed` `scroll` `scroll_end` `scroll_rest` `scroll_to` `show` `busy` `toast` |
| Time | `timer` `stop` `now` `clock` |
| Sound and voice | `cue` `play` `sound_for` `say` `say_as` `hush` `listen` `voice` |
| Notices | `notice` `notify` `notice_over` |
| Remembering | `keep` `kept`, up to 480 bytes |
| Service | `ask` (2048 bytes there, 4096 back, one at a time), `json` |
| Others | `motion` `t` `language` `log` |

Pockon calls the functions that the script has: `open` `close` `draw` `press` `tap` `drag` `tick` `page` `answer` `message` `heard` `said`
`notice` `language` `stop`. Of Lua there are `math`, `string`, `table` and `utf8`.

## What is held back

- A call has 250 ms, and the first reading of the file 1.5 s. Past that it ends with an error.
- The error is on the screen with its line, and the gadget goes on. What gets past this falls in every plugin's [safe mode](plugins.md).
- There is no file, network, `load`, `require`, coroutine or `__gc`.
- Numbers have 32 bits: whole ones up to 2,147,483,647 and fractions with some 7 digits.

## What it costs

Measured on an LCD-1.54 with the Wi-Fi on and the gadget linked:

| What | Cost |
|---|---|
| The engine in the firmware | 105 KiB of flash, once for all plugins |
| Fast internal memory | 16 bytes |
| Stack that every plugin shares, in the PSRAM | 32 KiB, in place of 12 |
| A weekly panel, open, with letters of its own | 61 KiB of the PSRAM, given back when it closes |
| A page of text, open | 30 KiB of the PSRAM |
| The weekly panel moving without a stop | 32 pictures a second, 6.7 ms to draw each |
| Language against C, for the same screen | 1.3 ms more a picture; heavy math is some 40 times slower |

Ten scripts made to break the gadget (endless loops, recursion, all the memory, slow searches) ended with an error, and
none restarted it. `gadget/tests/test_script.c` has them and some more.

## The owner's rule on limits (2027-01-01)

People make what they want, and the limit is the device: it is up to them not to use all of its memory. The limits below that are only
our choice should rise to what the gadget can take. The brake on time stays, since without it a mistake freezes the screen, and so do
the permissions.

| His example | What is missing |
|---|---|
| A game played by tilting, as Enduro or the plane on the Atari | Pictures of the package; the gyroscope, if gravity alone is not enough |
| A level for the horizontal only, calibrated | Nothing in the API; it has to be made |
| A reminder to drink water every hour | Testing a script while another screen is up |
| Watching flight prices | Where the prices come from, and testing a script with the service's half |
| Any animated app, with any picture | Pictures of the package, accents in letters of its own |

## A screen of the system, in Lua

The app grid was written again in Lua, with its own icons, to see whether the system's look can be made this way while the rest stays in C
(2027-01-01, a finger moving all the time, 30 pictures a second at most):

| The time at work while it moves | In C | In Lua, the script run for each strip | In Lua, run once a picture |
|---|---|---|---|
| LCD-1.54 | 65% | 73% | 68% |
| AMOLED-1.75C | 82% | 88% | 84% |

The screen is drawn in strips, up to ten on the round board, and the script used to run in each. Now it runs in the first one and what it
draws is kept, up to 12 KiB in the PSRAM; the other strips repeat it in C. What does not fit runs as before. The picture is the same.

`pk.lens(x, y, scale, fade)` draws what follows smaller and darker around a point, and `pk.lens()` ends it: it is how the blocks shrink near the
edge of a round screen. `pk.fade(y, h)` darkens what was drawn
from `y` on until it is black, as the lists do above the mark that is dragged up to go Home.

### The finger's whole movement

`drag(what, x, y, vx, vy)` follows a finger that moves, in the same units as the drawing:

- `"start"`: where it touched. Answering `false` leaves the finger to the system, to scroll or to go back; any other answer takes it until it leaves.
- `"move"`: where it is now, at most once a picture.
- `"end"`: where it left, and its speed in units a second.

A finger that touches the glass at its edge never comes here: from there the system goes Home, back, and to the quick settings, so no plugin
can hold the person. A script without `drag` works as before.

With it the endless style of the apps was written in Lua too: it drags to all sides, keeps its speed, and settles on the nearest app.

| The time at work while it moves, endless style | In C | In Lua |
|---|---|---|
| LCD-1.54 (two runs) | 44% and 46% | 47% and 47% |
| AMOLED-1.75C (one clean run: a plugin was installing in the others) | 72% | 75% |


## The limits, and why each one

| Limit | Why | Can it change? |
|---|---|---|
| 250 ms a call, 1.5 s to open | An endless loop does not hold the gadget | Yes |
| The memory of `ram_kb`, up to 2 MB | The same rule as for native plugins | A rule of the system |
| JSON of up to 16 KB and 24 levels; up to 4 KB at a time come from the service | Small stack and memory | In part |
| 480 bytes kept | The same rule as for native plugins | A rule of the system |
| No file, network, `load` or `require` | Safety: what leaves the gadget goes through the service and the permissions | Not wanted |
| Numbers of 32 bits | What the chip does fast | Possible, slower |

**Letters of its own** (`pk.write`): any family and weight whose license allows it, turned into a picture beforehand. Each size and each
weight is a file. There is no free change of size and no rotation on the fly. Each text has some 40 characters at most and, **for now, no
accents**, which has to be solved. The system's letters (`pk.text`) have accents and eight sizes.

## Not ready

- Ready pictures in the package (photos, a platform's icons); today there are `art`, `icon` and `write`.
- Making the `.fnt` font from a `.ttf`: it is still made apart.
- A plugin in Lua with a translator, from the service to the screen, has not been tested yet.
- The battery, and Lua together with the voice, have not been measured yet.
