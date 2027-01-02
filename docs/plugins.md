# Plugins

**English** · [Português](plugins.pt-BR.md)

A plugin gives the gadget something new without a new firmware: it lives in its own part of the flash, and the core
loads it when the person opens it. This page says how that works today. To make one, see
[Creating a plugin](creating-a-plugin.md).

## For who uses it

- A new plugin **asks before it runs**: the gadget shows who signed it and what it wants to use. Refused, it goes away.
- Allowed, it is one more app, next to the others.
- **Settings › Plugins** lists them. Each has a switch, what it may use, and **Remove** (which also erases what it saved). One
  that may be the Home screen or have settings of its own has a row for each.
- **Settings › Memory** shows how much is in use and free: the flash for plugins, the apps' memory and the system's.
- One that freezes or breaks is turned off by itself: the gadget restarts and its screen says what happened and what to
  do. The rest of the gadget goes on.
- A firmware update never touches the plugins, and installing a plugin never touches the firmware.

As many as fit in 6.9 MB.

## Installing from the dashboard

**Plugins**, in the dashboard, has the ones that come with Pockon and takes a file (`.pockon`) of yours. Install shows who
signed it and what it wants to use; after **Allow and install** the gadget downloads it by Wi-Fi, within a second or so when
it is on.

- **Signed by the project:** accepting it in the dashboard is enough; the gadget does not ask again.
- **Not signed:** the gadget asks too, on its own screen, and says that Pockon did not review it. Whoever gets into an account must not be able to
  run code of theirs on a gadget.
- A gadget that is off does it when it comes back. Each one shows in the dashboard what it has, how much room is left, and
  why something did not work, in the gadget's words.
- **While it comes**, its icon among the apps is dark, with how much of it came over it, and it does not open; a tap says so. A new
  one is there from the start, with its own picture only at the end.
- **When it does not work**, a notice says why, and the version before goes on. If that one had to leave to make room, the notice says it.
- **Remove** works from there too.

It goes like this ([the calls](service.md#plugins)):

1. The dashboard's request is in the gadget's next status answer: the package's size and SHA-256.
2. The gadget finds room before downloading. The new version goes beside the one before; only when both do not fit does that
   one leave first.
3. It downloads from the service with its own token, into the flash, and checks the SHA-256 and every part of the package.
   The head is written last: cut off in the middle, nothing is installed, and it tries again.
4. It says how it went, and which plugins it has now.

A gadget that restarts before step 4 is asked for the same install again. It counts those times, and after three it stops trying
and tells the person and the dashboard; asked again there, it starts from zero.

The service reads a package's head, texts and icon. It never runs what is inside.

## Installing by USB

For who makes one, or a gadget with no internet. With the gadget on the cable and [ESP-IDF](creating-a-plugin.md#1-what-you-need) on the computer:

```sh
. $IDF_PATH/export.sh
python tools/plugin.py install -p /dev/ttyACM0 dice.pockon
python tools/plugin.py list -p /dev/ttyACM0
```

It writes only to the plugin area, and the gadget restarts. Installing one with the same id takes the place of the
version before, which leaves only after the new one is whole. What it had saved stays.

> **A plugin is native code.** The permissions hold honest plugins and mistakes; one made to do harm could go around
> them. That is what the [signature](plugin-package.md#signature) is for: allow one without it only when you made it or
> trust who did.

## How it is loaded

1. The core maps the plugin area (`storage` in [`partitions.csv`](../bench/ui/partitions.csv)) and looks for packages in
   it. Texts, icons and files are read there, in the flash: they take no memory.
2. A package that does not match is not loaded, and its screen says why: damaged (CRC-32), made for another chip, or for
   a newer version of the core.
3. Espressif's [ELF loader](https://components.espressif.com/components/espressif/elf_loader) puts the code in the
   external memory (PSRAM). It can only call what the core lends: the [API](core-api.md) and a few functions of the C
   library. `tools/plugin.py` refuses one that needs any other, or with an address that the loader cannot place.
   This happens **when the plugin is opened**, and the memory is given back soon after its last screen closes. Only the one
   chosen as Home and those with `background:run` stay. So the number installed does not cost RAM.
4. It gets `PK_EV_START`, and `PK_EV_STOP` before it leaves.

While a new firmware is being tried ([updates](updates.md)), the plugins wait until it is kept, a minute at most: a bad
plugin must not look like a bad firmware.

## When it goes wrong

The plugins' code runs in a task of its own, while the screen's waits for it.

| What happens | What the core does |
|---|---|
| An event takes over 3 s | Marks it as frozen and restarts. It starts turned off, and its screen says so. |
| The code breaks (a bad address, for example) | The chip restarts. A mark in a memory that survives it says whose code was running: it starts turned off, and its screen says so. |
| Events late 5 times (33 ms to draw, 20 ms the others) | Its screen in Settings says it is slow. It goes on. |
| It asks for more memory than its manifest says | `alloc` returns NULL. |

This protects the gadget from mistakes, not from malice: a plugin that writes on memory that is not its own can still
break something else before anyone sees it.

## What it costs

Measured with the sample die (2.5 KB) loaded, when every plugin still loaded at the start,, on 2026-12-22:

| | 1.54" square | 1.75" round |
|---|---|---|
| Free internal RAM after the Wi-Fi | 87.7 KB (89.0 without plugins) | 116.6 KB (117.9) |
| Time to put the die in memory and start it | under 5 ms | under 5 ms |
| Home's frame | 12.9 ms | 18.9 ms |

The code, its data and its task's stack are all in the PSRAM.

## In the simulator

The same code runs there, built for the computer:

```sh
python tools/plugin.py build plugins/dice --chip host
python tools/plugin.py install -s <state folder> plugins/dice/build/dice-host.pockon
```

`sim/test.ts` allows two plugins and refuses a third, opens the die, freezes and breaks [a plugin made for that](../gadget/tests/trouble), turns it on again
and removes it, on every board.

## Not there yet

- A map from a platform's messages to the plugin's own: today the platform sends in the plugin's format
  ([Connecting a platform](connecting-a-platform.md)).
- Answering in the place of the Assistant, and changing the sounds, the quick access or the lock screen.
