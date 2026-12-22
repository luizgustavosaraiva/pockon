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
├── icon.txt            16 rows of 16 letters
├── translations/
│   ├── en.json
│   └── pt-BR.json
└── assets/             optional: any file, read by the code with `asset`
```

## Manifest

```json
{ "id": "dice", "version": "1.0.0", "ram_kb": 0 }
```

| Field | Meaning |
|---|---|
| `id` | Unique: lowercase letters, digits and dashes, up to 23 |
| `version` | Three numbers |
| `ram_kb` | The most external memory its code may allocate, up to 2048. The core enforces it. 0 when absent |

The name the person sees is the text `name` of the translations. The chip and the API's version are written by the
tool. The schema is [`manifest.schema.json`](../schemas/manifest.schema.json).

## The file

Little-endian; the C structs are in [`package.h`](../gadget/include/pockon/package.h).

| | Size | What it has |
|---|---|---|
| Head | 96 bytes | `PKON`, format 1, number of parts, total size, CRC-32 of the head and the table, API version, chip, `ram_kb`, id, version, English name |
| Table | 44 bytes a part | kind, name, offset, size, CRC-32 |
| Parts | on 16-byte steps | the code (one ELF, relocatable), one text table a language, the icon, the assets |

- **Code**: compiled position-independent and stripped. The sample die has 1.9 KB.
- **Texts**: key, text, key, text, each ended by a zero byte.
- **Icon**: the 256 letters of `icon.txt`: `.` nothing, `#` the text's color, `y` yellow, `o` orange, `r` red, `s`
  silver, and `d`, `g` and `k` greys, from light to dark.

## In the flash

The plugin area is the `storage` partition: 6.9 MB, outside the two firmware slots. Packages start on steps of 64 KB, up
to 8. There is no file system and no index: the core finds each head at its step.

The head is written last, so a package that did not arrive whole does not exist. Removing one erases its head.

## Later

- **Signature** (ECDSA P-256 over the whole file), with a developer mode for one's own. Format 1 has none.
- **A client's part**: which half of the service it talks to, for the agentes.chat plugin.
- **Requires and provides** in the manifest, to say before installing which capability is missing.
