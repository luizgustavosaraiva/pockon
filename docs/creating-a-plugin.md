# Creating a plugin

**English** · [Português](creating-a-plugin.pt-BR.md)

This guide takes you from nothing to a plugin running on a gadget. It assumes you have never seen Pockon before.
Read [Concepts](concepts.md) first if a word here is new; it takes ten minutes.

Status: the contract (manifest, API, package format) is defined and was tested on a real board. The `pockon` command
line tool described here is being built; until it ships, the steps marked **(tool)** are done by hand with the bench
scripts in `bench/`. This page will be updated as each step lands.

## What you will build

The example in [`examples/hello-bridge`](../examples/hello-bridge) is a complete bridge: a home screen with text in
English and Portuguese, and a tap that sends a message to the client half in the service, which answers with a
notice. Copy that folder to start your own.

## 1. Decide what you need

| You want to... | You need |
|---|---|
| Notify, ask for approval, ask a question or show a screen from your agent | No plugin: use the [generic API and MCP](integrating-a-client.md#generic-client-api-and-mcp) |
| Give the gadget your platform's look, screens and features | A plugin with a **bridge**, plus a client half in the service |
| Add a feature for every platform (a sensor, a band, a new kind of screen) | A plugin with **extensions** only |
| Support new hardware | Not a plugin: a board, see [Adding a board](adding-a-board.md) |

## 2. Set up your machine

- **ESP-IDF v6.1.1** to build C code for the ESP32-S3: follow Espressif's
  [installation guide](https://docs.espressif.com/projects/esp-idf/en/v6.1.1/esp32s3/get-started/index.html).
- **Rust (optional)**, only if you write plugin code in Rust: install the Xtensa toolchain with
  [espup](https://github.com/esp-rs/espup). See `bench/rust/` for the two build settings this chip needs.
- **Python 3.10+** for the packing script.
- A supported board ([list](../boards/README.md)) with the Pockon core installed, for testing on a real gadget.

## 3. Create the folder

```
my-plugin/
├── manifest.json
├── bridge/            your bridge's source (C or Rust)
├── extensions/        optional, one folder per extension
├── assets/            optional: images, animations, sounds
└── translations/
    ├── en.json
    └── pt-BR.json
```

The `id` you choose (lowercase, digits and dashes, up to 31 characters) names the package, the folder on the gadget
and, for a bridge, the client half in the service.

## 4. Write the manifest

```json
{
  "$schema": "https://github.com/luizgustavosaraiva/pockon/blob/main/schemas/manifest.schema.json",
  "id": "hello-bridge",
  "name": "Hello",
  "version": "0.1.0",
  "chip": "esp32s3",
  "core_api": "0.2",
  "bridge": { "client": "hello", "code": "bridge" },
  "requires": ["notice.show@1"],
  "psram_budget_kb": 16,
  "languages": ["en", "pt-BR"],
  "license": "Apache-2.0"
}
```

- List in `requires` every capability you can't work without; the core refuses to install if one is missing. List
  in `optional` the ones you use when present. The core's capabilities are in [Core API](core-api.md#capabilities).
- `languages` must contain every language the core supports.
- The manifest must validate against [`schemas/manifest.schema.json`](../schemas/manifest.schema.json). Editors that
  understand `$schema` (VS Code, JetBrains) check it as you type.

## 5. Write the translations

Every text a person reads comes from here, with the same keys in each file:

```json
{ "home.title": "Hello", "home.hint": "Tap to say hello" }
```

```json
{ "home.title": "Olá", "home.hint": "Toque para dar oi" }
```

Rules (checked when packing and again on install): the same keys in every language, the same `{placeholders}`, no
empty strings. See [Languages](languages.md).

## 6. Write the bridge

Include one header, [`pockon/plugin.h`](../gadget/include/pockon/plugin.h), and export one `pockon_bridge`:

```c
#include "pockon/plugin.h"

static const pk_api_t *api;

static bool init(const pk_api_t *core) {
  api = core;
  return true;
}

static void on_event(const pk_event_t *ev) {
  if (ev->kind == PK_EV_START) api->request_draw();
  if (ev->kind == PK_EV_DRAW) {
    api->fill(0x0000);
    api->draw_text(PK_FONT_TITLE, 120, 100, api->text("home.title"), 0xFFFF, PK_ALIGN_CENTER);
  }
}

const pk_bridge_t pockon_bridge = {
  .magic = PK_BRIDGE_MAGIC, .api_major = PK_API_MAJOR, .api_minor = 2, .init = init, .on_event = on_event,
};
```

What to keep in mind (the full list is in [Core API](core-api.md#rules-for-plugin-code)):

- Your code runs only inside `on_event`, and must return within 20 ms (33 ms for `PK_EV_DRAW`).
- Draw only inside `PK_EV_DRAW`; ask for one with `request_draw()`.
- Memory comes from `alloc()`, counted against `psram_budget_kb`.
- Every visible string comes from `text(key)`.
- Talk to your client half with `send()`; its answers arrive as `PK_EV_MESSAGE`.

An extension looks the same, but exports `pockon_extension` and calls `provide()` in `init` for each capability in
its manifest.

## 7. Build and pack

**(tool)** `pockon pack my-plugin/` will build each code folder into a relocatable ELF, compile the translations,
convert images, check everything against the schemas, and write `my-plugin.pockon`.

Today, by hand:

1. Build the code as an ESP-IDF ELF project, like [`bench/plugin-client`](../bench/plugin-client): it uses
   `project_elf()` from `espressif/elf_loader`, so the output is a relocatable ELF that runs from PSRAM.
2. Pack it with [`bench/tools/pack.py`](../bench/tools/pack.py), which writes the tested package header (magic,
   core API version, size, CRC, name) followed by the ELF.

## 8. Test

1. **On your computer:** validate the manifest and translations against the schemas
   (`python tools/check_plugin.py my-plugin/` **(tool)**).
2. **In the simulator (tool):** run the plugin against every board and test profile. Screens must fit the smallest
   and the round ones, in both languages.
3. **On a gadget:** install it over USB in developer mode and use it. Check that nothing got worse than without the
   plugin: free internal RAM, frame time, voice turn time. The core logs them every minute on the serial port and
   sends them to the service.

Today, by hand: write the package to the plugin area with esptool, as described in
[`bench/README.md`](../bench/README.md).

## 9. Publish

See [Publishing a plugin](publishing-a-plugin.md): in this repository's catalog, or from your own servers following
the same rules.

## Common mistakes

| Symptom on the gadget | Cause |
|---|---|
| "Plugin needs a newer core" | `core_api` is above the gadget's core: update the core, or lower the version if you don't use the new API |
| "Missing capability X" | something in `requires` isn't on this gadget: install the plugin that provides it, or move it to `optional` |
| "Plugin is slow" | `on_event` took over 20 ms several times: move work out of drawing, use timers |
| "Plugin stopped and was turned off" | your code hung for over 3 s: the core restarted without it. Check loops and waits |
| English text with the gadget in Portuguese | a key is missing in `pt-BR.json` |
