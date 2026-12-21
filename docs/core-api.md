# Core API

**English** · [Português](core-api.pt-BR.md)

This is what the core offers to plugin code (bridges and extensions), and the rules that code must follow. The C
API is [`gadget/include/pockon/plugin.h`](../gadget/include/pockon/plugin.h). The terms are defined in
[Concepts](concepts.md).

Status: draft, version 0. No compatibility promise until version 1.

## Layers

| Layer | Who writes it | What it has |
|---|---|---|
| Board | the project | pins and chips of one board |
| Port (`ports/esp32`, `ports/sim`) | the project | the device: Wi-Fi, screen, audio, flash, power |
| Core | the project | connection, voice, screen kit, gestures, sleep, updates, capabilities, languages, plugin loader |
| Plugin code (bridges, extensions) | the project and contributors | what a client or an extension needs, through the API |

Plugin code only sees the core, through the API. It doesn't know which board or port is underneath, which is why
one plugin serves every board with the same chip.

This split already exists in the Agentes Charm firmware (`core/`, `ports/`, `boards/`, checked by
`tools/check_core.sh`). Pockon adds the plugin layer on top.

## What plugin code can do

- **Draw any screen**, in screen units: rectangles, text in the core's fonts, images from its assets. The core
  converts to each panel's pixels, with the right font for the density.
- **Have its own screens and tabs**, using the core's navigation stack. The back gesture always belongs to the core.
- **Replace the core's home screen, face, menus and capability screens** (`override`). Safe mode and updates can
  never be replaced.
- **Use capabilities** from the core and from extensions, fetched by name (`capability`).
- **Provide capabilities** (extensions only, with `provide`).
- **Show text in the gadget's language** (`text`), from the plugin's translations.
- **Read assets in pieces** (`asset_open`, `asset_read`), so big media never fills memory.
- **Talk to its client half in the service** (bridges only: `send` and `PK_EV_MESSAGE`), in JSON or binary.
- **Keep small settings** (`kv_get`, `kv_set`), separate for each plugin.

## Rules for plugin code

These rules protect today's performance, which is the floor for the project.

1. **Run only on events.** The core calls `on_event` and waits for it to return. No loops, no tasks of your own,
   no busy waiting. For something periodic, use `timer_start`.
2. **Return fast.** A normal event must return within 20 ms, and `PK_EV_DRAW` within 33 ms (30 frames per second).
   If it goes over several times in a row, the core marks the plugin as slow on screen. If it hangs (over 3 s),
   the watchdog restarts the gadget without that plugin and the screen says which plugin failed and what to do.
3. **Memory only through the API.** `alloc` gives PSRAM and counts against `psram_budget_kb` in the manifest. The
   internal RAM belongs to the core (Wi-Fi, TLS, audio, screen, Bluetooth); plugin code has no access to it.
4. **No interrupts and no flash writes.** Plugin code can't register interrupt handlers or write flash directly.
   Settings go through `kv_set`.
5. **The core decides sleep.** Plugin code can't keep the screen on or keep the gadget awake. It receives
   `PK_EV_SLEEP` and `PK_EV_WAKE`.
6. **Everything on screen.** An error in plugin code becomes a screen with the reason and what to do, never a stuck
   state.
7. **Every visible text comes from translations.** No hard-coded sentences: use `text(key)`. Text that comes from
   the client (an agent's reply) arrives already in the gadget's language. See [Languages](languages.md).

## Capabilities

A capability is a named table of functions. Code asks for it with `capability("voice.talk", 1)` and gets the
table, or `NULL` if nobody provides it.

Capabilities the core provides:

| Name | What it does | Status |
|---|---|---|
| `voice.talk@1` | push to talk and calls to a target of the client | exists in the Charm |
| `notice.show@1` | a notice with face, text and OK | exists in the Charm |
| `reminder@1` | reminders by time and by place | exists in the Charm |
| `timer@1` | named timers | exists in the Charm |
| `focus@1` | focus mode | exists in the Charm |
| `place@1` | Home and Work by Wi-Fi network | exists in the Charm |
| `recording@1` | record a conversation or meeting, with minutes | exists in the Charm |
| `morning@1` | the summary when waking up | exists in the Charm |
| `find@1` | beep to find the gadget | exists in the Charm |
| `display.video@1` | play an H.264 asset on screen | later, through a pull request |

An extension provides its own capabilities in `init`:

```c
static const band_v1_t band = {.heart_rate = read_heart_rate};

static bool init(const pk_api_t *api) {
  return api->provide("band.heart_rate", 1, &band);
}

const pk_extension_t pockon_extension = {
  .magic = PK_EXTENSION_MAGIC, .api_major = PK_API_MAJOR, .api_minor = 2, .init = init,
};
```

The manifest must list the same names in `provides`. The core refuses to install a plugin whose capability names
collide with ones already provided.

Capability names are lowercase, with a dot between the area and the feature. Function tables only grow at the end;
a breaking change gets a new major version, and the old one stays available as long as plugins use it.

## Languages: C and Rust

Plugin code is native. The official plugins are in C. Rust (`no_std`) works through the same API and was tested on
the gadget:

| | C (`-O2`) | Rust (`opt-level=3`) |
|---|---|---|
| Cost per event in a bridge | 5.8 µs | 6.1 µs |
| Heavy work (drawing a 240x240 frame) | 6.8 ms | 9.4 ms |

For a bridge the difference doesn't matter, so authors choose. Heavy work (video, drawing) lives in the core, in
C. Rust needs two build workarounds on this chip, documented in `bench/rust/`. WebAssembly and scripting languages
are out because of their memory and CPU cost.

## Multiple plugins

- Many plugins can be installed; they only take flash.
- One bridge is active at a time. Switching sends `PK_EV_STOP` to the one leaving, then `init` and `PK_EV_START`
  to the one coming in.
- Extensions of every enabled plugin are loaded at boot.
- Two active bridges at once only if a test shows the hardware can take it.
