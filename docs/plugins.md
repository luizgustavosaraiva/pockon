# Plugins

**English** · [Português](plugins.pt-BR.md)

A plugin gives the gadget something new without a new firmware: it lives in its own part of the flash, and the core
loads it when the gadget turns on. This page says how that works today. To make one, see
[Creating a plugin](creating-a-plugin.md).

## For who uses it

- An installed plugin is one more app, next to the others.
- **Settings › Plugins** lists them. Each has its version, **Turn off** and **Remove** (which also erases what it saved).
- One that freezes or breaks is turned off by itself: the gadget restarts and its screen says what happened and what to
  do. The rest of the gadget goes on.
- A firmware update never touches the plugins, and installing a plugin never touches the firmware.

Up to 8 fit, in 6.9 MB. For now a plugin is installed by USB, from a computer (below).

## Installing

With the gadget on the cable and [ESP-IDF](creating-a-plugin.md#1-what-you-need) on the computer:

```sh
. $IDF_PATH/export.sh
python tools/plugin.py install -p /dev/ttyACM0 dice.pockon
python tools/plugin.py list -p /dev/ttyACM0
```

It writes only to the plugin area, and the gadget restarts. Installing one with the same id takes the place of the
version before, which leaves only after the new one is whole. What it had saved stays.

> **A plugin is native code, and its signature is not checked yet.** Install only what you made or trust: it can do
> what the firmware can.

## How it is loaded

1. The core maps the plugin area (`storage` in [`partitions.csv`](../bench/ui/partitions.csv)) and looks for packages in
   it. Texts, icons and files are read there, in the flash: they take no memory.
2. A package that does not match is not loaded, and its screen says why: damaged (CRC-32), made for another chip, or for
   a newer version of the core.
3. Espressif's [ELF loader](https://components.espressif.com/components/espressif/elf_loader) puts the code in the
   external memory (PSRAM). It can only call what the core lends: the [API](core-api.md) and a few functions of the C
   library. `tools/plugin.py` refuses one that needs any other.
4. Each plugin gets `PK_EV_START`.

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

Measured with the sample die (2.5 KB) loaded, on 2026-12-22:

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

`sim/test.ts` opens the die, freezes and breaks [a plugin made for that](../gadget/tests/trouble), turns it on again
and removes it, on every board.

## Not there yet

- Installing by Wi-Fi, from the dashboard.
- Signed packages, and a developer mode for one's own.
- Another half on the service for plugins made outside this repository.
- Changing the Home screen, notices or the Assistant.
