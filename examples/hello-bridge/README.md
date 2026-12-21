# hello-bridge

**English** · [Português](README.pt-BR.md)

The smallest useful bridge, used by [Creating a plugin](../../docs/creating-a-plugin.md):

- a home screen with a title and a hint, from `translations/en.json` and `translations/pt-BR.json`;
- a tap sends `{"type":"hello.tap"}` to the client half in the service;
- the answer is shown with the core's `notice.show@1` capability, in the gadget's language.

| File | What it is |
|---|---|
| `manifest.json` | id, version, core API, the capability it requires, languages (validates against `schemas/manifest.schema.json`) |
| `bridge/bridge.c` | the bridge, written against `gadget/include/pockon/plugin.h` |
| `translations/*.json` | the text in English and Portuguese, with the same keys |

Copy this folder to start a plugin of your own.
