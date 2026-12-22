# Concepts

**English** · [Português](concepts.pt-BR.md)

> The rules are in [The plugin model](plugin-model.md). Where this page differs, that one is right.

This document explains every piece of Pockon, how they fit together, and what happens to a plugin from the moment
it is installed until it is updated or removed. The words in **bold** are the project's names for things and are
used the same way in every document and in the code.

> This is the whole picture, including what is still to come. What a plugin already does on the gadget is in
> [Plugins](plugins.md).

## The core

The **core** is the gadget's firmware. It is what makes the gadget work before any plugin is installed:

- hardware drivers: screen, touch, buttons, microphone, speaker, motion sensor, battery;
- Wi-Fi, and the one connection to the service;
- voice: push to talk, calls, audio playback;
- screen rendering: fonts chosen by screen density, touch targets of at least 7 mm, square and round screens;
- the capabilities every client can use: notices, reminders, timers, focus mode, places, recording with minutes,
  the morning summary, "find my gadget";
- the language the gadget shows (see [Languages](languages.md));
- the plugin loader, signature checks and safe mode;
- core updates, always started by the person (the gadget never updates the core on its own).

The core is written in C. It is built once per **board**, the description of one piece of hardware (pins, screen,
buttons). The code that talks to the hardware lives in a port layer under the core, so the core itself doesn't
know which board it runs on.

The core is kept small on purpose. It only gains something new when that helps one or more clients. Anything that
belongs to a single platform lives in that platform's plugin.

## Clients

A **client** is an external platform that wants to use the gadget: agentes.chat, tucano.sh, OpenBot. Switching
clients means switching platforms.

Each client has two halves:

1. **The plugin**, which runs on the gadget (below).
2. **The client half in the service**, which talks to the platform's API: it connects the person's account,
   forwards what the person says, and brings back replies, notices and approval requests. See
   [Integrating a client](integrating-a-client.md).

Only open platforms are accepted as clients: when something is missing, it must be possible to open a pull
request on the platform.

There is also a **generic client**: an API and an MCP server in the service that any agent, script or automation
can use to notify, ask for approval, ask a question or show a screen, without anyone writing a plugin.

## Plugins

A **plugin** is one package file (`<id>.pockon`). It is how anything that isn't the core reaches the gadget. Like
a mod for a game, the person installs one file and the core puts each part where it belongs.

A plugin contains:

| Part | Required | What it is |
|---|---|---|
| **Manifest** | yes | id, name, version, the core API version it needs, the capabilities it provides and requires, the languages it ships |
| **Bridge** | in a client's plugin | native code that connects the gadget to that client |
| **Extensions** | no | native code that adds capabilities the core doesn't have |
| **Assets** | no | images, animations, short H.264 videos, sounds |
| **Translations** | yes, if the plugin shows any text | the plugin's text in every language the core supports |
| **Signature** | yes | proves who made the package and that nothing changed |

The exact format is in [Plugin package](plugin-package.md).

### Bridge

The **bridge** is the code that speaks for one client on the gadget. It decides what the gadget shows and does for
that platform: the home screen, the agent's face, menus, extra tabs, sounds, approval and notice screens. It can
replace the core's screens, except safe mode and updates.

- One bridge is active at a time. Many plugins can be installed; installed plugins only take flash space.
- The person switches the active client by gesture, by a touch sequence or in the settings.
- Notices from inactive clients still arrive: the service sends them as core notices, without running those
  bridges.

### Extension

An **extension** adds a capability the core doesn't have yet, without changing the core. Example: a fitness band
maker ships a plugin whose extension reads the band over Bluetooth and provides `band.heart_rate`. Every bridge on
that gadget can then use it.

- A client's plugin can carry extensions next to its bridge.
- A plugin can also be extensions only, with no bridge.
- Extensions of every enabled plugin are loaded at boot, because any bridge may need them.

Some things can't be an extension, because getting them wrong would break the gadget for everyone: new hardware
drivers, anything with strict timing (audio, the radio), interrupts, and writing to flash. Those go to the core
through a pull request, and we decide together whether it belongs there.

### Capability

A **capability** is the name of one feature: `voice.talk`, `notice.show`, `display.video`, `band.heart_rate`. It is
not a file. The core provides a set of capabilities, and extensions provide more.

