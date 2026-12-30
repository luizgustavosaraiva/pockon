# Plugin package

**English** · [Português](plugin-package.pt-BR.md)

> The rules are in [The plugin model](plugin-model.md). Where this page differs, that one is right.

A plugin is one file, `<id>.pockon`, that [`tools/plugin.py`](../tools/plugin.py) makes from a folder. How the core
loads it is in [Plugins](plugins.md); how to write one, in [Creating a plugin](creating-a-plugin.md).

## Source folder

```
dice/
├── manifest.json
├── main.c              and any other .c next to it
├── icon.png            the platform's or the app's own icon; or icon.txt, 16 rows of 16 letters
├── translations/
│   ├── en.json
│   └── pt-BR.json
├── translator.js       optional: what runs in the service, between the platform and the plugin (translators.md)
├── assets/             optional: any file, read by the code with `asset`; the .wav ones are its sounds
└── store/              what the store shows of it (below); it never goes to the gadget
    ├── en.json
    ├── pt-BR.json
    ├── banner.png
    ├── hero.png        optional
    └── round-1.png, square-1.png…
```

## Manifest

```json
{
  "id": "level",
  "version": "1.0.0",
  "author": "Pockon",
  "license": "Apache-2.0",
  "permissions": ["motion:read"],
  "ram_kb": 0
}
```

