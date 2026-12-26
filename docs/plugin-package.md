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
└── assets/             optional: any file, read by the code with `asset`; the .wav ones are its sounds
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
| `license`, `source` | For who reads the folder; the gadget does not get them |

The name the person sees is the text `name` of the translations. The chip and the API's version are written by the
tool. The schema is [`manifest.schema.json`](../schemas/manifest.schema.json).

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

- `play` plays one while a screen of the plugin is up.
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
