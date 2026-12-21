# Plugin package

**English** · [Português](plugin-package.pt-BR.md)

A plugin is one file, `<id>.pockon`. This document describes what goes inside it, how it is built from a source
folder, and how the core installs it. The terms (bridge, extension, capability, assets, translations) are defined
in [Concepts](concepts.md).

Status: draft. What was tested on the real gadget is marked **tested**; the rest is the design to build next.

## Source folder

This is what an author writes. The `pockon pack` tool turns it into the package.

```
agentes-chat/
├── manifest.json
├── bridge/                 C or Rust; built into one ELF
├── extensions/
│   └── avatar-video/       one folder per extension, each built into its own ELF
├── assets/
│   ├── face-idle.h264
│   ├── face-talking.h264
│   └── logo.png            converted to the panel's format when packing
└── translations/
    ├── en.json
    └── pt-BR.json
```

## Manifest

```json
{
  "id": "agentes-chat",
  "name": "agentes.chat",
  "version": "0.1.0",
  "chip": "esp32s3",
  "core_api": "1.0",
  "bridge": { "client": "agentes-chat", "code": "bridge" },
  "extensions": [
    { "id": "avatar-video", "code": "extensions/avatar-video", "provides": ["agent.avatar_video@1"] }
  ],
  "requires": ["voice.talk@1", "notice.show@1", "display.video@1"],
  "optional": ["band.heart_rate@1"],
  "psram_budget_kb": 512,
  "languages": ["en", "pt-BR"]
}
```

| Field | Meaning |
|---|---|
| `id` | Unique, lowercase, with dashes. It names the file and the folder on the gadget. |
| `version` | The plugin's version (semver). |
| `chip` | The chip the code was built for. A plugin serves every board with that chip. |
| `core_api` | The core API version the code needs: same major, at least this minor. |
| `bridge` | Present in a client's plugin. `client` is the id of the client half in the service. |
| `extensions` | Each extension's code and the capabilities it provides. |
| `requires` | Capabilities that must exist, or the core refuses to install. |
| `optional` | Capabilities the plugin uses when they exist and hides when they don't. |
| `psram_budget_kb` | The most PSRAM the plugin's code may allocate. The core enforces it. |
| `languages` | Must list every language the core supports (see [Languages](languages.md)). |

## The package file

The tool writes a single binary file with a fixed header, a table of contents, the entries, and a signature:

```
header       magic "PKON", format version, total size
toc          one row per entry: kind, path, offset, size, crc32
entries      manifest.json, code (one ELF per bridge or extension), assets, translations (compiled)
signature    ECDSA P-256 over everything above
```

- **Code** is a relocatable ELF, loaded into PSRAM by the core's ELF loader. **Tested**: a C and a Rust bridge, each
  in its own package, loaded from flash, checked by CRC and by the core API version, and ran 30 of 30 voice turns
  without rebuilding the firmware.
- **Translations** are compiled from JSON into a compact table (sorted keys, one string block) so the core can look
  them up without parsing JSON.
- **Images** are converted to the panel's pixel format when packing, so the gadget never decodes PNG.
- **Video** stays H.264 and is played by the core's `display.video` capability.

## How the core installs it

1. **Receive.** Over USB (the install page) or Wi-Fi (the service), into a staging area in flash. A package is
   never loaded into memory whole.
2. **Verify.** Signature, chip, `core_api`, required capabilities, languages, free space. Any failure stops here:
   the previous version keeps running and the screen says what is wrong and how to fix it. **Tested**: an empty
   area, and a package with one changed byte, were both refused with the reason.
3. **Place.** Code, assets and translations go to the plugin's folder in the plugin area. The previous version stays
   until the new one proves itself.
4. **Commit.** After the gadget boots and runs with the new version, it becomes current and the old one is
   deleted. If the new version hangs at boot, the core goes back to the old one.

## Where things live on the gadget

The flash outside the two core slots is one plugin area (about 7.9 MB on a 16 MB board), with a small filesystem:

```
/plugins/agentes-chat/
    manifest.json
    code/bridge.elf
    code/avatar-video.elf
    assets/...
    translations/en.bin, pt-BR.bin
/plugins/agentes-chat.previous/   the last version, until the new one is committed
/staging/                         a package being received
```

There is no fixed size per plugin: the limit is the free space on the board, which the core reports to the service
and on screen. The filesystem is not tested yet; the test used a raw 1 MB partition.

## Signatures and developer mode

- Official plugins are signed with the project key. A platform can have its plugin signed by us and serve it from
  its own servers: every source serves the same signed file.
- In developer mode the gadget also accepts the key of someone building their own plugin on their own service. The
  screen shows that developer mode is on.