| Field | Meaning |
|---|---|
| `id` | Unique: lowercase letters, digits and dashes, up to 23 |
| `version` | Three numbers |
| `author` | Who made it, up to 27 letters. The gadget keeps it with the package |
| `permissions` | What it uses of the gadget ([below](#permissions)). None when absent |
| `connect` | The platform it talks to, for the service ([Connecting a platform](connecting-a-platform.md), [Translators](translators.md)). It takes `messages:send` or `messages:receive` |
| `ram_kb` | The most external memory its code may allocate, up to 2048. The core enforces it. 0 when absent |
| `store` | `{"category"}`, for a plugin that is shown in a store: its texts and pictures are in `store/` ([What the store shows](#what-the-store-shows)) |
| `license`, `source` | For who reads the folder; the gadget does not get them |

The name the person sees is the text `name` of the translations. The chip and the API's version are written by the
tool. The schema is [`manifest.schema.json`](../schemas/manifest.schema.json).

## What the store shows

All that a store shows of a plugin comes inside its package: nothing is written in the dashboard, and nothing is fetched from
elsewhere. **The gadget gets none of it**: the service keeps it and hands the gadget only its own part, which is the same, byte
for byte, with it or without it.

`category` is one of `agents`, `games`, `tools`, `home`, `media`, `health` and `other`.

`store/<language>.json`, one for each language and with the same fields; `en` and `pt-BR` always, others if you like ([`store.schema.json`](../schemas/store.schema.json)):

| Field | Meaning | At most |
|---|---|---|
| `tagline` | Under its name, on its card | 48 letters |
| `about` | What it is, in a few sentences | 1000 |
| `does` | What a person can do with it. Optional | 8 lines of 100 |
| `needs` | What it needs to work. Optional | 6 lines of 100 |
| `steps` | How to connect it, step by step: on its page and in the dialog that connects. Each has `do` and may have `more`. Optional | 5 of 80 and 140 |
| `headline`, `pitch` | The words of the highlight at the top of the store. With `hero.png`, or none of the three | 60 and 140 |

The pictures are PNG files, 1 MB in all with the texts:

| Picture | Size |
|---|---|
| `banner.png` | 1200 × 500. On its card. Without one, the card shows the icon |
| `hero.png` | 960 × 640, on black. The highlight |
| `round-1.png` to `round-9.png`, `square-1.png` to `square-9.png` | A square of 240 to 800, up to 8 in all: the gadget's screen, as the screen has it. The store draws the gadget around it |

[`design/shop.py`](../design/shop.py) draws the banner and the highlight from the pictures of the screen. The name, the icon, the
author, the version, the size and the permissions are the package's own, and are not written again.

## Permissions

Each one is an area and an action. The gadget shows them before the plugin runs for the first time, and the core lends
nothing that was not allowed.

| Permission | Lets the plugin |
|---|---|
| `messages:send` | send to its platform, with `ask` |
| `messages:receive` | get what its platform sends, also while it is closed |
| `notices:show` | put a notice on the screen, with its sound, or open its own when the person is free |
| `talk:answer` | get, in words, what the person says while holding its screen |
| `voice:play` | speak |
| `motion:read` | read the motion sensor |
| `home:replace` | be chosen as the Home screen |
| `settings:add` | have a row of its own in Settings, which opens a screen of the plugin |
| `background:run` | stay in the memory while it is closed |

A new version that asks for the same or less goes on without a question. One that asks for more, or that lost its
signature, waits for the person again. A package that names a permission this core does not know is not loaded: "Needs
a newer Pockon".

The list is one file, [`permissions.h`](../gadget/include/pockon/permissions.h), read by the core and by the tool.

**Planned**, each when the first plugin needs it: `sounds:replace` (the whole gadget's; a plugin's [own sounds](#sounds) need none), `quick:replace`, `lock:replace`, `settings:replace`. The core's own Settings always stay within
reach.

## Signature

A signed package ends with 80 bytes: `PKSG`, the start of the public key, and an ECDSA P-256 signature over the SHA-256 of
all that comes before. The gadget checks it by itself, with the project's public key inside the firmware
([`signing_key.h`](../gadget/include/pockon/signing_key.h)).

| Package | What the person sees |
|---|---|
| Signed by the project | "Reviewed by Pockon", what it asks for, and a yellow **Allow** |
| Not signed, signed by another key, or changed afterwards | Who made it, that Pockon did not review it, and what it asks for |

What the store shows has a signature of its own, by the same key. The two parts are tied: the store's has the SHA-256 of
the gadget's, so nobody puts other words or pictures on a reviewed plugin. Where the store's part is not signed, the dashboard
says that the plugin was not reviewed.

So one's own plugins run without any key, after a clear yes. The private key is never in the repository:

```sh
python tools/plugin.py sign level.pockon --key <the key>.pem
python tools/plugin.py show level.pockon
```

## The file

Little-endian; the C structs are in [`package.h`](../gadget/include/pockon/package.h).

| | Size | What it has |
|---|---|---|
| Head | 128 bytes | `PKON`, format 2, number of parts, size, CRC-32 of the head and the table, API version, chip, `ram_kb`, id, version, English name, author, size of the signature |
| Table | 44 bytes a part | kind, name, offset, size, CRC-32 |
| Parts | on 16-byte steps | the code (one ELF, relocatable), one text table a language, the icon, the assets, and an empty one for each permission |
| Signature | 80 bytes | only when signed ([above](#signature)) |

What the store shows comes after all that, in a part that starts on its own:

| | Size | What it has |
|---|---|---|
| Head | 64 bytes | `PKSH`, format 1 (2 bytes), number of parts (2), size, CRC-32 of the head and the table, the SHA-256 of the gadget's part without its signature, size of its own signature, 12 bytes free |
| Table | 44 bytes a part | the same as above. Kinds: 1 the manifest's `store`, 2 a language's texts, 3 a picture |
| Parts | on 16-byte steps | JSON and PNG files |
| Signature | 80 bytes | only when signed |

- **Code**: compiled position-independent and stripped. The sample die has 1.9 KB.
- **Texts**: key, text, key, text, each ended by a zero byte.
- **Icon**, as a picture: the tool turns `icon.png` (a square of 128 to 1024 px, 8 bits a channel) into two parts of
  128 × 128, one ready for the screen and a PNG for the dashboard, 40 KB or so in all. Pockon draws it at each size, over
  black, with its corners cut. Nothing to draw again: it is the icon that people already know.
- **Icon**, as pixel art: the 256 letters of `icon.txt`: `.` nothing, `#` the text's color, `y` yellow, `o` orange, `r` red, `s`
  silver, and `d`, `g` and `k` greys, from light to dark.

## Sounds

A `.wav` in `assets/` is a sound of the plugin's: 24 kHz, mono, 16 bits, up to 5 seconds, 48 KB a second. The tool refuses
any other and says how to convert it. They play straight from the flash, at the person's volume, never over a voice.

- `play` plays one while a screen of the plugin is up. While something is said there it does not, and it is not kept for later.
- `sound_for` gives one to a moment of which the core takes care: a touch, the start of listening, a notice of the plugin.
- Outside the plugin's own screens and notices the gadget sounds as always.

## In the flash

The plugin area is the `storage` partition: 6.9 MB, outside the two firmware slots. Packages start on steps of 4 KB.
There is no file system and no index: the core finds each head at its step.

**There is no fixed number of plugins.** One may take the whole area, or many small ones may share it. The room is checked
before anything is written, and one that does not fit is refused, with how much is missing.

The head is written last, so a package that did not arrive whole does not exist. A new version goes beside the one it
replaces, which leaves afterwards; when both do not fit, the old one leaves first. Removing a plugin erases its head.

## Later

- **A map** that says how its platform's messages become its own ([The plugin model](plugin-model.md#messages-who-translates)).
- **Requires and provides** in the manifest, to say before installing which capability is missing.
