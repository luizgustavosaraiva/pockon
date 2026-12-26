# The plugin model

**English** · [Português](plugin-model.pt-BR.md)

What a plugin is for, what belongs to it and what never enters Pockon because of one. This page is the target: when
another page or the code differs, this one is right and the difference is in [Where we are](status.md).

## In one sentence

Pockon is a small operating system for gadgets, and a plugin (`.pockon`) is an app for it: it brings its own screens,
looks, login and messages, asks for the permissions it needs, and runs without changing a line of the firmware.

## The rules

1. **One firmware.** Nothing in the firmware exists because of a platform. The platform adapts its plugin to the gadget;
   the gadget does not adapt to the platform.
2. **The same for the service and the dashboard.** They install plugins, pass their messages on and lend general things
   (voice, notices, storage). They have no screen, table or code of one platform.
3. **The package has everything of the platform:** code, screens, animations, sounds, texts, the login it needs and how
   its messages translate.
4. **Anyone can make one**, without asking us and without touching this repository. The package may live anywhere.
5. **Permissions, like on Android.** The manifest lists them, and the person accepts them when installing.
6. **What several plugins need may enter the core**, as a general function that any of them can use. Never one that
   serves a single platform.
7. **A plugin cannot break the gadget.** Safe mode, updates and Settings always stay within reach.
8. **The schema may change** when a real plugin shows that it lacks something. Coupling may not.

## Three examples

| Plugin | What it brings | What it asks for | What changes in the firmware |
|---|---|---|---|
| Level | one app that draws the bubble | motion sensor | nothing: the core offers the sensor to any plugin |
| Last cron jobs | one app with the list, and how to read each request | messages from the service | nothing |
| agentes.chat | bots with body and animation, conversation, cards, menus | messages, voice, notices, use as Home | nothing |

A Muse, an OpenBot or a tucano.sh plugin is made in the same way as the agentes.chat one.

## On the gadget

- An installed plugin has **its own icon** among the apps. Opening it enters its interface, which takes the whole
  gadget: screens, menus, face, sounds.
- With the permission for it, **Settings › Use as Home** makes the gadget turn on already in that plugin.
- The core's gestures still work inside it, so the person always has a way out.

## Permissions

Declared in the manifest, shown before installing ("wants to use the motion sensor", "wants to receive messages") and
listed later in Settings › Plugins. A plugin without one does not receive that function from the core, nor that data
from the service. A new version that asks for more asks the person again.

Each permission is an area and an action, as `motion:read` or `home:replace`. The ones that work today and the planned
ones are in [Plugin package](plugin-package.md#permissions).

**The limit of this:** a plugin is native code, and the chip has no wall between it and the firmware as a phone has. The
permissions hold honest plugins and mistakes; a malicious one could go around them. That is why packages are signed
after a review, and one without a signature runs only after the person is told that nobody reviewed it, and accepts.

## Messages: who translates

```
platform ── events ──▶ Pockon service ──▶ gadget ──▶ plugin draws
         ◀─ answers ──                ◀──        ◀── person touches
```

1. The platform sends its events to an address that the service gives to that installation of the plugin.
2. The service knows which plugin each gadget has. It checks who sent it and the permissions, and passes it on. It does
   not know what the event means.
3. The event reaches the plugin in the format that the plugin declared. There are two ways:
   - **straight:** the platform already sends in that format, and nothing is translated;
   - **with a translator:** the package brings a small program that turns one into the other. The service runs it sealed: it
     reaches only the server the person connected, and never sees the login. See [Translators](translators.md).
4. The plugin on the gadget knows what it means and draws it.

What the platform implements, step by step: [Connecting a platform](connecting-a-platform.md).

A platform with nothing to send events needs a change of its own, on its side. For agentes.chat it is one small pull
request (below).

## Installing

- **From the dashboard:** pick a file, or one of the library (packages already known, one click). The permissions are
  shown, the person accepts, and the gadget downloads it by Wi-Fi.
- **From the platform:** its own "connect a gadget" button may lead to that same screen.
- **By USB**, as today.

## Memory

Every plugin costs something, and the person can see it. **Settings › Memory** shows the memory in use and free, the
storage, and how much each plugin takes. One that does not fit is refused, with how much is missing.

| Memory | Who uses it |
|---|---|
| Internal RAM, the scarcest | the core only |
| External RAM (PSRAM, 8 MB) | the plugins that are running |
| Flash, 6.9 MB for plugins | the installed ones |

So that many can be installed, a plugin's code enters the memory when it opens and leaves when it closes; only one with
`background:run`, or chosen as Home, stays. There is no fixed number of plugins: the limit is the free memory, checked when
installing. The sample loads in under 5 ms.

## agentes.chat, the first one

- **Its package** (`agentes-chat.pockon`) has all that is only theirs in the Agentes Charm's firmware: the bots with body,
  animation and expressions, the conversation, the cards, menus and sounds. It stays apart from the rest, ready to
  move to a repository of its own.
- **On their side, one pull request** instead of the five of the Charm: events of the conversation (answer, thinking,
  working, cards) sent outside, and the decisions back, after the person accepts it on a permission screen. Not
  called "Devices" (there it means computers and phones), nor "Plugins" or "Extensions" (both names are taken or
  proposed there).
- **What the Charm did there and is general** (reminders, recording with minutes, hands-free call) becomes a function of
  Pockon for any plugin ([decision 13](decisions.md)).
