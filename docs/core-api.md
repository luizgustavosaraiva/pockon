# Core API

**English** · [Português](core-api.pt-BR.md)

What the core offers to a plugin's code, and the rules that code follows. The whole API is one commented header,
[`gadget/include/pockon/plugin.h`](../gadget/include/pockon/plugin.h); this page is the map.

Version 0.13. Until version 1 it may change without notice, and a plugin made for another major version is refused.

## The shape of a plugin

```c
PK_PLUGIN(init, on_event)
```

`init` receives the API and keeps the pointer. From there on the plugin runs only inside `on_event`, one event at a time.

| Event | When |
|---|---|
| `PK_EV_START`, `PK_EV_STOP` | It was loaded, because the person opened it or something came for it; it is about to leave: the last chance to save |
| `PK_EV_OPEN`, `PK_EV_CLOSE` | One of its screens came up, or left. 0 is the one the apps open |
| `PK_EV_DRAW` | Draw a screen, whole, on black. It may come several times for one picture, so it changes nothing |
| `PK_EV_ACTION` | The person used a button or an area, by touch or with the gadget's buttons |
| `PK_EV_TAP` | A tap where there was neither |
| `PK_EV_TIMER` | A timer it asked for |
| `PK_EV_LANGUAGE` | The gadget changed its language |
| `PK_EV_ANSWER` | What the service answered to `ask`, or why it did not |
| `PK_EV_MESSAGE` | Its platform sent something (`messages:receive`), also with the plugin closed |
| `PK_EV_PAGE` | The person swiped to another page of its screen |
| `PK_EV_HEARD` | What the person said to it, in words, or why not |
| `PK_EV_SAID` | What it asked to say was said, or why it could not be |

Two of its screens are opened by the core, when the person allowed it: `PK_SCREEN_HOME` in the place of Home, and
`PK_SCREEN_SETTINGS` from its row in Settings. It draws them as any other.

## What it can do

| For | Functions |
|---|---|
| Screens in the gadget's look | `title`, `button` (one, or two side by side), `paragraph`, `toast`, `cue` (the core's sounds) |
| Drawing its own | `rect`, `text`, `pixel_text`, `art` (pixel art), `icon`, `image` (a picture of its own, in the panel's pixels; `pixels` tells how many), `area` (makes a drawing touchable), `tone` (the palette) |
| Any screen | `canvas` (size, round or not, smallest touch), `span` (the free width at a height of a round one) |
| More than one screen | `push`, `pop`; the gesture back always works, and belongs to the core |
| Time | `now_ms`, `clock`, `timer`, `timer_stop` |
| Memory | `alloc`, `free`: external memory, up to `ram_kb` of the manifest |
| Remembering | `get`, `set`: up to 480 bytes, kept by name |
| Its texts and files | `t`, `language`, `asset` (read in the flash, with no copy) |
| Its other half on the service | `ask` ([below](#talking-to-the-service)) |
| The motion sensor | `motion`: gravity on the screen's axes (`motion:read`) |
| Calling the person | `notify`, `notice_over` and `notice`: [the one queue](notices.md). `show`, which opens a screen of its own when the person is free (`notices:show`) |
| While something goes on | `busy`: an agent works or an answer is awaited, so the plugin's screen [stays lit](power.md#the-screen) |
| Text that comes from outside | `readable` (leaves out the characters the gadget cannot draw), `text_width` |
| More than fits | `scroll`, `scroll_end`, `scroll_rest`, `scroll_to`: a part that scrolls; `pages`: screens side by side |
| The core's own look | `status` (time, Wi-Fi, battery), `ring` |
| Hearing and speaking | `listen` (`talk:answer`), `say`, `say_as`, `hush` (`voice:play`), `voice`: [below](#hearing-and-speaking) |
| Asking for a new picture | `redraw`; `redraw_rows` when only some rows changed, as in an animation: the rest is not drawn, which saves battery |
| What stays while the pages slide | `fixed`; the bar of `status` stays by itself |
| Sounds of its own | `play`, `sound_for`: [Sounds](plugin-package.md#sounds) |
| Its permissions | `allowed` |
| Other plugins | `provide`, `capability` |
| Others | `random`, `log` (on the USB console) |

Positions are in **units**, not pixels: a 1.54" screen of 240 × 240 has 240 of them, and the core turns them into each
panel's pixels. The same package runs on every board with the same chip.

From the C library a plugin may call only what is in
[`plugin_lent.h`](../gadget/include/pockon/plugin_lent.h).

Without the [permission](plugin-package.md#permissions), a function that needs one returns false and says so on the console.

## Talking to the service

`ask(data, len)` sends up to 2048 bytes to the plugin's other half on the Pockon service, and the answer, up to 4096,
comes in a `PK_EV_ANSWER`. With `id` 0 it is the answer. Otherwise it did not work, and `data` is why, already in the
person's language and ready to show.

- What the bytes mean is up to the plugin and its other half.
- One request at a time in the whole gadget: `false` means that another is on its way. Try again with a timer.
- It uses the voice's connection and task, so it takes no internal RAM of its own; a person who talks goes first.
- The plugin never sees the gadget's token.

It takes `messages:send`. The other half is the plugin's platform, which the person connects in the dashboard, and which
may also send first: [Connecting a platform](connecting-a-platform.md).

## Hearing and speaking

After `listen(true)`, a finger held on the plugin's screen, or BOOT, opens the microphone. **Only the core opens and closes it**, and
only while the person holds: the plugin says that it wants to hear and gets the words, never the sound. Sliding the finger away throws
it out, as in the Assistant. `voice` tells how it goes, for the plugin to draw: the bars, the seconds left, what was said so far.

`say_as` is `say` by one of those who speak in the plugin, each with the voice the person picked for them
([Who speaks](connecting-a-platform.md#who-speaks)). `say` speaks a text in the person's voice of choice, up to 1500 characters. It answers false when the volume is at zero, in silence or
while the person speaks: then the text on the screen is enough. Both use the voice chosen in the dashboard; without one, only the text shows.

## Rules for plugin code

Today's performance is the project's floor, and these rules keep it.

1. **Only inside events.** No tasks, no waiting. For something that repeats, use `timer`.
2. **Return fast.** 33 ms to draw, 20 ms for the rest. Late again and again, it is shown as slow; past 3 s it is turned
   off ([Plugins](plugins.md#when-it-goes-wrong)).
3. **Memory only by `alloc`.** The internal RAM belongs to the core.
4. **No interrupts, no writing to the flash.** What it keeps goes through `set`.
5. **The core decides when to sleep.** A plugin does not keep the screen on.
6. **Every text comes from the translations.** Never a sentence in the code. See [Languages](languages.md).

## Capabilities

What one plugin offers to the others: a table of functions under a name and a version.

```c
static const band_t band = {.heart_rate = read_heart_rate};
api->provide("band.heart_rate", 1, &band);                       // in PK_EV_START

const band_t *b = api->capability("band.heart_rate", 1);         // whenever it is needed
if (b) show(b->heart_rate());
```

`capability` returns NULL when nobody offers it. Ask every time and never keep the answer: whoever offers it may be
turned off. Names are lowercase with a dot. A table only grows at its end; a change that breaks takes a new version.

The core offers none yet. Voice, notices and the rest of what it does will come by here as plugins need them.

## C and Rust

The sample is in C. Rust (`no_std`) was measured on the gadget against an earlier draft of this API
([Benchmarks](benchmarks.md)): 6.1 µs an event, against 5.8 in C. `tools/plugin.py` builds only C for now.