- A manifest lists what the plugin **provides** and what it **requires**.
- Before installing, the core checks that everything required exists. If not, it refuses and says on screen which
  capability is missing and which plugin provides it.
- At run time, code asks the core for a capability by name and gets back its functions, or nothing. A bridge can
  use an optional capability only when it's there and hide the feature when it isn't.
- Capabilities have a major version (`band.heart_rate@1`). A breaking change gets a new major version, so old
  plugins keep working with the old one.

### Assets

**Assets** are a plugin's media: images in the panel's format, animations, short H.264 videos (the format the
Muse gadget uses on the same chip), sounds.

- Assets stay in flash and are read in pieces when needed. A 3 MB video never takes 3 MB of memory.
- Decoding video is heavy for the chip, so playing it is a core capability (`display.video`), written once in C
  and optimized for everyone, instead of each plugin carrying its own decoder.
- There is no fixed size limit for a plugin. The limit is the board's free flash, and the core reports it. If a
  plugin is slow because of what it carries, that is the plugin author's choice.

### Translations

Every text a plugin shows comes from its translations, with one file per language. The core picks the language
and the plugin follows it. See [Languages](languages.md).

## The service

The **service** is the server the person runs: the gadget connects to it, and it connects to the clients. One
program serves self-hosting and, later, a managed server; there are never two versions.

- Written in TypeScript (Bun), with Postgres. It holds 10,000 simulated gadgets on one machine (see
  [Benchmarks](benchmarks.md)).
- A web dashboard: accounts, gadgets, connected clients, extra Wi-Fi networks, updates, the person's own speech
  keys.
- It delivers core updates and plugins to gadgets, and installs from the dashboard without USB.

The gadget talks only to the service, over one WebSocket: JSON for control, binary frames for audio and files. See
[Protocol](protocol.md).

## Lifecycle of a plugin

### Install

1. The package arrives on the gadget through one of two paths: over USB from the install page, together with the
   core or later; or over Wi-Fi from the service, when the person picks a client on the gadget or in the dashboard.
2. The core verifies it:
   - the signature;
   - that it was built for this chip and this core API version;
   - that every required capability exists;
   - that it fits in the free flash;
   - that it ships every language the core supports.
   Any failure stops the install, keeps the previous version, and shows on screen what is wrong and how to fix it.
3. The core puts each part in its place: code in the plugin area, assets and translations next to it. The new
   version is kept next to the old one until it proves itself (below).

### Boot

1. The core starts, connects to Wi-Fi, and loads the translations of the active language.
2. It loads the extensions of every enabled plugin and registers their capabilities.
3. It loads the bridge of the active client and starts it.
4. Plugin code runs from PSRAM (the 8 MB of extra memory), never from the internal RAM, which belongs to Wi-Fi,
   audio and the screen. Loading a 1.4 KB bridge took 6.4 ms on the Waveshare board.

### Run

- Plugin code runs only when the core calls it: a message from its client, a touch, a timer it asked for, a
  screen to draw. It never loops or waits on its own, and it never decides when the gadget sleeps.
- A bridge talks to its client half in the service through its own channel inside the gadget's connection.
- The rules for plugin code (how fast it must return, what memory it may use) are in [Core API](core-api.md).

### When a plugin fails

- A corrupted or incompatible package never runs: the core says why and keeps going without it.
- If plugin code hangs, the watchdog catches it, the gadget restarts without that plugin (safe mode), and the screen
  says which plugin failed and what to do. On the Waveshare test this took 3.7 s.
- A plugin that is slow again and again is marked as slow on screen, with its name.

### Update and remove

- The core and each plugin update separately. A plugin declares which core API version it needs; if the core is
  too old, the gadget says to update the core first.
- A new version becomes the current one only after the gadget boots and runs with it. Otherwise the previous
  version comes back.
- Removing a plugin frees its flash. Its settings are erased with it.

## Memory on the gadget

Numbers from the Waveshare ESP32-S3 board (16 MB flash, 8 MB PSRAM), Charm firmware 0.27.2:

| Memory | Size | Who uses it |
|---|---|---|
| Internal RAM | 342 KB, about 160 KB free while running | the core only (Wi-Fi, TLS, audio, screen). Plugins never use it. |
| PSRAM | 8 MB, about 6.7 MB free while running | plugin code and plugin data |
| Flash | 16 MB | two 4 MB slots for the core (so an update can roll back), and the rest for plugins and their assets |
