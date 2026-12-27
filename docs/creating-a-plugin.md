# Creating a plugin

**English** · [Português](creating-a-plugin.pt-BR.md)

From nothing to a plugin running on a gadget. The sample, [`plugins/dice`](../plugins/dice), is a whole plugin in one
C file: a screen, a button, a timer, a sound, two languages and a value that survives a restart. Copy it to start.

Only want to notify, ask for approval or show a message from an agent? You need no plugin: use the [API](api.md) or the
[MCP](mcp.md).

## 1. What you need

- **ESP-IDF v6.1.1**, for the compiler and to install by USB: Espressif's
  [guide](https://docs.espressif.com/projects/esp-idf/en/v6.1.1/esp32s3/get-started/index.html). For the simulator
  alone, any C compiler does.
- **Python 3.10 or newer.**
- A [supported board](../boards/README.md) with the Pockon firmware, or the simulator ([`sim/`](../sim)).

## 2. The folder

Copy `plugins/dice` and change `manifest.json`: the `id`, the `version`, the `author` and the
[`permissions`](plugin-package.md#permissions) it needs. [`plugins/level`](../plugins/level) is a sample that uses one. What each file is, in
[Plugin package](plugin-package.md#source-folder).

## 3. The texts

`translations/en.json` and `translations/pt-BR.json`, with the same keys. `name` is what the person sees in the apps:

```json
{ "name": "Hello", "hi": "Say hello" }
```

## 4. The code

```c
#include "pockon/plugin.h"

static const pk_api_t *api;
static uint32_t times;

static bool init(const pk_api_t *a) {
  api = a;
  return true;
}

static void on_event(const pk_event_t *ev) {
  if (ev->kind == PK_EV_START) api->get("times", &times, sizeof times);
  if (ev->kind == PK_EV_ACTION) {
    times++;
    api->set("times", &times, sizeof times);
    api->cue(PK_CUE_DONE);
    api->redraw();
  }
  if (ev->kind != PK_EV_DRAW) return;
  api->title(api->t("name"));
  api->button(PK_PLACE_ONE, PK_BUTTON_MAIN, api->t("hi"), 1);
}

PK_PLUGIN(init, on_event)
```

The whole API and the rules are in [Core API](core-api.md). The three that matter most: return fast, draw only in
`PK_EV_DRAW`, and never write a sentence in the code.

`title` and `button` place themselves on a square and on a round screen. To draw between them, ask `canvas` for the
size and, on a round one, `span` for the free width.

## 5. The icon

For a platform or an app that already has one, `icon.png`: its own icon, square, 128 to 1024 px. Don't draw another.

For something new, `icon.txt`, 16 rows of 16 letters, in the [design system](design-system.md)'s pixel art. `#` takes the text's color;
the others are in [Plugin package](plugin-package.md#the-file).

To give it sounds of its own, see [Sounds](plugin-package.md#sounds).

## 6. Building and trying it in the simulator

```sh
sim/build.sh
python tools/plugin.py build my-plugin --chip host
python tools/plugin.py install -s /tmp/gadget my-plugin/build/my-plugin-host.pockon
bun sim/host.ts --board waveshare-154 --state /tmp/gadget
```

Look at it on every board, square and round, in both languages. After another build, install it again and restart the
simulator.

## 7. On the gadget

```sh
. $IDF_PATH/export.sh
python tools/plugin.py build my-plugin
python tools/plugin.py install -p /dev/ttyACM0 my-plugin/build/my-plugin.pockon
```

The gadget restarts and asks whether to allow it: it has no signature, so the button is red. On the USB console,
`PLUGIN my-plugin 1.0.0: not signed, on` says it was found, and what the code
sends to `log` comes there too. With a [debug build](debug.md), `open my-plugin` and `shot` show its screen.

## Common mistakes

| What you see | Why |
|---|---|
| `it calls X, which the core does not lend` | Only the functions of [`plugin_lent.h`](../gadget/include/pockon/plugin_lent.h) exist on the gadget |
| "Needs a newer version" on the gadget | It was built with a newer API: update the gadget |
| `it did not ask for X` on the console | The permission is missing in the manifest |
| Nothing is drawn | Drawing outside `PK_EV_DRAW` does nothing: call `redraw` and draw there |
| "Is slow" | An event took too long several times: do less in each one, with a `timer` |
| "Froze", or "broke" | A loop with no end, or a bad address. The console shows where it broke |
| The key instead of the text | It is missing in the translations |

## Sharing it

To show it well in a store, give it a `store/` folder with its words and pictures
([What the store shows](plugin-package.md#what-the-store-shows)); `python3 design/shop.py plugins/<id>` draws the banner.

Put the `.pockon` in a release of your GitHub repository and give people the link, or ask for a place in the store:
[Publishing a plugin](publishing-a-plugin.md). You sign nothing.
